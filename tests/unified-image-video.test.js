// Unified image + video workflow (owner direction 2026-12-20): IFund
// image stills and uploaded stills as start/end frames and storyboard
// scenes for self-hosted, concierge, and platform/BYOK image-to-video,
// with honest provenance and a no-scroll tabbed editor.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateVideoRequest, buildConciergeBrief, routeVideoGeneration,
} from "../worker/videoGeneration.js";
import {
  resolveFrames, frameBriefLines, signFrameAccess, verifyFrameAccess,
} from "../worker/videoFrames.js";
import {
  buildCustomJobPayload, buildComfyUiWorkflow, hashConnectorToken,
} from "../worker/selfHostedVideo.js";
import { onRequest } from "../apps/web/functions/api/ai/videos/[[path]].js";

const API = "https://interplanetaryfund.com";
const OWNER = "11111111-1111-4111-8111-111111111111";
const JWT = "header.payload.signature-0123456789abcdef";
const PROMPT = "A slow sunrise over a community garden book stall";
const GOAL = "Community garden tools library plan";
const rid = (n) => `33333333-3333-4333-8333-33333333333${n}`;
const START_ID = "44444444-4444-4444-8444-444444444441";
const END_ID = "44444444-4444-4444-8444-444444444442";
const OTHER_ID = "44444444-4444-4444-8444-444444444443";
const CONNECTOR_TOKEN = "ifund_connector_" + "a".repeat(64);

const jpeg = (size = 2048) => {
  const bytes = new Uint8Array(size);
  bytes.set([255, 216, 255, 224], 0);
  return bytes;
};
const mediaRow = (id, provenance, owner = OWNER) => ({
  id, owner_id: owner, content_kind: "image", content_type: "image/jpeg",
  file_name: id.slice(-1) + ".jpg", file_size: 2048, provenance,
  object_path: `private/member-media/${owner}/${id}.jpg`,
  object_etag: "etag", object_sha256: "a".repeat(64),
  deletion_requested_at: null,
});

function fakeServices(external = () => { throw new Error("unexpected external call"); }) {
  const jobs = new Map();
  const media = [mediaRow(START_ID, "ifund-image"), mediaRow(END_ID, "uploaded")];
  const state = { server: null, reserveCalls: 0 };
  const bucketStore = new Map(media.map((row) => [row.object_path, {
    bytes: jpeg(), size: 2048, etag: "etag",
    httpMetadata: { contentType: "image/jpeg" },
    customMetadata: { owner_id: OWNER, sha256: "a".repeat(64) },
    uploaded: new Date(),
  }]));
  const bucket = {
    store: bucketStore,
    async put(key, bytes, options = {}) {
      const copy = new Uint8Array(bytes);
      bucketStore.set(key, { bytes: copy, size: copy.length, etag: "etag-" + copy.length,
        httpMetadata: options.httpMetadata, customMetadata: options.customMetadata, uploaded: new Date() });
    },
    async head(key) { const o = bucketStore.get(key);
      return o ? { size: o.size, etag: o.etag, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, uploaded: o.uploaded } : null; },
    async get(key) { const o = bucketStore.get(key);
      return o ? { ...o, arrayBuffer: async () => o.bytes.slice().buffer } : null; },
    async delete(key) { bucketStore.delete(key); },
    async list() { return { objects: [], truncated: false }; },
  };
  const fetcher = async (url, options = {}) => {
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: OWNER, is_anonymous: false, email_confirmed_at: "2026-01-01T00:00:00Z" });
    if (url.includes("/rest/v1/ifund_profiles?"))
      return Response.json([{ account_status: "active", account_deletion_pending: false }]);
    if (url.includes("/rest/v1/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: OWNER, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_ai_content_reserve")) {
      state.reserveCalls++;
      return Response.json({ allowed: true, state: "reserved", remaining: 14, tracked: true });
    }
    if (url.endsWith("/rpc/ifund_ai_content_complete")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_ai_content_complete_for_owner")) return Response.json(true);
    if (url.includes("/rest/v1/ifund_self_hosted_video_servers")) {
      const parsed = new URL(url);
      if (options.method === "POST") { state.server = { ...JSON.parse(options.body) }; return Response.json([state.server]); }
      if (options.method === "PATCH") {
        if (!state.server) return Response.json([]);
        Object.assign(state.server, JSON.parse(options.body));
        return Response.json([state.server]);
      }
      const hash = parsed.searchParams.get("connector_token_hash")?.slice(3);
      if (hash) return Response.json(state.server?.connector_token_hash === hash ? [state.server] : []);
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      return Response.json(state.server && state.server.owner_id === owner ? [state.server] : []);
    }
    if (url.includes("/rest/v1/ifund_video_generations")) {
      const parsed = new URL(url);
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        jobs.set(row.owner_id + "/" + row.request_id,
          { provider_job_id: null, provider_video_url: null, media_id: null, error: null, brief: null, ...row });
        return Response.json([jobs.get(row.owner_id + "/" + row.request_id)]);
      }
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      const requestId = parsed.searchParams.get("request_id")?.slice(3);
      if (options.method === "PATCH") {
        const job = jobs.get(owner + "/" + requestId);
        if (!job) return Response.json([]);
        const stateFilter = parsed.searchParams.get("state");
        if (stateFilter?.startsWith("eq.") && job.state !== stateFilter.slice(3)) return Response.json([]);
        if (stateFilter?.startsWith("in.(") && !stateFilter.slice(4, -1).split(",").includes(job.state)) return Response.json([]);
        Object.assign(job, JSON.parse(options.body));
        return Response.json([job]);
      }
      if (requestId && owner) { const job = jobs.get(owner + "/" + requestId); return Response.json(job ? [job] : []); }
      if (requestId) { const job = [...jobs.values()].find((r) => r.request_id === requestId); return Response.json(job ? [job] : []); }
      let rows = [...jobs.values()];
      if (owner) rows = rows.filter((r) => r.owner_id === owner);
      const provider = parsed.searchParams.get("provider")?.slice(3);
      if (provider) rows = rows.filter((r) => r.provider === provider);
      const stateFilter = parsed.searchParams.get("state");
      if (stateFilter?.startsWith("eq.")) rows = rows.filter((r) => r.state === stateFilter.slice(3));
      if (stateFilter?.startsWith("in.(")) rows = rows.filter((r) => stateFilter.slice(4, -1).split(",").includes(r.state));
      return Response.json(rows);
    }
    if (url.includes("/rest/v1/ifund_member_media")) {
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        media.push(row);
        return Response.json([{ id: row.id, owner_id: row.owner_id, object_sha256: row.object_sha256 }]);
      }
      const parsed = new URL(url);
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      const rawId = parsed.searchParams.get("id") || "";
      const inList = rawId.startsWith("in.(") ? rawId.slice(4, -1).split(",") : null;
      const id = rawId.startsWith("eq.") ? rawId.slice(3) : null;
      return Response.json(media.filter((row) =>
        (!owner || row.owner_id === owner) &&
        (!id || row.id === id) &&
        (!inList || inList.includes(row.id))));
    }
    return external(url, options);
  };
  return { fetcher, jobs, media, state, bucket };
}

function baseEnv(bucket, extra = {}) {
  return {
    IFUND_VIDEO_AI_ENABLED: "enabled",
    IFUND_VIDEO_PROVIDER: "executive-concierge",
    CONCIERGE_PICKUP_SECRET: "concierge-secret-0123456789",
    OAUTH_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
    SUPABASE_SECRET_KEY: "sb_secret_mock_service",
    IFUND_CAMPAIGN_MEDIA_ENABLED: "enabled",
    IFUND_CAMPAIGN_MEDIA: bucket,
    ...extra,
  };
}
const memberReq = (path, method = "GET", body, headers = {}) => new Request(API + path, {
  method,
  headers: { Authorization: "Bearer " + JWT, "Content-Type": "application/json", ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const generate = (env, fetcher, body) =>
  routeVideoGeneration(memberReq("/api/ai/videos/generate", "POST", body), env, fetcher);

async function seedConnectorServer(services) {
  services.state.server = {
    owner_id: OWNER, server_type: "connector", base_url: null,
    api_key_ciphertext: null, model: "Wan2.2-TI2V-5B", workflow_json: null,
    connector_token_hash: await hashConnectorToken(CONNECTOR_TOKEN),
    connector_last_seen_at: null,
  };
}

// --- validation / provenance ------------------------------------------------

test("frame and scene validation: library, link+rights, legacy, limits", () => {
  const base = { prompt: PROMPT, request_id: rid(1), goal_title: GOAL };
  const library = validateVideoRequest({ ...base, start_frame: { media_id: START_ID } });
  assert.equal(library.mode, "image");
  assert.deepEqual(library.startFrame, { source: "library", mediaId: START_ID });
  const legacy = validateVideoRequest({ ...base,
    image_url: "https://images.example.org/a.jpg", rights_confirmed: true });
  assert.deepEqual(legacy.startFrame, { source: "url", url: "https://images.example.org/a.jpg" });
  assert.throws(() => validateVideoRequest({ ...base,
    start_frame: { url: "https://images.example.org/a.jpg" } }), /right to animate/);
  assert.throws(() => validateVideoRequest({ ...base,
    start_frame: { media_id: START_ID, url: "https://images.example.org/a.jpg", rights_confirmed: true } }),
    /not both/);
  assert.throws(() => validateVideoRequest({ ...base,
    image_url: "https://images.example.org/a.jpg", rights_confirmed: true,
    start_frame: { media_id: START_ID } }), /one start frame/);
  assert.throws(() => validateVideoRequest({ ...base,
    scenes: Array.from({ length: 9 }, () => ({ prompt: "a scene", duration_seconds: 5 })) }),
    /up to 8 scenes/);
  assert.throws(() => validateVideoRequest({ ...base,
    scenes: [{ prompt: "x", duration_seconds: 5 }] }), /scene 1/i);
  const scenes = validateVideoRequest({ ...base, scenes: [
    { frame: { media_id: START_ID }, prompt: "Opening shot", duration_seconds: 4 },
    { prompt: "Closing shot", duration_seconds: 6 },
  ] });
  assert.equal(scenes.scenes.length, 2);
  assert.equal(scenes.mode, "image");
});

test("provenance resolves from the stored record, never the client", () => {
  const rows = new Map([
    [START_ID, mediaRow(START_ID, "ifund-image")],
    [END_ID, mediaRow(END_ID, "extracted-frame")],
  ]);
  const resolved = resolveFrames({
    startFrame: { source: "library", mediaId: START_ID },
    endFrame: { source: "library", mediaId: END_ID },
    scenes: [{ frame: { source: "url", url: "https://images.example.org/x.jpg" },
      prompt: "Scene", durationSeconds: 5 }],
  }, rows);
  assert.equal(resolved.startFrame.provenance, "ifund-image");
  // An extracted/uploaded still is never upgraded to IFund-generated.
  assert.equal(resolved.endFrame.provenance, "extracted-frame");
  assert.equal(resolved.scenes[0].frame.provenance, "external-url");
  assert.throws(() => resolveFrames({
    startFrame: { source: "library", mediaId: OTHER_ID }, endFrame: null, scenes: [],
  }, rows), /your own media library/);
});

test("brief carries frames, storyboard, provenance, and download paths within the cap", () => {
  const brief = buildConciergeBrief({
    goal: { title: GOAL }, prompt: PROMPT, mode: "image",
    resolution: "720P", ratio: "9:16", duration: 5,
    startFrame: { source: "library", media_id: START_ID, file_name: "1.jpg", provenance: "ifund-image" },
    endFrame: { source: "library", media_id: END_ID, file_name: "2.jpg", provenance: "uploaded" },
    scenes: [{ frame: { source: "url", url: "https://images.example.org/s.jpg", provenance: "external-url" },
      prompt: "Volunteers open the stall", duration_seconds: 4 }],
    frameDownloadBase: "/api/ai/videos/concierge/jobs/" + rid(2) + "/frames",
  });
  assert.match(brief, /Start frame.*IFund-generated image/);
  assert.match(brief, /End frame.*Uploaded image/);
  assert.match(brief, /Scene 1 \(4 seconds\): Volunteers open the stall/);
  assert.match(brief, /frames\/start/);
  assert.ok(brief.length <= 4000);
  assert.match(frameBriefLines({ startFrame: null, endFrame: null, scenes: [] }).join(""), /^$/);
});

test("custom payload and ComfyUI placeholders carry start/end/scenes", () => {
  const payload = buildCustomJobPayload({
    jobId: rid(3), prompt: "brief", width: 720, height: 1280, durationSeconds: 5, seed: 1,
    startFrame: { source: "library", media_id: START_ID, provenance: "ifund-image",
      download_path: "/frames/start" },
    endFrame: { source: "url", url: "https://images.example.org/e.jpg", provenance: "external-url" },
    scenes: [{ prompt: "One", duration_seconds: 4, frame: null }],
  });
  assert.equal(payload.start_frame.provenance, "ifund-image");
  assert.equal(payload.end_frame.url, "https://images.example.org/e.jpg");
  assert.deepEqual(payload.source_image_urls, ["https://images.example.org/e.jpg"]);
  assert.equal(payload.scenes[0].prompt, "One");
  const wf = buildComfyUiWorkflow({
    prompt: "p", width: 720, height: 1280, durationSeconds: 5, seed: 1,
    imageName: "start.jpg", endImageName: "end.jpg",
    workflow: { "1": { class_type: "LoadImage", inputs: { image: "__IFUND_END_IMAGE__" } }, "2": { class_type: "LoadImage", inputs: { image: "__IFUND_START_IMAGE__" } } },
  });
  assert.equal(wf["1"].inputs.image, "end.jpg");
});

test("signed frame access verifies per job and slot", async () => {
  const env = baseEnv({});
  const sig = await signFrameAccess(env, OWNER, rid(4), "start");
  assert.equal(await verifyFrameAccess(env, OWNER, rid(4), "start", sig), true);
  assert.equal(await verifyFrameAccess(env, OWNER, rid(4), "end", sig), false);
  assert.equal(await verifyFrameAccess(env, OWNER, rid(5), "start", sig), false);
});

// --- submit / pickup / download ----------------------------------------------

test("self-hosted submit records frames+scenes; connector pickup and frame download work", async () => {
  const services = fakeServices();
  await seedConnectorServer(services);
  const env = baseEnv(services.bucket);
  const res = await generate(env, services.fetcher, {
    prompt: PROMPT, request_id: rid(6), goal_title: GOAL, provider: "self-hosted",
    start_frame: { media_id: START_ID }, end_frame: { media_id: END_ID },
    scenes: [{ frame: { media_id: START_ID }, prompt: "Opening the stall", duration_seconds: 4 }],
  });
  assert.equal(res.status, 202);
  const { job } = await res.json();
  assert.equal(job.start_frame.provenance, "ifund-image");
  assert.equal(job.end_frame.provenance, "uploaded");
  assert.equal(job.scenes.length, 1);
  const stored = [...services.jobs.values()][0];
  assert.match(stored.brief, /Start frame/);
  assert.match(stored.brief, /self-hosted\/jobs\/.*\/frames\/start/);

  const pending = await routeVideoGeneration(new Request(
    API + "/api/ai/videos/self-hosted/pending",
    { headers: { "x-ifund-connector-token": CONNECTOR_TOKEN } }), env, services.fetcher);
  assert.equal(pending.status, 200);
  const view = (await pending.json()).jobs[0];
  assert.equal(view.start_frame.download_path,
    `/api/ai/videos/self-hosted/jobs/${rid(6)}/frames/start`);
  assert.equal(view.scenes[0].frame.provenance, "ifund-image");

  const frame = await routeVideoGeneration(new Request(
    API + view.start_frame.download_path,
    { headers: { "x-ifund-connector-token": CONNECTOR_TOKEN } }), env, services.fetcher);
  assert.equal(frame.status, 200);
  assert.equal(frame.headers.get("x-ifund-frame-provenance"), "ifund-image");
  assert.equal((await frame.arrayBuffer()).byteLength, 2048);

  const denied = await routeVideoGeneration(new Request(
    API + view.start_frame.download_path,
    { headers: { "x-ifund-connector-token": "ifund_connector_" + "b".repeat(64) } }),
    env, services.fetcher);
  assert.equal(denied.status, 401);
});

test("another member's frame still is refused before allowance is reserved", async () => {
  const services = fakeServices();
  services.media.push(mediaRow(OTHER_ID, "uploaded", "22222222-2222-4222-8222-222222222222"));
  await seedConnectorServer(services);
  const env = baseEnv(services.bucket);
  const res = await generate(env, services.fetcher, {
    prompt: PROMPT, request_id: rid(7), goal_title: GOAL, provider: "self-hosted",
    start_frame: { media_id: OTHER_ID },
  });
  assert.equal(res.status, 422);
  assert.equal(services.state.reserveCalls, 0);
  assert.equal(services.jobs.size, 0);
});

test("concierge brief and pickup carry the storyboard; frame download needs the secret", async () => {
  const services = fakeServices();
  const env = baseEnv(services.bucket);
  const res = await generate(env, services.fetcher, {
    prompt: PROMPT, request_id: rid(8), goal_title: GOAL,
    start_frame: { media_id: START_ID },
    scenes: [{ frame: { media_id: END_ID }, prompt: "Closing the stall", duration_seconds: 6 }],
  });
  assert.equal(res.status, 202);
  const pending = await routeVideoGeneration(new Request(
    API + "/api/ai/videos/concierge/pending",
    { headers: { "x-concierge-secret": "concierge-secret-0123456789" } }), env, services.fetcher);
  const view = (await pending.json()).jobs[0];
  assert.match(view.brief, /Scene 1 \(6 seconds\)/);
  assert.equal(view.scenes[0].frame.provenance, "uploaded");
  const frame = await routeVideoGeneration(new Request(
    API + view.start_frame.download_path,
    { headers: { "x-concierge-secret": "concierge-secret-0123456789" } }), env, services.fetcher);
  assert.equal(frame.status, 200);
  const denied = await routeVideoGeneration(new Request(
    API + view.start_frame.download_path,
    { headers: { "x-concierge-secret": "wrong-secret-0123456789" } }), env, services.fetcher);
  assert.equal(denied.status, 401);
});

test("platform provider animates a library start frame via signed URL; end frame refused", async () => {
  const seen = [];
  const services = fakeServices();
  const env = baseEnv(services.bucket, {
    IFUND_VIDEO_PROVIDER: "cloudflare-workers-ai",
    AI: { run: async (model, payload) => {
      seen.push({ model, payload });
      return { result: { video: "https://provider.example.org/out.mp4" } };
    } },
  });
  // Provider result download goes through the fetcher.
  const fetcher = async (url, options) => {
    if (url === "https://provider.example.org/out.mp4") {
      const bytes = new Uint8Array(2048);
      bytes.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109], 0);
      return new Response(bytes, { headers: { "content-type": "video/mp4" } });
    }
    return services.fetcher(url, options);
  };
  const refused = await generate(env, fetcher, {
    prompt: PROMPT, request_id: rid(9), goal_title: GOAL,
    start_frame: { media_id: START_ID }, end_frame: { media_id: END_ID },
  });
  assert.equal(refused.status, 422);
  assert.match((await refused.json()).error, /end frame needs your own server/i);

  const res = await generate(env, fetcher, {
    prompt: PROMPT, request_id: rid(0), goal_title: GOAL,
    start_frame: { media_id: START_ID },
  });
  assert.equal(res.status, 202, await res.clone().text());
  // While the job is active the signed URL serves the still.
  const sig = await signFrameAccess(env, OWNER, rid(0), "start");
  const live = await routeVideoGeneration(
    new Request(`${API}/api/ai/videos/jobs/${rid(0)}/frames/start?sig=${sig}`), env, fetcher);
  assert.equal(live.status, 200);
  const advance = await routeVideoGeneration(
    memberReq(`/api/ai/videos/jobs/${rid(0)}/advance`, "POST", {}), env, fetcher);
  assert.equal(advance.status, 200);
  assert.equal(seen.length, 1);
  assert.match(seen[0].payload.image,
    new RegExp(`/api/ai/videos/jobs/${rid(0)}/frames/start\\?sig=[a-f0-9]{64}$`));
  // Once the job settles the signed URL stops working; a tampered one
  // never works.
  const signed = await routeVideoGeneration(new Request(seen[0].payload.image), env, fetcher);
  assert.equal(signed.status, 401);
  const tampered = await routeVideoGeneration(
    new Request(seen[0].payload.image.replace(/sig=./, "sig=0")), env, fetcher);
  assert.equal(tampered.status, 401);
});

// --- Pages forwarding + editor UI contract ------------------------------------

test("Pages entrypoint forwards self-hosted and frame routes, not foreign ones", async () => {
  for (const path of [
    "/api/ai/videos/self-hosted/server",
    "/api/ai/videos/self-hosted/pending",
    `/api/ai/videos/self-hosted/jobs/${rid(1)}/frames/start`,
    `/api/ai/videos/concierge/jobs/${rid(1)}/frames/scene-1`,
    `/api/ai/videos/jobs/${rid(1)}/frames/start`,
  ]) {
    const res = await onRequest({ request: new Request(API + path), env: {} });
    assert.notEqual(res.status, 404, path);
  }
  const foreign = await onRequest({
    request: new Request(API + "/api/ai/videos/self-hosted/anything"), env: {} });
  assert.equal(foreign.status, 404);
});

test("editor has a persistent fixed outer workspace, tool pane and pinned actions; phone fit requires runtime verification", () => {
  const component = readFileSync(
    new URL("../apps/web/src/pages/AIVideoStudio.jsx", import.meta.url), "utf8");
  const css = readFileSync(
    new URL("../apps/web/src/styles-ifund-studio.css", import.meta.url), "utf8");
  for (const tab of ["image", "video", "storyboard", "audio", "publish"])
    assert.match(component, new RegExp(`\\["${tab}",`));
  // Panels stay mounted (hidden), so project state persists across tabs.
  assert.match(component, /hidden=\{editorTab !== "image"\}/);
  assert.match(component, /hidden=\{editorTab !== "storyboard"\}/);
  assert.match(component, /ifund-unified-bar/);
  assert.match(component, /Save project/);
  assert.match(component, />\s*Post\s*</);
  // Type-to-find library picker, provenance labels, frame extract loop.
  assert.match(component, /Type part of the file name/);
  assert.doesNotMatch(component, /<datalist/); // visible options, Android-safe
  assert.match(component, /IFund-generated image/);
  assert.match(component, /labelled uploaded, never IFund-generated/);
  assert.match(component, /canvas\.toBlob/);
  assert.match(component, /Use as start frame and regenerate/);
  assert.match(component, /Move up/);
  assert.doesNotMatch(component, /\bdeck\b/i);
  const outer = readFileSync(new URL("../apps/web/src/pages/MediaStudio.jsx", import.meta.url), "utf8");
  assert.match(outer, /className="ifund-project-actions"/);
  assert.match(outer, /onClick=\{storeProject\}>Save draft/);
  assert.match(outer, /onClick=\{\(\)=>goMode\("publish"\)\}>Post \/ Publish/);
  assert.match(outer, /ProjectToolFinder viewportRef=\{viewportRef\}/);
  // Fixed frame, internal panel scroll, sticky bar, phone-width rules.
  assert.match(css, /\.ifund-studio-screen \{\s*flex: 1 1 auto; min-height: 0;/);
  assert.match(css, /\[data-page-scroll\]\.ifund-studio-route \{[^}]*overflow: hidden/);
  assert.match(css, /\.ifund-unified-panel \{[^}]*overflow-y: auto/);
  assert.match(css, /\.ifund-unified-bar \{\s*flex: 0 0 auto; display: flex/);
  assert.match(css, /@media \(max-width: 480px\) \{[\s\S]*?\.ifund-unified-tab/);
  assert.match(css, /\.ifund-unified-tab \{[^}]*min-width: 0/);
});
