// Sound clips for videos: a member's own uploaded or generated audio, plus
// clips an administrator shares with every account holder.
//
// A clip is a row in ifund_sound_clips pointing at an audio file already in
// the member's private media library (R2, memberMedia.js) — no second media
// store. "Generated" clips are narration rendered by Workers AI MeloTTS
// (@cf/myshell-ai/melotts, text-to-speech on the free daily neuron
// allocation, same trial allowance pool as images and video) and stored as
// that member's own audio file. A clip attached to a video is a soundtrack
// (ifund_video_soundtracks): the video file itself is unchanged and stays
// silent on its own — the player plays the clip in sync with the video.
// That distinction is stated in the UI; nothing claims the audio is baked
// into the video file.
//
// Visibility: a clip is readable by its owner, by every account holder when
// an administrator marked it shared, and by anyone (including guests) when
// it is attached as a soundtrack to a publicly visible posted video.
// Attaching a private draft video is not publication. Unattached, unshared clips are owner-only.
// Every write is owner-checked server-side; the client never decides access.
import { response } from './reads.js';
import { authenticatedAdminUser } from './reads.js';
import { verifyOwnerAIConsent } from './aiConsent.js';
import { reserveTrialContent, completeTrialContent } from './trialAiContent.js';
import { readJsonBody, BodyError } from './bodyLimit.js';
import { UUID, fail, supabase, member } from './media/privateDocuments.js';
import { memberMediaSignature, storeMemberMediaBytes } from './media/memberMedia.js';

export const NARRATION_MODEL = '@cf/myshell-ai/melotts';
export const NARRATION_LANGS = Object.freeze(['en', 'es', 'fr', 'zh', 'jp', 'kr']);
export const MAX_NARRATION_CHARS = 500;
export const AUDIO_LAYERS = Object.freeze(['voice', 'music', 'effects']);
export const CLIP_SOURCES = Object.freeze(['upload', 'generated', 'tone']);

const JSON_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const json = (status, data) => Response.json(data, { status, headers: JSON_HEADERS });

export function audioClipsReady(env) {
  return typeof env?.SUPABASE_URL === 'string' && env.SUPABASE_URL.length > 0 &&
    typeof env?.SUPABASE_SECRET_KEY === 'string' && env.SUPABASE_SECRET_KEY.length > 0 &&
    Boolean(env?.IFUND_CAMPAIGN_MEDIA?.get) && Boolean(env?.IFUND_CAMPAIGN_MEDIA?.put) &&
    Boolean(env?.IFUND_CAMPAIGN_MEDIA?.head);
}

export function narrationReady(env) {
  return audioClipsReady(env) && Boolean(env?.AI?.run);
}

// Workers AI returns audio models in more than one shape depending on the
// call path (binding vs REST): a Response stream, raw bytes, or an object
// with a base64 `audio` field (the image-model convention). Accept all
// three; anything else is a provider error, never an empty clip.
export function decodeTtsAudio(result) {
  if (!result) return null;
  if (result instanceof Uint8Array) return result;
  if (result instanceof ArrayBuffer) return new Uint8Array(result);
  if (typeof result.arrayBuffer === 'function') return null; // Response: handled by the caller.
  if (typeof result.audio === 'string') {
    const cleaned = result.audio.replace(/^data:audio\/[a-z0-9+.-]+;base64,/i, '').replace(/\s/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length === 0) return null;
    try {
      const binary = atob(cleaned);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch { return null; }
  }
  if (Array.isArray(result.audio)) {
    try { return new Uint8Array(result.audio); } catch { return null; }
  }
  return null;
}

// Duration of a 44.1 kHz mono WAV (what MeloTTS returns) from its header.
// Returns seconds, or null when the header does not parse — never a guess.
export function wavDurationSeconds(bytes) {
  if (!bytes || bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (text(0, 4) !== 'RIFF' || text(8, 4) !== 'WAVE') return null;
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataSize = view.getUint32(40, true);
  if (!channels || !sampleRate || !bitsPerSample || !dataSize) return null;
  return dataSize / (sampleRate * channels * (bitsPerSample / 8));
}

function validTitle(value) {
  return typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 120;
}

function clipShape(clip, media) {
  return {
    id: clip.id,
    owner_id: clip.owner_id,
    media_id: clip.media_id,
    title: clip.title,
    source: clip.source,
    layer: clip.layer,
    shared: clip.shared === true,
    duration_seconds: clip.duration_seconds ?? null,
    created_at: clip.created_at,
    file_name: media?.file_name || null,
    content_type: media?.content_type || null,
    file_size: media?.file_size ?? null,
  };
}

async function clipRows(env, fetcher, where) {
  return supabase(env, fetcher,
    '/rest/v1/ifund_sound_clips?select=id,owner_id,media_id,title,source,layer,shared,duration_seconds,created_at&' + where + '&order=created_at.desc&limit=100',
    { admin: true });
}

async function mediaRows(env, fetcher, ids) {
  if (!ids.length) return [];
  const query = ids.map((id) => 'id.eq.' + id).join(',');
  return supabase(env, fetcher,
    '/rest/v1/ifund_member_media?select=id,owner_id,content_kind,content_type,file_name,file_size,object_path,object_etag,object_sha256,deletion_requested_at&or=(' + query + ')&limit=100',
    { admin: true });
}

async function clipById(env, fetcher, id) {
  const rows = await clipRows(env, fetcher, 'id=eq.' + id + '&limit=1');
  return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
}

// The existing public post media route only permits current visible social
// post attachments. Match that rule, not mere existence of a soundtrack.
async function publicVideo(env, fetcher, videoId, ownerId) {
  if (!UUID.test(videoId || '') || !UUID.test(ownerId || '')) return false;
  const media = await mediaRows(env, fetcher, [videoId]);
  const video = Array.isArray(media) && media.length === 1 ? media[0] : null;
  if (!video || video.id !== videoId || video.owner_id !== ownerId ||
      video.content_kind !== 'video' || video.deletion_requested_at) return false;
  const posts = await supabase(env, fetcher,
    '/rest/v1/ifund_posts?select=id&media_id=eq.' + videoId + '&author_id=eq.' + ownerId + '&limit=10',
    { admin: true });
  if (!Array.isArray(posts)) fail(503, 'Published media visibility could not be verified.');
  for (const post of posts) {
    if (!UUID.test(post?.id || '')) continue;
    const reports = await supabase(env, fetcher,
      '/rest/v1/ifund_social_reports?select=id&post_id=eq.' + post.id + '&status=in.(open,removed)&limit=1',
      { admin: true });
    if (!Array.isArray(reports)) fail(503, 'Published media visibility could not be verified.');
    if (reports.length === 0) return true;
  }
  return false;
}

async function visibleSoundtrack(env, fetcher, clipId) {
  const rows = await supabase(env, fetcher,
    '/rest/v1/ifund_video_soundtracks?select=video_media_id,owner_id&clip_id=eq.' + clipId + '&limit=100',
    { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Clip attachments could not be verified.');
  for (const row of rows)
    if (await publicVideo(env, fetcher, row.video_media_id, row.owner_id)) return true;
  return false;
}

// Optional member identity: a missing or invalid token means "guest" here,
// never an error — guests may only reach shared or soundtrack-attached clips.
async function optionalMember(request, env, fetcher) {
  try { return await member(request, env, fetcher); } catch { return null; }
}

async function listClips(request, env, fetcher) {
  const actor = await member(request, env, fetcher);
  const own = await clipRows(env, fetcher, 'owner_id=eq.' + actor.id);
  const shared = await clipRows(env, fetcher, 'shared=eq.true');
  const merged = new Map();
  for (const row of [...(Array.isArray(own) ? own : []), ...(Array.isArray(shared) ? shared : [])])
    merged.set(row.id, row);
  const clips = [...merged.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const media = await mediaRows(env, fetcher, [...new Set(clips.map((clip) => clip.media_id))]);
  const byId = new Map(media.map((row) => [row.id, row]));
  return json(200, { clips: clips.map((clip) => clipShape(clip, byId.get(clip.media_id))) });
}

async function registerClip(request, env, fetcher) {
  const actor = await member(request, env, fetcher);
  let body;
  try { body = await readJsonBody(request, 8192); }
  catch (error) { if (error instanceof BodyError) fail(error.status, error.message); throw error; }
  const mediaId = body?.media_id;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const layer = body?.layer;
  if (!UUID.test(mediaId || '')) fail(400, 'Choose an audio file from your media library.');
  if (!validTitle(title)) fail(400, 'Name the clip (1 to 120 characters).');
  if (!AUDIO_LAYERS.includes(layer)) fail(400, 'Choose a layer: voice, music, or effects.');
  const media = await mediaRows(env, fetcher, [mediaId]);
  const row = Array.isArray(media) && media.length === 1 ? media[0] : null;
  if (!row || row.owner_id !== actor.id || row.content_kind !== 'audio' || row.deletion_requested_at)
    fail(404, 'That audio file is not in your media library.');
  // One clip per audio file: registering the same file again returns the
  // clip that already exists instead of a duplicate row.
  const existing = await clipRows(env, fetcher, 'media_id=eq.' + mediaId + '&limit=1');
  if (Array.isArray(existing) && existing.length === 1 && existing[0].owner_id === actor.id)
    return json(200, { clip: clipShape(existing[0], row) });
  const created = await supabase(env, fetcher, '/rest/v1/ifund_sound_clips',
    { method: 'POST', admin: true, prefer: 'return=representation',
      body: { owner_id: actor.id, media_id: mediaId, title, source: 'upload', layer, shared: false } });
  if (!Array.isArray(created) || created.length !== 1 || !UUID.test(created[0].id || ''))
    fail(503, 'The clip could not be saved. Retry.');
  return json(201, { clip: clipShape(created[0], row) });
}

async function narrate(request, env, fetcher) {
  if (!narrationReady(env)) return json(503, { error: 'Narration is not configured on this deployment.' });
  const actor = await member(request, env, fetcher);
  let body;
  try { body = await readJsonBody(request, 8192); }
  catch (error) { if (error instanceof BodyError) fail(error.status, error.message); throw error; }
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const lang = typeof body?.lang === 'string' ? body.lang : 'en';
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (text.length < 10 || text.length > MAX_NARRATION_CHARS)
    fail(400, 'Narration text must be 10 to 500 characters.');
  if (!NARRATION_LANGS.includes(lang)) fail(400, 'Choose a supported narration language.');
  if (title && !validTitle(title)) fail(400, 'Name the clip (1 to 120 characters).');
  const consent = await verifyOwnerAIConsent(env, { uid: actor.id, jwt: actor.jwt }, fetcher);
  if (!consent.allowed) return json(consent.status || 403, { error: consent.error || 'AI generation consent is required.' });
  const requestId = crypto.randomUUID();
  const receipt = await reserveTrialContent(env, actor.jwt, 'audio', requestId, fetcher);
  if (!receipt.allowed)
    return json(receipt.code === 'trial_limit' || receipt.code === 'monthly_limit' ? 429 : 503,
      { error: receipt.code === 'trial_limit' ? 'Your free weekly narration allowance is used up.' :
        receipt.code === 'monthly_limit' ? 'The monthly narration allowance is used up.' :
        'Your narration allowance could not be verified.' });
  let bytes = null;
  try {
    const result = await env.AI.run(NARRATION_MODEL, { prompt: text, lang });
    if (result && typeof result.arrayBuffer === 'function') {
      const buffer = await result.arrayBuffer();
      bytes = new Uint8Array(buffer);
    } else {
      bytes = decodeTtsAudio(result);
    }
  } catch { bytes = null; }
  if (!bytes || bytes.length < 1000)
    fail(503, 'Narration could not be generated. Retry.');
  if (bytes.length > 16777216) fail(503, 'The generated narration is too large to store.');
  // Cloudflare model outputs can be MP3 or WAV depending on the runtime.
  // Choose from the actual signature; never relabel unverified audio.
  const type = memberMediaSignature(bytes, 'audio/mpeg') ? 'audio/mpeg' :
    memberMediaSignature(bytes, 'audio/wav') ? 'audio/wav' : null;
  if (!type) fail(503, 'Narration output was not a supported audio file.');
  const stored = await storeMemberMediaBytes(env, fetcher, env.IFUND_CAMPAIGN_MEDIA, actor,
    { bytes, type, name: 'ifund-narration.' + (type === 'audio/mpeg' ? 'mp3' : 'wav') });
  const duration = type === 'audio/wav' ? wavDurationSeconds(bytes) : null;
  const created = await supabase(env, fetcher, '/rest/v1/ifund_sound_clips',
    { method: 'POST', admin: true, prefer: 'return=representation',
      body: { owner_id: actor.id, media_id: stored.id, title: title || text.slice(0, 60),
        source: 'generated', layer: 'voice', shared: false,
        ...(duration === null ? {} : { duration_seconds: Math.round(duration * 10) / 10 }) } });
  if (!Array.isArray(created) || created.length !== 1 || !UUID.test(created[0].id || '')) {
    // The narration audio is already a verified file in the member's own
    // media library (storeMemberMediaBytes succeeded); only the clip row
    // failed. Keep the file — the member can register it as a clip — and
    // report the failure instead of deleting their audio.
    fail(503, 'The narration was generated and saved to your media library, but the clip could not be listed. Open your library and add it as a clip, or retry.');
  }
  // Failed reservations expire in the canonical database after 30 minutes.
  // Do not claim a completed AI allowance without its verified receipt.
  if (await completeTrialContent(env, actor.jwt, receipt, fetcher) !== true)
    fail(503, 'Narration was saved to your private library, but its creation receipt could not be finalized.');
  return json(201, { clip: clipShape(created[0],
    { file_name: stored.name, content_type: stored.type, file_size: stored.size }) });
}

async function setShared(request, env, fetcher, clipId, shared) {
  const admin = await authenticatedAdminUser(request, env, fetcher);
  if (!admin) return json(401, { error: 'Sign in with an administrator account.' });
  if (admin.role !== 'admin') return json(403, { error: 'Verified administrator access required.' });
  const clip = await clipById(env, fetcher, clipId);
  if (!clip) return json(404, { error: 'That clip was not found.' });
  if (clip.owner_id !== admin.uid)
    return json(403, { error: 'Only the administrator who added a clip can share it.' });
  const updated = await supabase(env, fetcher,
    '/rest/v1/ifund_sound_clips?id=eq.' + clipId + '&select=id,owner_id,media_id,title,source,layer,shared,duration_seconds,created_at',
    { method: 'PATCH', admin: true, prefer: 'return=representation', body: { shared } });
  if (!Array.isArray(updated) || updated.length !== 1)
    fail(503, 'The clip could not be updated. Retry.');
  const media = await mediaRows(env, fetcher, [updated[0].media_id]);
  return json(200, { clip: clipShape(updated[0], media[0]) });
}

async function renameClip(request, env, fetcher, clipId) {
  const actor = await member(request, env, fetcher);
  const body = await readJsonBody(request, 8192);
  if (!body || Object.keys(body).length !== 1 || !validTitle(body.title))
    fail(400, 'Name the clip (1 to 120 characters).');
  const clip = await clipById(env, fetcher, clipId);
  if (!clip || clip.owner_id !== actor.id) fail(404, 'That clip was not found.');
  const title = body.title.trim();
  const path = '/rest/v1/ifund_sound_clips?id=eq.' + clipId + '&owner_id=eq.' + actor.id;
  const rows = await supabase(env, fetcher, path, {
    method: 'PATCH', admin: true, prefer: 'return=representation', body: { title } });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== clipId ||
      rows[0].owner_id !== actor.id || rows[0].title !== title)
    fail(503, 'Renaming the clip could not be verified.');
  const saved = await clipById(env, fetcher, clipId);
  if (!saved || saved.owner_id !== actor.id || saved.title !== title)
    fail(503, 'Renaming the clip could not be verified.');
  const media = await mediaRows(env, fetcher, [saved.media_id]);
  return json(200, { clip: clipShape(saved, media[0]) });
}

async function deleteClip(request, env, fetcher, clipId) {
  const actor = await member(request, env, fetcher);
  const clip = await clipById(env, fetcher, clipId);
  if (!clip || clip.owner_id !== actor.id) fail(404, 'That clip was not found.');
  // Service-role RPC locks the clip against the FK key-share lock of a
  // simultaneous attachment. A check followed by REST DELETE would race.
  // The original library audio bytes and media-delete cascade stay intact.
  const receipt = await supabase(env, fetcher, '/rest/v1/rpc/ifund_delete_unattached_sound_clip', {
    method: 'POST', admin: true, body: { p_owner_id: actor.id, p_clip_id: clipId } });
  if (receipt?.status === 'attached')
    fail(409, 'Remove this clip from its video soundtracks before deleting it.');
  if (receipt?.status === 'not_found') fail(404, 'That clip was not found.');
  if (receipt?.status !== 'deleted' || receipt.clip_id !== clipId ||
      receipt.owner_id !== actor.id || await clipById(env, fetcher, clipId))
    fail(503, 'Deleting the clip could not be verified.');
  return json(200, { deleted: true, clip_id: clipId });
}

async function clipBytes(request, env, fetcher, clipId) {
  const clip = await clipById(env, fetcher, clipId);
  if (!clip) return json(404, { error: 'That clip was not found.' });
  const actor = await optionalMember(request, env, fetcher);
  const isOwner = actor?.id === clip.owner_id;
  const permitted = isOwner || (Boolean(actor) && clip.shared === true) ||
    await visibleSoundtrack(env, fetcher, clipId);
  if (!permitted)
    return json(404, { error: 'That clip was not found.' });
  const media = await mediaRows(env, fetcher, [clip.media_id]);
  const row = Array.isArray(media) && media.length === 1 ? media[0] : null;
  if (!row || row.id !== clip.media_id || row.owner_id !== clip.owner_id || row.content_kind !== 'audio' || row.deletion_requested_at)
    return json(404, { error: 'That clip was not found.' });
  const object = await env.IFUND_CAMPAIGN_MEDIA.get(row.object_path);
  if (!object || object.size !== row.file_size || object.etag !== row.object_etag ||
    object.httpMetadata?.contentType !== row.content_type ||
    object.customMetadata?.owner_id !== row.owner_id ||
    object.customMetadata?.sha256 !== row.object_sha256)
    return json(503, { error: 'Clip audio could not be verified.' });
  return new Response(object.body, { status: 200, headers: {
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'content-type': row.content_type, 'content-length': String(row.file_size),
    'content-security-policy': "default-src 'none'; sandbox",
    'x-ifund-media-sha256': row.object_sha256 } });
}

async function getSoundtrack(request, env, fetcher, videoMediaId) {
  const rows = await supabase(env, fetcher,
    '/rest/v1/ifund_video_soundtracks?select=video_media_id,clip_id,owner_id,gain&video_media_id=eq.' + videoMediaId + '&limit=1',
    { admin: true });
  if (!Array.isArray(rows) || rows.length !== 1) return json(200, { clip_id: null });
  const track = rows[0];
  if (track.video_media_id !== videoMediaId || !UUID.test(track.owner_id || '')) return json(200, { clip_id: null });
  const actor = await optionalMember(request, env, fetcher);
  if (actor?.id !== track.owner_id && !await publicVideo(env, fetcher, videoMediaId, track.owner_id))
    return json(200, { clip_id: null });
  const clip = await clipById(env, fetcher, track.clip_id);
  if (!clip) return json(200, { clip_id: null });
  return json(200, { clip_id: clip.id, gain: rows[0].gain,
    clip: { title: clip.title, layer: clip.layer, source: clip.source, shared: clip.shared === true } });
}

async function setSoundtrack(request, env, fetcher, videoMediaId) {
  const actor = await member(request, env, fetcher);
  let body;
  try { body = await readJsonBody(request, 8192); }
  catch (error) { if (error instanceof BodyError) fail(error.status, error.message); throw error; }
  const clipId = body?.clip_id ?? null;
  const gain = body?.gain === undefined ? null : Number(body.gain);
  if (clipId !== null && !UUID.test(clipId)) fail(400, 'Choose a sound clip, or clear the soundtrack.');
  if (gain !== null && (!Number.isFinite(gain) || gain < 0 || gain > 1))
    fail(400, 'Sound level must be between 0 and 1.');
  const media = await mediaRows(env, fetcher, [videoMediaId]);
  const video = Array.isArray(media) && media.length === 1 ? media[0] : null;
  if (!video || video.id !== videoMediaId || video.owner_id !== actor.id || video.content_kind !== 'video' || video.deletion_requested_at)
    fail(404, 'That video is not in your media library.');
  if (clipId === null) {
    await supabase(env, fetcher,
      '/rest/v1/ifund_video_soundtracks?video_media_id=eq.' + videoMediaId + '&owner_id=eq.' + actor.id,
      { method: 'DELETE', admin: true });
    const remaining = await supabase(env, fetcher,
      '/rest/v1/ifund_video_soundtracks?select=video_media_id&video_media_id=eq.' + videoMediaId + '&owner_id=eq.' + actor.id + '&limit=1',
      { admin: true });
    if (!Array.isArray(remaining) || remaining.length !== 0) fail(503, 'Soundtrack removal could not be verified.');
    return json(200, { clip_id: null });
  }
  const clip = await clipById(env, fetcher, clipId);
  if (!clip) fail(404, 'That clip was not found.');
  if (clip.owner_id !== actor.id && clip.shared !== true)
    fail(404, 'That clip was not found.');
  const clipMedia = await mediaRows(env, fetcher, [clip.media_id]);
  if (!Array.isArray(clipMedia) || clipMedia.length !== 1 || clipMedia[0].id !== clip.media_id ||
      clipMedia[0].owner_id !== clip.owner_id || clipMedia[0].content_kind !== 'audio' || clipMedia[0].deletion_requested_at)
    fail(404, 'That clip was not found.');
  const existing = await supabase(env, fetcher,
    '/rest/v1/ifund_video_soundtracks?select=video_media_id,owner_id&video_media_id=eq.' + videoMediaId + '&owner_id=eq.' + actor.id + '&limit=1',
    { admin: true });
  const row = { video_media_id: videoMediaId, clip_id: clipId, owner_id: actor.id,
    gain: gain === null ? 0.8 : gain };
  if (!Array.isArray(existing) || existing.length > 1) fail(503, 'The soundtrack could not be verified.');
  const saved = existing.length === 1
    ? await supabase(env, fetcher,
      '/rest/v1/ifund_video_soundtracks?video_media_id=eq.' + videoMediaId + '&owner_id=eq.' + actor.id + '&select=video_media_id,clip_id,owner_id,gain',
      { method: 'PATCH', admin: true, prefer: 'return=representation', body: row })
    : await supabase(env, fetcher, '/rest/v1/ifund_video_soundtracks',
      { method: 'POST', admin: true, prefer: 'return=representation', body: row });
  const match = rows => Array.isArray(rows) && rows.length === 1 &&
    rows[0].video_media_id === videoMediaId && rows[0].owner_id === actor.id &&
    rows[0].clip_id === clipId && Number(rows[0].gain) === row.gain;
  if (!match(saved)) fail(503, 'The soundtrack could not be saved. Retry.');
  const readback = await supabase(env, fetcher,
    '/rest/v1/ifund_video_soundtracks?select=video_media_id,clip_id,owner_id,gain&video_media_id=eq.' + videoMediaId + '&owner_id=eq.' + actor.id + '&limit=1',
    { admin: true });
  if (!match(readback)) fail(503, 'The soundtrack save could not be verified.');
  return json(200, { clip_id: clipId, gain: row.gain });
}

export async function routeAudioClips(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (!audioClipsReady(env))
      return json(503, { error: 'Sound clips are not configured on this deployment.' });
    if (parts.join('/') === 'api/ai/audio/status' && request.method === 'GET')
      return json(200, { audioClips: 'enabled', narration: narrationReady(env) });
    if (parts.join('/') === 'api/ai/audio/clips' && request.method === 'GET')
      return await listClips(request, env, fetcher);
    if (parts.join('/') === 'api/ai/audio/clips' && request.method === 'POST')
      return await registerClip(request, env, fetcher);
    if (parts.join('/') === 'api/ai/audio/narrate' && request.method === 'POST')
      return await narrate(request, env, fetcher);
    if (parts.length === 5 && parts[0] === 'api' && parts[1] === 'ai' && parts[2] === 'audio' &&
      parts[3] === 'clips' && UUID.test(parts[4] || '')) {
      if (request.method === 'GET') return await clipBytes(request, env, fetcher, parts[4]);
      if (request.method === 'PATCH') return await renameClip(request, env, fetcher, parts[4]);
      if (request.method === 'DELETE') return await deleteClip(request, env, fetcher, parts[4]);
    }
    if (parts.length === 6 && parts[0] === 'api' && parts[1] === 'ai' && parts[2] === 'audio' &&
      parts[3] === 'clips' && UUID.test(parts[4] || '') && request.method === 'POST') {
      if (parts[5] === 'share') return await setShared(request, env, fetcher, parts[4], true);
      if (parts[5] === 'unshare') return await setShared(request, env, fetcher, parts[4], false);
    }
    if (parts.length === 5 && parts[0] === 'api' && parts[1] === 'ai' && parts[2] === 'videos' &&
      UUID.test(parts[3] || '') && parts[4] === 'soundtrack') {
      if (request.method === 'GET') return await getSoundtrack(request, env, fetcher, parts[3]);
      if (request.method === 'POST') return await setSoundtrack(request, env, fetcher, parts[3]);
    }
    return json(404, { error: 'Sound clip route not found.' });
  } catch (error) {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 503 ? error.status : 503;
    return json(status, { error: status === 503 && !error?.status
      ? 'Sound clips are temporarily unavailable.'
      : String(error.message).slice(0, 240) });
  }
}
