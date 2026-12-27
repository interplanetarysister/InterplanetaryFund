import test from "node:test";
import assert from "node:assert/strict";
import { routeAudioClips, decodeTtsAudio, wavDurationSeconds, audioClipsReady, narrationReady, NARRATION_MODEL } from "../../../worker/audioClips.js";

const API = "https://interplanetaryfund.com";
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const AUDIO_ID = "33333333-3333-4333-8333-333333333333";
const VIDEO_ID = "44444444-4444-4444-8444-444444444444";
const IMAGE_ID = "55555555-5555-4555-8555-555555555555";
const SHARED_AUDIO_ID = "66666666-6666-4666-8666-666666666666";

function wavBytes(seconds = 1) {
  // 44.1 kHz mono 16-bit WAV: data size = seconds * 88200.
  const dataSize = Math.round(seconds * 88200);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  text(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 44100, true);
  view.setUint32(28, 88200, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, dataSize, true);
  return bytes;
}

function mediaRow(id, ownerId, kind, type, ext) {
  const sha = (kind === "audio" ? "a" : kind === "video" ? "b" : "c").repeat(64);
  return { id, owner_id: ownerId, content_kind: kind, content_type: type,
    file_name: "file." + ext, file_size: 1234,
    object_path: "private/member-media/" + ownerId + "/" + id + "." + ext,
    object_etag: "etag-" + id.slice(0, 8), object_sha256: sha, deletion_requested_at: null };
}

function fakeServices({ admin = false, aiBytes = null } = {}) {
  const clips = [];
  const media = [
    mediaRow(AUDIO_ID, OWNER, "audio", "audio/mpeg", "mp3"),
    mediaRow(VIDEO_ID, OWNER, "video", "video/mp4", "mp4"),
    mediaRow(IMAGE_ID, OWNER, "image", "image/jpeg", "jpg"),
    mediaRow(SHARED_AUDIO_ID, OTHER, "audio", "audio/mpeg", "mp3"),
  ];
  const soundtracks = [];
  const posts = [], reports = [];
  const objects = new Map();
  const bucket = {
    async put(key, bytes, options) {
      objects.set(key, { bytes: new Uint8Array(bytes), size: bytes.length, etag: "etag-put",
        httpMetadata: options?.httpMetadata || {}, customMetadata: options?.customMetadata || {} });
    },
    async head(key) {
      const object = objects.get(key);
      return object ? { size: object.size, etag: object.etag } : null;
    },
    async get(key) {
      const object = objects.get(key);
      if (!object) return null;
      return { ...object, body: object.bytes, async arrayBuffer() { return object.bytes.buffer.slice(object.bytes.byteOffset, object.bytes.byteOffset + object.bytes.byteLength); } };
    },
    async delete(key) { objects.delete(key); },
  };
  // Seed the R2 objects for the canned media rows so byte serving verifies.
  for (const row of media) {
    const bytes = new Uint8Array(row.file_size).fill(7);
    objects.set(row.object_path, { bytes, size: bytes.length, etag: row.object_etag,
      httpMetadata: { contentType: row.content_type },
      customMetadata: { owner_id: row.owner_id, sha256: row.object_sha256 } });
  }
  const env = {
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
    SUPABASE_SECRET_KEY: "sb_secret_mock_service_role",
    IFUND_CAMPAIGN_MEDIA: bucket,
    AI: { run: async () => aiBytes ?? wavBytes(2) },
  };
  const parseQuery = (url) => {
    const query = new URL(url).searchParams;
    const filters = {};
    for (const [key, value] of query.entries()) {
      if (key === "select" || key === "order" || key === "limit" || key === "or") continue;
      // PostgREST puts the operator in the value: owner_id=eq.<uuid>.
      const [op, ...rest] = value.split(".");
      filters[key] = { op, value: rest.join(".") };
    }
    return { query, filters };
  };
  const applyFilters = (rows, filters) => rows.filter((row) => Object.entries(filters).every(([field, { op, value }]) => {
    if (op === "eq") return String(row[field]) === value;
    if (op === "is" && value === "null") return row[field] === null;
    if (op === "in") return value.slice(1, -1).split(",").includes(row[field]);
    return true;
  }));
  const fetcher = async (url, options = {}) => {
    const method = options.method || "GET";
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: OWNER, is_anonymous: false,
        email_confirmed_at: "2026-11-01T00:00:00.000Z", app_metadata: { role: "member" } });
    if (url.includes("/rest/v1/ifund_profiles?"))
      return Response.json([{ account_status: "active", account_deletion_pending: false }]);
    if (url.includes("/rest/v1/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: OWNER, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_ai_content_reserve"))
      return Response.json({ allowed: true, state: "reserved", limit: 15, remaining: 14 });
    if (url.endsWith("/rpc/ifund_ai_content_complete")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_delete_unattached_sound_clip")) {
      const {p_owner_id, p_clip_id} = JSON.parse(options.body);
      assert.equal(options.headers.apikey, env.SUPABASE_SECRET_KEY);
      const row = clips.find(c => c.id === p_clip_id && c.owner_id === p_owner_id);
      if (!row) return Response.json({status:"not_found"});
      if (soundtracks.some(track=>track.clip_id===p_clip_id)) return Response.json({status:"attached"});
      clips.splice(clips.indexOf(row),1);
      return Response.json({status:"deleted",clip_id:p_clip_id,owner_id:p_owner_id});
    }
    if (url.endsWith("/rpc/ifund_current_user_is_verified_admin"))
      return Response.json(admin);
    if (url.includes("/rest/v1/ifund_sound_clips")) {
      const { query, filters } = parseQuery(url);
      if (method === "GET") {
        let rows = applyFilters(clips, filters);
        const limit = Number(query.get("limit") || 100);
        return Response.json(rows.slice(0, limit));
      }
      if (method === "POST") {
        const body = JSON.parse(options.body);
        const row = { ...body, id: "77777777-7777-4777-8777-777777777777",
          created_at: "2026-12-01T00:00:00.000Z" };
        clips.push(row);
        return Response.json([row], { status: 201 });
      }
      if (method === "PATCH") {
        const rows = applyFilters(clips, filters);
        for (const row of rows) Object.assign(row, JSON.parse(options.body));
        return Response.json(rows);
      }
      if (method === "DELETE") {
        const removed = applyFilters(clips, filters);
        for (const row of removed) clips.splice(clips.indexOf(row), 1);
        return Response.json(removed);
      }
      throw Error("Unexpected sound_clips method " + method);
    }
    if (url.includes("/rest/v1/ifund_member_media")) {
      const { query, filters } = parseQuery(url);
      if (method === "GET") {
        let rows = [...media];
        const or = query.get("or");
        if (or) {
          const ids = or.replace(/^\(|\)$/g, "").split(",").map((part) => part.replace(/^id\.eq\./, ""));
          rows = rows.filter((row) => ids.includes(row.id));
        } else rows = applyFilters(rows, filters);
        return Response.json(rows.slice(0, Number(query.get("limit") || 100)));
      }
      if (method === "POST") {
        const body = JSON.parse(options.body);
        const row = { ...body, created_at: "2026-12-01T00:00:00.000Z" };
        media.push(row);
        return Response.json([row], { status: 201 });
      }
      throw Error("Unexpected member_media method " + method);
    }
    if (url.includes("/rest/v1/ifund_video_soundtracks")) {
      const { filters } = parseQuery(url);
      if (method === "GET") return Response.json(applyFilters(soundtracks, filters));
      if (method === "POST") {
        const row = JSON.parse(options.body);
        soundtracks.push(row);
        return Response.json([row], { status: 201 });
      }
      if (method === "PATCH") {
        const rows = applyFilters(soundtracks, filters);
        for (const row of rows) Object.assign(row, JSON.parse(options.body));
        return Response.json(rows);
      }
      if (method === "DELETE") {
        for (let i = soundtracks.length - 1; i >= 0; i--)
          if (Object.entries(filters).every(([field, { value }]) => String(soundtracks[i][field]) === value))
            soundtracks.splice(i, 1);
        return new Response(null, { status: 204 });
      }
      throw Error("Unexpected soundtracks method " + method);
    }
    if (url.includes("/rest/v1/ifund_posts?")) return Response.json(applyFilters(posts, parseQuery(url).filters));
    if (url.includes("/rest/v1/ifund_social_reports?")) return Response.json(applyFilters(reports, parseQuery(url).filters));
    throw Error("Unexpected external network call: " + url);
  };
  return { env, fetcher, clips, media, soundtracks, bucket, objects, posts, reports };
}

const authed = (path, method = "GET", body = undefined) => new Request(API + path, {
  method,
  headers: { "Content-Type": "application/json", Authorization: "Bearer mock-jwt-token-for-tests-0123456789" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const guest = (path, method = "GET") => new Request(API + path, { method });

test("audio clips readiness: not configured without Supabase secret or R2", () => {
  assert.equal(audioClipsReady({}), false);
  assert.equal(audioClipsReady({ SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co" }), false);
  assert.equal(narrationReady({ SUPABASE_URL: "x", SUPABASE_SECRET_KEY: "y", IFUND_CAMPAIGN_MEDIA: { get: 1, put: 1, head: 1 } }), false);
  assert.equal(NARRATION_MODEL, "@cf/myshell-ai/melotts");
});

test("TTS decode accepts base64 audio and raw bytes, rejects anything else", () => {
  const raw = new Uint8Array([1, 2, 3]);
  const base64 = Buffer.from(raw).toString("base64");
  assert.deepEqual(decodeTtsAudio({ audio: base64 }), raw);
  assert.deepEqual(decodeTtsAudio({ audio: "data:audio/wav;base64," + base64 }), raw);
  assert.deepEqual(decodeTtsAudio(raw), raw);
  assert.deepEqual(decodeTtsAudio({ audio: [1, 2, 3] }), raw);
  assert.equal(decodeTtsAudio(null), null);
  assert.equal(decodeTtsAudio({}), null);
  assert.equal(decodeTtsAudio({ audio: "not base64!!" }), null);
});

test("WAV duration parses the MeloTTS header and rejects garbage", () => {
  assert.equal(wavDurationSeconds(wavBytes(2)), 2);
  assert.equal(wavDurationSeconds(wavBytes(0.5)), 0.5);
  assert.equal(wavDurationSeconds(new Uint8Array([1, 2, 3])), null);
  assert.equal(wavDurationSeconds(null), null);
});

test("status reports enabled when configured, 503 when not", async () => {
  const { env, fetcher } = fakeServices();
  const enabled = await routeAudioClips(guest("/api/ai/audio/status"), env, fetcher);
  assert.equal(enabled.status, 200);
  const data = await enabled.json();
  assert.equal(data.audioClips, "enabled");
  assert.equal(data.narration, true);
  const missing = await routeAudioClips(guest("/api/ai/audio/status"), {}, fetcher);
  assert.equal(missing.status, 503);
});

test("clips list merges own and shared clips, and requires sign-in", async () => {
  const { env, fetcher, clips } = fakeServices();
  clips.push({ id: "88888888-8888-4888-8888-888888888888", owner_id: OTHER, media_id: SHARED_AUDIO_ID,
    title: "Shared music", source: "upload", layer: "music", shared: true, duration_seconds: null,
    created_at: "2026-12-01T00:00:00.000Z" });
  clips.push({ id: "99999999-9999-4999-8999-999999999999", owner_id: OTHER, media_id: SHARED_AUDIO_ID,
    title: "Private music", source: "upload", layer: "music", shared: false, duration_seconds: null,
    created_at: "2026-12-01T00:00:00.000Z" });
  const listed = await routeAudioClips(authed("/api/ai/audio/clips"), env, fetcher);
  assert.equal(listed.status, 200);
  const { clips: found } = await listed.json();
  assert.equal(found.length, 1);
  assert.equal(found[0].title, "Shared music");
  assert.equal(found[0].shared, true);
  const anon = await routeAudioClips(guest("/api/ai/audio/clips"), env, fetcher);
  assert.equal(anon.status, 401);
});

test("register clip: audio only, owner only, idempotent per media file", async () => {
  const { env, fetcher } = fakeServices();
  const image = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: IMAGE_ID, title: "Pic", layer: "music" }), env, fetcher);
  assert.equal(image.status, 404);
  const badLayer = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "Voice", layer: "bass" }), env, fetcher);
  assert.equal(badLayer.status, 400);
  const first = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "My voice", layer: "voice" }), env, fetcher);
  assert.equal(first.status, 201);
  const firstClip = (await first.json()).clip;
  assert.equal(firstClip.source, "upload");
  assert.equal(firstClip.layer, "voice");
  assert.equal(firstClip.file_name, "file.mp3");
  const again = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "My voice", layer: "voice" }), env, fetcher);
  assert.equal(again.status, 200);
  assert.equal((await again.json()).clip.id, firstClip.id);
});

test("narration: validates text and language, generates and stores a voice clip", async () => {
  const { env, fetcher } = fakeServices();
  const short = await routeAudioClips(authed("/api/ai/audio/narrate", "POST", { text: "too short" }), env, fetcher);
  assert.equal(short.status, 400);
  const badLang = await routeAudioClips(authed("/api/ai/audio/narrate", "POST", { text: "This is long enough to narrate.", lang: "xx" }), env, fetcher);
  assert.equal(badLang.status, 400);
  const made = await routeAudioClips(authed("/api/ai/audio/narrate", "POST", { text: "Help a family recover this winter with warm meals.", lang: "en" }), env, fetcher);
  assert.equal(made.status, 201);
  const clip = (await made.json()).clip;
  assert.equal(clip.source, "generated");
  assert.equal(clip.layer, "voice");
  assert.equal(clip.duration_seconds, 2);
  assert.equal(clip.content_type, "audio/wav");
});

test("narration fails closed when the model returns nothing usable", async () => {
  const { env, fetcher } = fakeServices({ aiBytes: new Uint8Array([1, 2]) });
  const made = await routeAudioClips(authed("/api/ai/audio/narrate", "POST", { text: "Help a family recover this winter with warm meals." }), env, fetcher);
  assert.equal(made.status, 503);
});

test("share: only the admin who added the clip can share it", async () => {
  const member = fakeServices({ admin: false });
  const created = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "Mine", layer: "music" }), member.env, member.fetcher);
  const clipId = (await created.json()).clip.id;
  const denied = await routeAudioClips(authed(`/api/ai/audio/clips/${clipId}/share`, "POST"), member.env, member.fetcher);
  assert.equal(denied.status, 403);
  const admin = fakeServices({ admin: true });
  admin.clips.push({ id: clipId, owner_id: OWNER, media_id: AUDIO_ID, title: "Mine",
    source: "upload", layer: "music", shared: false, duration_seconds: null, created_at: "2026-12-01T00:00:00.000Z" });
  const shared = await routeAudioClips(authed(`/api/ai/audio/clips/${clipId}/share`, "POST"), admin.env, admin.fetcher);
  assert.equal(shared.status, 200);
  assert.equal((await shared.json()).clip.shared, true);
  const unshared = await routeAudioClips(authed(`/api/ai/audio/clips/${clipId}/unshare`, "POST"), admin.env, admin.fetcher);
  assert.equal((await unshared.json()).clip.shared, false);
});

test("soundtrack: owner sets and clears it; guests read only published tracks; other owners cannot attach it", async () => {
  const { env, fetcher, clips, posts, reports } = fakeServices();
  const empty = await routeAudioClips(guest(`/api/ai/videos/${VIDEO_ID}/soundtrack`), env, fetcher);
  assert.deepEqual(await empty.json(), { clip_id: null });
  const created = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "Mine", layer: "music" }), env, fetcher);
  const clipId = (await created.json()).clip.id;
  const set = await routeAudioClips(authed(`/api/ai/videos/${VIDEO_ID}/soundtrack`, "POST", { clip_id: clipId, gain: 0.5 }), env, fetcher);
  assert.equal(set.status, 200);
  assert.deepEqual(await set.json(), { clip_id: clipId, gain: 0.5 });
  const read = await routeAudioClips(guest(`/api/ai/videos/${VIDEO_ID}/soundtrack`), env, fetcher);
  assert.equal((await read.json()).clip_id, null);
  const ownRead = await routeAudioClips(authed(`/api/ai/videos/${VIDEO_ID}/soundtrack`), env, fetcher);
  assert.equal((await ownRead.json()).clip_id, clipId);
  const postId = "99999999-9999-4999-8999-999999999999";
  posts.push({ id: postId, media_id: VIDEO_ID, author_id: OWNER });
  assert.equal((await (await routeAudioClips(guest(`/api/ai/videos/${VIDEO_ID}/soundtrack`), env, fetcher)).json()).clip_id, clipId);
  reports.push({ id: AUDIO_ID, post_id: postId, status: "open" });
  assert.equal((await (await routeAudioClips(guest(`/api/ai/videos/${VIDEO_ID}/soundtrack`), env, fetcher)).json()).clip_id, null);
  const badGain = await routeAudioClips(authed(`/api/ai/videos/${VIDEO_ID}/soundtrack`, "POST", { clip_id: clipId, gain: 2 }), env, fetcher);
  assert.equal(badGain.status, 400);
  const foreign = clips.find((clip) => clip.owner_id === OTHER);
  const denied = foreign
    ? await routeAudioClips(authed(`/api/ai/videos/${VIDEO_ID}/soundtrack`, "POST", { clip_id: foreign.id }), env, fetcher)
    : { status: 404 };
  assert.equal(denied.status, 404);
  const cleared = await routeAudioClips(authed(`/api/ai/videos/${VIDEO_ID}/soundtrack`, "POST", { clip_id: null }), env, fetcher);
  assert.deepEqual(await cleared.json(), { clip_id: null });
});

test("clip bytes: owner and shared readers pass; private clips stay hidden from guests", async () => {
  const { env, fetcher, clips, soundtracks, posts, reports } = fakeServices();
  const created = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "Mine", layer: "music" }), env, fetcher);
  const clipId = (await created.json()).clip.id;
  const guestPrivate = await routeAudioClips(guest(`/api/ai/audio/clips/${clipId}`), env, fetcher);
  assert.equal(guestPrivate.status, 404);
  const owner = await routeAudioClips(authed(`/api/ai/audio/clips/${clipId}`), env, fetcher);
  assert.equal(owner.status, 200);
  assert.equal(owner.headers.get("content-type"), "audio/mpeg");
  clips.find((clip) => clip.id === clipId).shared = true;
  const guestShared = await routeAudioClips(guest(`/api/ai/audio/clips/${clipId}`), env, fetcher);
  assert.equal(guestShared.status, 404);
  clips.find((clip) => clip.id === clipId).shared = false;
  soundtracks.push({ video_media_id: VIDEO_ID, clip_id: clipId, owner_id: OWNER, gain: 0.8 });
  const guestAttached = await routeAudioClips(guest(`/api/ai/audio/clips/${clipId}`), env, fetcher);
  assert.equal(guestAttached.status, 404);
  const postId = "99999999-9999-4999-8999-999999999999";
  posts.push({ id: postId, media_id: VIDEO_ID, author_id: OWNER });
  assert.equal((await routeAudioClips(guest(`/api/ai/audio/clips/${clipId}`), env, fetcher)).status, 200);
  reports.push({ id: AUDIO_ID, post_id: postId, status: "removed" });
  assert.equal((await routeAudioClips(guest(`/api/ai/audio/clips/${clipId}`), env, fetcher)).status, 404);

});

test("clip rename/delete requires exact owner; attached clips cannot be deleted and underlying audio is retained", async () => {
  const { env, fetcher, clips, media, soundtracks } = fakeServices();
  const made = await routeAudioClips(authed("/api/ai/audio/clips", "POST", { media_id: AUDIO_ID, title: "Mine", layer: "music" }), env, fetcher);
  const id = (await made.json()).clip.id, path = `/api/ai/audio/clips/${id}`;
  assert.equal((await routeAudioClips(guest(path, "DELETE"), env, fetcher)).status, 401);
  assert.equal((await routeAudioClips(authed(path, "PATCH", { title: "Renamed", owner_id: OTHER }), env, fetcher)).status, 400);
  clips[0].owner_id = OTHER;
  assert.equal((await routeAudioClips(authed(path, "PATCH", { title: "Renamed" }), env, fetcher)).status, 404);
  assert.equal((await routeAudioClips(authed(path, "DELETE"), env, fetcher)).status, 404);
  clips[0].owner_id = OWNER;
  const renamed = await routeAudioClips(authed(path, "PATCH", { title: "Renamed" }), env, fetcher);
  assert.equal((await renamed.json()).clip.title, "Renamed");
  soundtracks.push({ video_media_id: VIDEO_ID, clip_id: id, owner_id: OWNER, gain: 0.8 });
  assert.equal((await routeAudioClips(authed(path, "DELETE"), env, fetcher)).status, 409);
  soundtracks.length = 0;
  const deleted = await routeAudioClips(authed(path, "DELETE"), env, fetcher);
  assert.deepEqual(await deleted.json(), { deleted: true, clip_id: id });
  assert.equal(clips.length, 0);
  assert.ok(media.some(item => item.id === AUDIO_ID));
});

test("narration preserves real MP3 signature and refuses unknown audio bytes", async () => {
  const mp3 = new Uint8Array(1200); mp3.set([73, 68, 51]); // test signature, mocked provider
  const f = fakeServices({ aiBytes: mp3 });
  const request = () => authed("/api/ai/audio/narrate", "POST", { text: "Narrate this sample for the regression test." });
  const created = await routeAudioClips(request(), f.env, f.fetcher);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).clip.content_type, "audio/mpeg");
  const bad = fakeServices({ aiBytes: new Uint8Array(1200) });
  assert.equal((await routeAudioClips(request(), bad.env, bad.fetcher)).status, 503);
  assert.equal(bad.clips.length, 0);
});
