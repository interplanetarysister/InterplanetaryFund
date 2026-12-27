// Browser adapter for sound clips (worker/audioClips.js). No secrets in JS:
// every call carries the member's own session token, and the Worker checks
// ownership, admin status, and clip visibility server-side.
//
// Playback note: clip bytes are fetched with fetch + a blob URL (never a
// bare <audio src>), because the bytes endpoint authenticates with a bearer
// token that an <audio> element cannot send. Guests can only hear clips
// that the server independently verifies belong to a public publication.
import { authClient } from "./auth.js";

export const NARRATION_LANGS = Object.freeze([
  { id: "en", label: "English" },
  { id: "es", label: "Spanish" },
  { id: "fr", label: "French" },
  { id: "zh", label: "Chinese" },
  { id: "jp", label: "Japanese" },
  { id: "kr", label: "Korean" },
]);

export const AUDIO_LAYER_LABELS = Object.freeze({
  voice: "Voice",
  music: "Music",
  effects: "Effects",
});

export async function audioSessionToken() {
  const client = authClient();
  const before = await client.auth.getUser();
  const { data: session, error: sessionError } = await client.auth.getSession();
  if (before.error || sessionError || !before.data?.user?.id ||
      before.data.user.id !== session?.session?.user?.id ||
      !session.session.access_token)
    throw new Error("Sign in to a verified account before using sound clips.");
  return session.session.access_token;
}

async function callClips(path, { method = "GET", body, token, fetcher = fetch } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetcher(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error.slice(0, 280) : "Sound clips are unavailable.");
  return data;
}

export async function listSoundClips({ fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips("/api/ai/audio/clips", { token, fetcher });
  if (!Array.isArray(data?.clips)) throw new Error("The sound clip list could not be read.");
  return data.clips;
}

export async function registerSoundClip({ mediaId, title, layer }, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips("/api/ai/audio/clips", {
    method: "POST", token, fetcher, body: { media_id: mediaId, title, layer },
  });
  if (!data?.clip?.id) throw new Error("The clip could not be saved.");
  return data.clip;
}

export async function narrateSoundClip({ text, lang = "en", title = "" }, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips("/api/ai/audio/narrate", {
    method: "POST", token, fetcher, body: { text, lang, title },
  });
  if (!data?.clip?.id) throw new Error("The narration could not be generated.");
  return data.clip;
}

export async function shareSoundClip(id, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips(`/api/ai/audio/clips/${id}/share`, { method: "POST", token, fetcher });
  if (!data?.clip?.id) throw new Error("The clip could not be shared.");
  return data.clip;
}

export async function unshareSoundClip(id, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips(`/api/ai/audio/clips/${id}/unshare`, { method: "POST", token, fetcher });
  if (!data?.clip?.id) throw new Error("The clip could not be unshared.");
  return data.clip;
}

export async function renameSoundClip(id, title, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips(`/api/ai/audio/clips/${id}`, {
    method: "PATCH", token, fetcher, body: { title },
  });
  if (data?.clip?.id !== id || data.clip.title !== title.trim())
    throw new Error("The renamed clip could not be verified.");
  return data.clip;
}

export async function deleteSoundClip(id, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips(`/api/ai/audio/clips/${id}`, { method: "DELETE", token, fetcher });
  if (data?.deleted !== true || data.clip_id !== id)
    throw new Error("Clip removal could not be verified.");
  return data;
}

// Authenticated clients may preview their own or administrator-shared clips;
// guests can only preview a soundtrack with a verified public destination.
export async function clipAudioBlobUrl(id, { token, fetcher = fetch } = {}) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetcher(`/api/ai/audio/clips/${id}`, { headers });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(typeof data?.error === "string" ? data.error.slice(0, 280) : "That clip could not be played.");
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function getVideoSoundtrack(videoMediaId, { token, fetcher = fetch } = {}) {
  if (token === undefined) {
    try { token = await audioSessionToken(); } catch { token = null; }
  }
  const data = await callClips(`/api/ai/videos/${videoMediaId}/soundtrack`, { token, fetcher });
  if (!data || !Object.hasOwn(data, "clip_id") || (data.clip_id !== null && typeof data.clip_id !== "string"))
    throw new Error("The soundtrack could not be read back.");
  return data.clip_id ? data : { clip_id: null };
}

export async function setVideoSoundtrack(videoMediaId, { clipId, gain }, { fetcher = fetch } = {}) {
  const token = await audioSessionToken();
  const data = await callClips(`/api/ai/videos/${videoMediaId}/soundtrack`, {
    method: "POST", token, fetcher, body: { clip_id: clipId ?? null, gain },
  });
  const expected = clipId ?? null;
  if (!data || !Object.hasOwn(data, "clip_id") || data.clip_id !== expected)
    throw new Error("The soundtrack change could not be verified.");
  const saved = await getVideoSoundtrack(videoMediaId, { token, fetcher });
  if (!isConfirmedSoundtrack(saved, expected, gain))
    throw new Error("The soundtrack was not confirmed on readback. Refresh before retrying.");
  return saved;
}

export function isConfirmedSoundtrack(saved, expected, gain) {
  if (!saved || !Object.hasOwn(saved, "clip_id") || saved.clip_id !== expected) return false;
  if (expected === null) return true;
  const actual = Number(saved.gain);
  return saved.gain !== null && saved.gain !== "" && Number.isFinite(actual) && Math.abs(actual - clampGain(gain)) <= 0.001;
}

// Music and effects repeat under a video that outlasts them; a voice clip
// (narration) plays once so it is never heard twice.
export function clipLoops(layer) {
  return layer === "music" || layer === "effects";
}

export function clampGain(value, fallback = 0.8) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(1, Math.max(0, number));
}
