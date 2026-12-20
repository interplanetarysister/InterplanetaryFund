// Unified image + video workflow (owner direction 2026-12-20): a video
// request may carry start/end frames and a storyboard of scenes. A frame
// is either one of the member's own library stills (owner-verified in
// worker/videoGeneration.js before any allowance is reserved) or a public
// https image URL with a recorded rights confirmation. Provenance is
// recorded per frame and never upgraded: an IFund-generated still stays
// 'ifund-image', a library still IFund did not generate is 'uploaded'
// (external stills the member uploaded are labelled uploaded, never
// claimed as IFund-generated), and a linked image is 'external-url'.
import { BodyError } from './bodyLimit.js';

export const FRAME_PROVENANCE = Object.freeze(['ifund-image', 'uploaded', 'extracted-frame', 'external-url', 'legacy-unknown']);
export const FRAME_PROVENANCE_LABELS = Object.freeze({
  'ifund-image': 'IFund-generated image',
  uploaded: 'Uploaded image',
  'extracted-frame': 'Extracted frame',
  'legacy-unknown': 'Origin unverified',
  'external-url': 'External image link',
});
export const MAX_STORYBOARD_SCENES = 8;

const cleanText = (value, max) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

/**
 * Validate one client frame reference. `validateUrl` is the caller's
 * public-https URL validator; `uuid` its UUID pattern. Returns
 * { source:'library', mediaId } or { source:'url', url } or null.
 */
export function validateFrameRef(value, label, { validateUrl, uuid }) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some((key) =>
        !['media_id', 'url', 'rights_confirmed'].includes(key)))
    throw new BodyError(422, 'Choose the ' + label + ' from your media library, or give a public https image link.');
  const mediaId = value.media_id === undefined || value.media_id === null || value.media_id === ''
    ? null : value.media_id;
  const url = value.url === undefined || value.url === null || value.url === ''
    ? null : value.url;
  if (Boolean(mediaId) === Boolean(url))
    throw new BodyError(422, 'Choose the ' + label + ' from your media library, or give a public https image link — not both.');
  if (mediaId) {
    if (typeof mediaId !== 'string' || !uuid.test(mediaId))
      throw new BodyError(422, 'Choose the ' + label + ' from your own media library.');
    return { source: 'library', mediaId: mediaId.toLowerCase() };
  }
  if (value.rights_confirmed !== true)
    throw new BodyError(422, 'Confirm you have the right to animate that image before generating.');
  return { source: 'url', url: validateUrl(url) };
}

/** Validate the optional storyboard: ordered scenes, each with an
 * optional still, its own prompt, and its own duration. */
export function validateScenes(value, helpers) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_STORYBOARD_SCENES)
    throw new BodyError(422, 'A storyboard holds up to ' + MAX_STORYBOARD_SCENES + ' scenes.');
  return value.map((scene, index) => {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene) ||
        Object.keys(scene).some((key) =>
          !['frame', 'prompt', 'duration_seconds'].includes(key)))
      throw new BodyError(422, 'Scene ' + (index + 1) + ' could not be read. Give each scene a prompt and a length.');
    const prompt = cleanText(scene.prompt, 300);
    if (prompt.length < 3 || /[\u0000-\u001f\u007f]/.test(prompt))
      throw new BodyError(422, 'Describe scene ' + (index + 1) + ' in 3 to 300 characters.');
    const duration = scene.duration_seconds === undefined ? 5 : scene.duration_seconds;
    if (!Number.isInteger(duration) || duration < 3 || duration > 10)
      throw new BodyError(422, 'Scene ' + (index + 1) + ' needs a length between 3 and 10 seconds.');
    return {
      frame: validateFrameRef(scene.frame, 'scene ' + (index + 1) + ' still', helpers),
      prompt, durationSeconds: duration,
    };
  });
}

/** Every library media id a request references (frames + scene stills). */
export function libraryFrameIds({ startFrame, endFrame, scenes }) {
  const ids = [];
  for (const frame of [startFrame, endFrame, ...scenes.map((scene) => scene.frame)])
    if (frame?.source === 'library' && !ids.includes(frame.mediaId)) ids.push(frame.mediaId);
  return ids;
}

/**
 * Resolve a validated frame reference against the member's own library
 * rows (already owner-filtered by the caller). A library frame that is
 * not the member's own active image is refused; provenance comes from
 * the stored media record, never from the client.
 */
export function resolveFrame(frame, libraryRows) {
  if (!frame) return null;
  if (frame.source === 'url')
    return { source: 'url', url: frame.url, provenance: 'external-url' };
  const row = libraryRows.get(frame.mediaId);
  if (!row || row.content_kind !== 'image' || row.deletion_requested_at)
    throw new BodyError(422, 'Choose frame stills from your own media library — one of those images is not in your library.');
  return {
    source: 'library',
    media_id: row.id,
    file_name: typeof row.file_name === 'string' ? row.file_name.slice(0, 160) : null,
    provenance: FRAME_PROVENANCE.includes(row.provenance) ? row.provenance : 'legacy-unknown',
  };
}

export function resolveFrames(input, libraryRows) {
  return {
    startFrame: resolveFrame(input.startFrame, libraryRows),
    endFrame: resolveFrame(input.endFrame, libraryRows),
    scenes: input.scenes.map((scene) => ({
      frame: resolveFrame(scene.frame, libraryRows),
      prompt: scene.prompt,
      duration_seconds: scene.durationSeconds,
    })),
  };
}

export function frameLabel(frame) {
  if (!frame) return null;
  return FRAME_PROVENANCE_LABELS[frame.provenance] || 'Origin unverified';
}

function frameRefText(frame, slot, downloadBase) {
  if (!frame) return null;
  const label = frameLabel(frame);
  if (frame.source === 'url')
    return label + ' (rights confirmed): ' + frame.url;
  const download = downloadBase ? ' Download the still from ' + downloadBase + '/' + slot + '.' : '';
  return label + ' from the member library' +
    (frame.file_name ? ' ("' + frame.file_name + '")' : '') +
    ', media id ' + frame.media_id + '.' + download;
}

/**
 * The frame/storyboard section of a generation brief (concierge and
 * self-hosted render from the same brief). `downloadBase` is the path
 * prefix the renderer uses to fetch library still bytes; the exact
 * endpoint differs per route (concierge secret, connector token).
 */
export function frameBriefLines({ startFrame, endFrame, scenes }, downloadBase = null) {
  const lines = [];
  const start = frameRefText(startFrame, 'start', downloadBase);
  const end = frameRefText(endFrame, 'end', downloadBase);
  if (start) lines.push('Start frame — animate from this exact still: ' + start);
  if (end) lines.push('End frame — finish on this exact still: ' + end);
  if (scenes?.length) {
    lines.push('Storyboard — ' + scenes.length + ' scene' + (scenes.length === 1 ? '' : 's') +
      ' in order. Animate each scene from its still where one is given, then join the scenes in this order:');
    scenes.forEach((scene, index) => {
      const still = frameRefText(scene.frame, 'scene-' + (index + 1), downloadBase);
      lines.push('Scene ' + (index + 1) + ' (' + scene.duration_seconds + ' seconds): ' +
        scene.prompt + (still ? ' Still: ' + still : ''));
    });
  }
  return lines;
}

/** Frame shape for a renderer payload (custom API / connector / concierge
 * pickup): provenance travels with the frame; library stills carry the
 * download path the renderer fetches bytes from, never a public URL. */
export function frameForPayload(frame, downloadPath = null) {
  if (!frame) return null;
  return {
    source: frame.source,
    provenance: frame.provenance,
    ...(frame.source === 'url' ? { url: frame.url } : {
      media_id: frame.media_id,
      ...(frame.file_name ? { file_name: frame.file_name } : {}),
      ...(downloadPath ? { download_path: downloadPath } : {}),
    }),
  };
}

export function scenesForPayload(scenes, downloadPathFor = null) {
  return (scenes || []).map((scene, index) => ({
    prompt: scene.prompt,
    duration_seconds: scene.duration_seconds,
    frame: frameForPayload(scene.frame,
      downloadPathFor ? downloadPathFor(index) : null),
  }));
}

/** Member-facing frame shape on the job API. */
export function publicFrame(frame) {
  if (!frame || typeof frame !== 'object') return null;
  return {
    source: frame.source === 'url' ? 'url' : 'library',
    provenance: FRAME_PROVENANCE.includes(frame.provenance) ? frame.provenance : 'uploaded',
    label: frameLabel(frame),
    ...(frame.source === 'url'
      ? { url: frame.url }
      : { media_id: frame.media_id, file_name: frame.file_name ?? null }),
  };
}

export function publicScenes(scenes) {
  if (!Array.isArray(scenes)) return [];
  return scenes.map((scene) => ({
    prompt: scene.prompt,
    duration_seconds: scene.duration_seconds,
    frame: publicFrame(scene.frame),
  }));
}

/** The frame a download slot names: 'start', 'end', or 'scene-N' (1-based). */
export function frameForSlot(job, slot) {
  if (slot === 'start') return job?.start_frame ?? null;
  if (slot === 'end') return job?.end_frame ?? null;
  const match = /^scene-(\d{1,2})$/.exec(slot || '');
  if (match && Array.isArray(job?.scenes))
    return job.scenes[Number(match[1]) - 1]?.frame ?? null;
  return null;
}

// --- Signed frame access --------------------------------------------------
// A platform/BYOK image-to-video provider fetches its start frame by URL,
// and a private library still has no public URL. The Worker mints a
// per-job, per-slot signed URL instead: HMAC over owner+job+slot with
// the platform encryption key material (same derivation family as the
// self-hosted callback secret), verified before any bytes are served.
// The still itself stays private; only that job's renderer can fetch it.

const encoder = new TextEncoder();

function base64ToBytes(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function frameSigningReady(env) {
  try {
    return typeof env?.OAUTH_ENCRYPTION_KEY === 'string' &&
      base64ToBytes(env.OAUTH_ENCRYPTION_KEY).length === 32;
  } catch { return false; }
}

export async function signFrameAccess(env, ownerId, requestId, slot) {
  const key = await crypto.subtle.importKey('raw',
    base64ToBytes(env.OAUTH_ENCRYPTION_KEY),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key,
    encoder.encode('ifund-video-frame:' + ownerId + ':' + requestId + ':' + slot));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyFrameAccess(env, ownerId, requestId, slot, presented) {
  if (!frameSigningReady(env) || typeof presented !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(presented)) return false;
  const expected = await signFrameAccess(env, ownerId, requestId, slot);
  let diff = 0;
  const given = presented.toLowerCase();
  for (let i = 0; i < expected.length; i += 1)
    diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
