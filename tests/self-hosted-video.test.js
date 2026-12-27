import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePublicHttpsUrl, validateResultUrl, validateServerConfig, safeFetch,
  buildComfyUiPayload, buildComfyUiWorkflow, buildCustomJobPayload,
  mapCustomJobState, mapComfyHistory, comfyViewUrl, frameSize,
  signCallback, verifyCallback, deriveCallbackSecret,
  generateConnectorToken, hashConnectorToken, SelfHostedConfigError,
} from "../worker/selfHostedVideo.js";
import { routeVideoGeneration, selfHostedVideoReady } from "../worker/videoGeneration.js";

const API = "https://interplanetaryfund.com";
const OWNER = "11111111-1111-4111-8111-111111111111";
const JWT = "header.payload.signature-0123456789abcdef";
const PROMPT = "A slow sunrise over a community garden book stall";
const GOAL = "Community garden tools library plan";
const rid = (n) => `33333333-3333-4333-8333-33333333333${n}`;

function mp4Bytes(size = 2048) {
  const bytes = new Uint8Array(size);
  bytes.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109], 0);
  // Minimal valid ftyp + moov/mvhd duration metadata (five seconds).
  const view = new DataView(bytes.buffer);
  view.setUint32(24, 36); bytes.set(new TextEncoder().encode('moov'),28);
  view.setUint32(32, 28); bytes.set(new TextEncoder().encode('mvhd'),36);
  view.setUint32(52, 1000); view.setUint32(56, 5000);
  view.setUint32(60, size - 60); bytes.set(new TextEncoder().encode('mdat'),64);
  return bytes;
}
function fakeBucket() {
  const store = new Map();
  return {
    store,
    async put(key, bytes, options = {}) {
      const copy = new Uint8Array(bytes);
      store.set(key, { bytes: copy, size: copy.length, etag: "etag-" + copy.length,
        httpMetadata: options.httpMetadata, customMetadata: options.customMetadata, uploaded: new Date() });
    },
    async head(key) {
      const o = store.get(key);
      return o ? { size: o.size, etag: o.etag, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata, uploaded: o.uploaded } : null;
    },
    async get(key) {
      const o = store.get(key);
      return o ? { size: o.size, etag: o.etag, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata,
        arrayBuffer: async () => o.bytes.slice().buffer } : null;
    },
    async delete(key) { store.delete(key); },
    async list() { return { objects: [], truncated: false }; },
  };
}

// Minimal in-memory Supabase + external-server fake. `external(url, options)`
// handles the member's own server; anything unhandled throws so a test can
// never silently reach the network.
function fakeServices(external = () => { throw new Error("unexpected external call"); }) {
  const jobs = new Map();
  const media = [];
  const state = { server: null, completeCalls: 0, ownerCompleteCalls: 0, reserveCalls: 0 };
  const key = (owner, request) => owner + "/" + request;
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
    if (url.endsWith("/rpc/ifund_ai_content_complete")) { state.completeCalls++; return Response.json(true); }
    if (url.endsWith("/rpc/ifund_ai_content_complete_for_owner")) { state.ownerCompleteCalls++; return Response.json(true); }
    if (url.includes("/rest/v1/ifund_self_hosted_video_servers")) {
      const parsed = new URL(url);
      if (options.method === "POST") {
        state.server = { ...JSON.parse(options.body) };
        return Response.json([state.server]);
      }
      if (options.method === "PATCH") {
        if (!state.server) return Response.json([]);
        Object.assign(state.server, JSON.parse(options.body));
        return options.headers?.prefer?.includes("representation")
          ? Response.json([state.server]) : new Response(null, { status: 204 });
      }
      if (options.method === "DELETE") { state.server = null; return new Response(null, { status: 204 }); }
      const hash = parsed.searchParams.get("connector_token_hash")?.slice(3);
      if (hash) return Response.json(state.server?.connector_token_hash === hash ? [state.server] : []);
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      return Response.json(state.server && state.server.owner_id === owner ? [state.server] : []);
    }
    if (url.includes("/rest/v1/ifund_video_generations")) {
      const parsed = new URL(url);
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        jobs.set(key(row.owner_id, row.request_id),
          { provider_job_id: null, provider_video_url: null, media_id: null, error: null, brief: null, ...row });
        return Response.json([jobs.get(key(row.owner_id, row.request_id))]);
      }
      const owner = parsed.searchParams.get("owner_id")?.slice(3);
      const requestId = parsed.searchParams.get("request_id")?.slice(3);
      if (options.method === "PATCH") {
        const job = jobs.get(key(owner, requestId));
        if (!job) return Response.json([]);
        const stateFilter = parsed.searchParams.get("state");
        if (stateFilter?.startsWith("eq.") && job.state !== stateFilter.slice(3)) return Response.json([]);
        if (stateFilter?.startsWith("in.(") &&
            !stateFilter.slice(4, -1).split(",").includes(job.state)) return Response.json([]);
        const updatedFilter = parsed.searchParams.get("updated_at")?.slice(3);
        if (updatedFilter && job.updated_at !== updatedFilter) return Response.json([]);
        Object.assign(job, JSON.parse(options.body));
        return Response.json([job]);
      }
      if (requestId && owner) {
        const job = jobs.get(key(owner, requestId));
        return Response.json(job ? [job] : []);
      }
      if (requestId) {
        return Response.json([...jobs.values()].filter(row => row.request_id === requestId)
          .slice(0, Number(parsed.searchParams.get("limit") || 100)));
      }
      // List reads: active-job count and connector pending.
      let rows = [...jobs.values()];
      if (owner) rows = rows.filter((row) => row.owner_id === owner);
      const provider = parsed.searchParams.get("provider")?.slice(3);
      if (provider) rows = rows.filter((row) => row.provider === provider);
      const stateFilter = parsed.searchParams.get("state");
      if (stateFilter?.startsWith("eq.")) rows = rows.filter((row) => row.state === stateFilter.slice(3));
      if (stateFilter?.startsWith("in.("))
        rows = rows.filter((row) => stateFilter.slice(4, -1).split(",").includes(row.state));
      return Response.json(rows);
    }
    if (url.includes("/rest/v1/ifund_member_media")) {
      if (options.method === "POST") {
        const row = JSON.parse(options.body);
        media.push(row);
        return Response.json([{ id: row.id, owner_id: row.owner_id, object_sha256: row.object_sha256 }]);
      }
      return Response.json([]);
    }
    return external(url, options);
  };
  return { fetcher, jobs, media, state };
}

function baseEnv(bucket) {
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
  };
}
const memberReq = (path, method = "GET", body) => new Request(API + path, {
  method,
  headers: { Authorization: "Bearer " + JWT, "Content-Type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const generateReq = (n) => memberReq("/api/ai/videos/generate", "POST",
  { prompt: PROMPT, request_id: rid(n), goal_title: GOAL, provider: "self-hosted" });
const advanceReq = (n) => memberReq(`/api/ai/videos/jobs/${rid(n)}/advance`, "POST", {});

// --- SSRF validation -------------------------------------------------------

test("SSRF: only public https URLs pass", () => {
  assert.equal(validatePublicHttpsUrl("https://gpu.example.com/"), "https://gpu.example.com");
  assert.equal(validatePublicHttpsUrl("https://gpu.example.com:8443/comfy"), "https://gpu.example.com:8443/comfy");
  assert.equal(validatePublicHttpsUrl("https://8.8.8.8/comfy"), "https://8.8.8.8/comfy");
  const blocked = [
    "http://gpu.example.com",                       // not https
    "https://user:pass@gpu.example.com",            // credentials
    "https://localhost:8188", "https://foo.localhost", "https://comfy.local",
    "https://server.internal", "https://nas.lan", "https://metadata.google.internal",
    "https://metadata", "https://instance-data",
    "https://127.0.0.1", "https://127.1.2.3", "https://10.0.0.5", "https://172.16.0.1",
    "https://172.31.255.255", "https://192.168.1.10", "https://169.254.169.254",
    "https://100.64.0.1", "https://0.0.0.0", "https://198.18.0.1", "https://192.0.2.1",
    "https://[::1]", "https://[fe80::1]", "https://[fd00::1]", "https://[::ffff:127.0.0.1]",
    "https://[::ffff:7f00:1]", "https://2130706433", // decimal loopback normalizes
    "https://224.0.0.1", "https://239.1.2.3", "https://[::127.0.0.1]", "https://[2002:c0a8:1::1]",
    "https://intranet", "not a url", "", "ftp://gpu.example.com",
  ];
  for (const url of blocked)
    assert.throws(() => validatePublicHttpsUrl(url), SelfHostedConfigError, url);
});

test("result URLs are held to the same SSRF rule", () => {
  assert.equal(validateResultUrl("https://gpu.example.com/out.mp4"), "https://gpu.example.com/out.mp4");
  assert.equal(validateResultUrl("http://gpu.example.com/out.mp4"), null);
  assert.equal(validateResultUrl("https://169.254.169.254/latest/meta-data"), null);
  assert.equal(validateResultUrl(undefined), null);
});

test("safeFetch refuses redirects to private addresses and strips auth cross-origin", async () => {
  const toPrivate = async () => new Response(null,
    { status: 302, headers: { location: "https://127.0.0.1/admin" } });
  await assert.rejects(() => safeFetch(toPrivate, "https://gpu.example.com/jobs"), SelfHostedConfigError);

  const seen = [];
  const crossOrigin = async (url, options) => {
    seen.push({ url, auth: options.headers?.Authorization });
    if (seen.length === 1)
      return new Response(null, { status: 307, headers: { location: "https://other.example.com/jobs" } });
    return Response.json({ ok: true });
  };
  const res = await safeFetch(crossOrigin, "https://gpu.example.com/jobs",
    { headers: { Authorization: "Bearer member-key" } });
  assert.equal(res.status, 200);
  assert.equal(seen[0].auth, "Bearer member-key");
  assert.equal(seen[1].auth, undefined);
});


test("safeFetch rejects cross-origin body redirects before forwarding any private bytes", async () => {
  let calls=0;
  for (const status of [301,302,303,307,308]) {
    calls=0;
    await assert.rejects(()=>safeFetch(async()=>{calls++;return new Response(null,{status,headers:{location:"https://other.example.com"}})},
      "https://gpu.example.com/jobs",{method:"POST",body:"private frame or callback secret"}),SelfHostedConfigError);
    assert.equal(calls,1);
  }
});

test("pinned workflow refuses unsupported end frame and unused custom start frame", () => {
  const input={prompt:"p",width:480,height:480,durationSeconds:5};
  assert.throws(()=>buildComfyUiWorkflow({...input,endImageName:"end.jpg"}),/does not accept an end frame/);
  assert.throws(()=>buildComfyUiWorkflow({...input,imageName:"start.jpg",workflow:{"1":{inputs:{x:"unused"}}}}),/does not accept a start frame/);
});

// --- Config, payloads, state mapping --------------------------------------

test("server config validation per type", () => {
  const comfy = validateServerConfig({ type: "comfyui", base_url: "https://gpu.example.com/" });
  assert.deepEqual([comfy.type, comfy.baseUrl, comfy.apiKey, comfy.model],
    ["comfyui", "https://gpu.example.com", null, "Wan2.2-TI2V-5B"]);
  // Users are never asked for an API key: sending one is rejected.
  assert.throws(() => validateServerConfig({ type: "comfyui",
    base_url: "https://gpu.example.com", api_key: "k" }), /Choose a server type/);
  // Connector needs no public URL; a local label is allowed and never fetched.
  const connector = validateServerConfig({ type: "connector", base_url: "http://127.0.0.1:8188" });
  assert.equal(connector.baseUrl, "http://127.0.0.1:8188");
  assert.equal(validateServerConfig({ type: "connector" }).baseUrl, null);
  assert.equal(validateServerConfig({ type: "custom", base_url: "https://x.example.com" }).apiKey, null);
  assert.throws(() => validateServerConfig({ type: "comfyui" }), /public https/);
  assert.throws(() => validateServerConfig({ type: "comfyui", base_url: "https://192.168.0.2:8188" }), /private or local/);
  assert.throws(() => validateServerConfig({ type: "nope", base_url: "https://x.example.com" }), /Choose/);
  assert.throws(() => validateServerConfig({ type: "custom", base_url: "https://x.example.com", evil: 1 }), /Choose a server type/);
  assert.throws(() => validateServerConfig({ type: "comfyui", base_url: "https://x.example.com", workflow: "{no" }), /not valid JSON/);
});

test("frame sizes follow resolution and ratio in multiples of 16", () => {
  assert.deepEqual(frameSize("720P", "9:16"), { width: 720, height: 1280 });
  assert.deepEqual(frameSize("480P", "16:9"), { width: 848, height: 480 });
  assert.deepEqual(frameSize("1080P", "1:1"), { width: 1088, height: 1088 });
});

test("ComfyUI payload carries the pinned Wan2.2-TI2V-5B workflow", () => {
  const payload = buildComfyUiPayload({
    jobId: rid(1), prompt: "brief text", width: 416, height: 720,
    durationSeconds: 5, seed: 42,
  });
  const wf = payload.prompt;
  assert.equal(wf["1"].inputs.unet_name, "wan2.2_ti2v_5B_fp16.safetensors");
  assert.equal(wf["2"].inputs.clip_name, "umt5_xxl_fp8_e4m3fn_scaled.safetensors");
  assert.equal(wf["3"].inputs.vae_name, "wan2.2_vae.safetensors");
  assert.equal(wf["4"].inputs.text, "brief text");
  assert.equal(wf["6"].class_type, "Wan22ImageToVideoLatent");
  assert.deepEqual([wf["6"].inputs.width, wf["6"].inputs.height, wf["6"].inputs.length], [416, 720, 121]);
  assert.equal(wf["7"].inputs.seed, 42);
  assert.equal(wf["9"].class_type, "SaveVideo");
});

test("member workflow placeholders are substituted with typed values", () => {
  const wf = buildComfyUiWorkflow({
    prompt: "hello", width: 416, height: 720, durationSeconds: 3, seed: 7,
    workflow: { "1": { class_type: "X", inputs: { text: "__IFUND_PROMPT__", w: "__IFUND_WIDTH__", label: "seed __IFUND_SEED__" } } },
  });
  assert.equal(wf["1"].inputs.text, "hello");
  assert.equal(wf["1"].inputs.w, 416);
  assert.equal(wf["1"].inputs.label, "seed 7");
});

test("custom job payload matches the documented contract", () => {
  const payload = buildCustomJobPayload({
    jobId: rid(2), prompt: "brief", width: 416, height: 720, durationSeconds: 5,
    seed: 1, imageUrl: "https://images.example.org/a.jpg", model: "Wan2.2-TI2V-5B",
    callbackUrl: "https://interplanetaryfund.com/cb", callbackSecret: "s3cret",
  });
  assert.equal(payload.job_id, rid(2));
  assert.equal(payload.fps, 24);
  assert.deepEqual(payload.source_image_urls, ["https://images.example.org/a.jpg"]);
  assert.equal(payload.callback_secret, "s3cret");
});

test("custom and ComfyUI state mapping", () => {
  assert.deepEqual(mapCustomJobState({ state: "rendering", progress: 40 }),
    { status: "pending", progress: 40 });
  assert.equal(mapCustomJobState({ state: "done", result_url: "https://gpu.example.com/o.mp4" }).status, "completed");
  assert.equal(mapCustomJobState({ state: "done", result_url: "https://127.0.0.1/o.mp4" }).status, "failed");
  assert.equal(mapCustomJobState({ state: "failed", error: "OOM" }).error, "OOM");
  assert.equal(mapCustomJobState({ state: "mystery" }).status, "unknown");

  assert.equal(mapComfyHistory({}, "p1").status, "pending");
  const done = mapComfyHistory({ p1: { status: { completed: true },
    outputs: { "9": { videos: [{ filename: "ifund_00001.mp4", subfolder: "", type: "output" }] } } } }, "p1");
  assert.equal(done.status, "completed");
  assert.equal(comfyViewUrl("https://gpu.example.com", done.file),
    "https://gpu.example.com/view?filename=ifund_00001.mp4&subfolder=&type=output");
  const errored = mapComfyHistory({ p1: { status: { status_str: "error" }, outputs: {} } }, "p1");
  assert.equal(errored.status, "failed");
  const noFile = mapComfyHistory({ p1: { status: { completed: true }, outputs: {} } }, "p1");
  assert.equal(noFile.status, "failed");
});

test("callback HMAC sign/verify and per-job secret derivation", async () => {
  const env = baseEnv(fakeBucket());
  const secret = await deriveCallbackSecret(env, OWNER, rid(3));
  assert.equal(secret, await deriveCallbackSecret(env, OWNER, rid(3)));
  assert.notEqual(secret, await deriveCallbackSecret(env, OWNER, rid(4)));
  const body = JSON.stringify({ state: "done", result_url: "https://gpu.example.com/o.mp4" });
  const signature = await signCallback(secret, body);
  assert.equal(await verifyCallback(secret, body, signature), true);
  assert.equal(await verifyCallback(secret, body + " ", signature), false);
  assert.equal(await verifyCallback(secret, body, "0".repeat(64)), false);
  assert.equal(await verifyCallback(secret, body, "not-hex"), false);
  const token = generateConnectorToken();
  assert.match(token, /^ifund_connector_[a-f0-9]{64}$/);
  assert.match(await hashConnectorToken(token), /^[a-f0-9]{64}$/);
});

test("self-hosted readiness needs the shared pipeline plus encryption key", () => {
  const env = baseEnv(fakeBucket());
  assert.equal(selfHostedVideoReady(env), true);
  assert.equal(selfHostedVideoReady({ ...env, OAUTH_ENCRYPTION_KEY: "short" }), false);
  assert.equal(selfHostedVideoReady({ ...env, IFUND_VIDEO_AI_ENABLED: "off" }), false);
  // Platform provider credential is irrelevant to the member's own server.
  assert.equal(selfHostedVideoReady({ ...env, CONCIERGE_PICKUP_SECRET: "" }), true);
});

// --- Routes -----------------------------------------------------------------

test("server save never accepts or returns a key, and delete removes it", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  const saved = await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "comfyui", base_url: "https://gpu.example.com" }),
    env, service.fetcher);
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.equal("api_key_saved" in body.server, false);
  assert.equal(service.state.server.api_key_ciphertext, null);

  const got = await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server"), env, service.fetcher);
  assert.equal((await got.json()).server.base_url, "https://gpu.example.com");

  const ssrf = await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "custom", base_url: "https://169.254.169.254" }), env, service.fetcher);
  assert.equal(ssrf.status, 422);

  const deleted = await routeVideoGeneration(
    memberReq("/api/ai/videos/self-hosted/server", "DELETE"), env, service.fetcher);
  assert.equal((await deleted.json()).server, null);
  assert.equal(service.state.server, null);
});

test("connection test really probes ComfyUI and records the honest result", async () => {
  const external = async (url, options = {}) => {
    assert.equal(options.headers?.Authorization, undefined);
    if (url === "https://gpu.example.com/system_stats") return Response.json({ system: {} });
    if (url === "https://gpu.example.com/models/diffusion_models")
      return Response.json(["wan2.2_ti2v_5B_fp16.safetensors"]);
    throw new Error("unexpected " + url);
  };
  const service = fakeServices(external);
  const env = { ...baseEnv(fakeBucket()), SELF_HOSTED_VIDEO_API_KEY: "must-not-leak" };
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "comfyui", base_url: "https://gpu.example.com" }), env, service.fetcher);
  const tested = await routeVideoGeneration(
    memberReq("/api/ai/videos/self-hosted/server/test", "POST", {}), env, service.fetcher);
  const body = await tested.json();
  assert.equal(body.test.ok, true);
  assert.match(body.test.detail, /model file is present/);
  assert.equal(body.server.last_test_ok, true);

  const down = fakeServices(async () => { throw new Error("connection refused"); });
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "custom", base_url: "https://gpu.example.com" }), env, down.fetcher);
  const failed = await routeVideoGeneration(
    memberReq("/api/ai/videos/self-hosted/server/test", "POST", {}), env, down.fetcher);
  assert.equal((await failed.json()).test.ok, false);
});

test("generating on your own server requires a saved setup first", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  const refused = await routeVideoGeneration(generateReq(1), env, service.fetcher);
  assert.equal(refused.status, 422);
  assert.equal((await refused.json()).code, "self_hosted_not_configured");
  assert.equal(service.state.reserveCalls, 0);
});

test("custom server lifecycle: dispatch, poll with progress, store with provenance", async () => {
  let polls = 0;
  let dispatched = null;
  const external = async (url, options = {}) => {
    if (url === "https://gpu.example.com/jobs" && options.method === "POST") {
      dispatched = JSON.parse(options.body);
      assert.equal(options.headers.Authorization, undefined);
      return Response.json({ accepted: true, server_job_id: "srv-1" });
    }
    if (url === "https://gpu.example.com/jobs/srv-1") {
      polls++;
      return polls === 1
        ? Response.json({ state: "rendering", progress: 40 })
        : Response.json({ state: "done", result_url: "https://gpu.example.com/out.mp4" });
    }
    if (url === "https://gpu.example.com/out.mp4")
      return new Response(mp4Bytes(), { headers: { "content-type": "video/mp4" } });
    throw new Error("unexpected " + url);
  };
  const service = fakeServices(external);
  // A legacy deployment-wide credential must NOT be disclosed to a member URL.
  const env = { ...baseEnv(fakeBucket()), SELF_HOSTED_VIDEO_API_KEY: "member-secret-key" };
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "custom", base_url: "https://gpu.example.com" }),
    env, service.fetcher);

  const submitted = await routeVideoGeneration(generateReq(1), env, service.fetcher);
  assert.equal(submitted.status, 202);
  let job = (await submitted.json()).job;
  assert.equal(job.state, "awaiting_self_hosted");
  assert.equal(job.provider, "self-hosted");
  assert.equal(job.provenance, "Generated on your server");
  assert.equal(job.model, "Wan2.2-TI2V-5B");

  job = (await (await routeVideoGeneration(advanceReq(1), env, service.fetcher)).json()).job;
  assert.equal(job.state, "provider_pending");
  assert.equal(dispatched.job_id, rid(1));
  assert.match(dispatched.prompt, /Community garden tools library/);
  assert.match(dispatched.callback_url, /\/self-hosted\/jobs\/.+\/callback$/);
  assert.ok(dispatched.callback_secret.length >= 32);

  job = (await (await routeVideoGeneration(advanceReq(1), env, service.fetcher)).json()).job;
  assert.equal(job.state, "provider_pending");
  assert.equal(job.progress, 40);

  job = (await (await routeVideoGeneration(advanceReq(1), env, service.fetcher)).json()).job;
  assert.equal(job.state, "completed");
  assert.ok(job.media_id);
  assert.equal(service.media.length, 1);
  assert.equal(service.state.completeCalls, 1);
});

test("comfyui lifecycle: /prompt, /history, /view download, stored", async () => {
  const external = async (url, options = {}) => {
    if (url === "https://gpu.example.com/prompt" && options.method === "POST") {
      const payload = JSON.parse(options.body);
      assert.equal(payload.prompt["1"].inputs.unet_name, "wan2.2_ti2v_5B_fp16.safetensors");
      return Response.json({ prompt_id: "p1" });
    }
    if (url === "https://gpu.example.com/history/p1")
      return Response.json({ p1: { status: { completed: true },
        outputs: { "9": { videos: [{ filename: "ifund_00001.mp4", subfolder: "", type: "output" }] } } } });
    if (url.startsWith("https://gpu.example.com/view?"))
      return new Response(mp4Bytes(), { headers: { "content-type": "video/mp4" } });
    throw new Error("unexpected " + url);
  };
  const service = fakeServices(external);
  const env = baseEnv(fakeBucket());
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "comfyui", base_url: "https://gpu.example.com" }), env, service.fetcher);
  await routeVideoGeneration(generateReq(2), env, service.fetcher);
  let job = (await (await routeVideoGeneration(advanceReq(2), env, service.fetcher)).json()).job;
  assert.equal(job.state, "provider_pending");
  job = (await (await routeVideoGeneration(advanceReq(2), env, service.fetcher)).json()).job;
  assert.equal(job.state, "completed");
  assert.equal(service.media.length, 1);
});

test("offline server: dispatch failure stays queued with an honest error", async () => {
  const service = fakeServices(async () => { throw new Error("connection refused"); });
  const env = baseEnv(fakeBucket());
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "custom", base_url: "https://gpu.example.com" }), env, service.fetcher);
  await routeVideoGeneration(generateReq(3), env, service.fetcher);
  const job = (await (await routeVideoGeneration(advanceReq(3), env, service.fetcher)).json()).job;
  assert.equal(job.state, "awaiting_self_hosted");
  assert.match(job.error, /could not send this video to your server/i);
  assert.equal(service.media.length, 0);
});

test("connector lifecycle: token shown once, pickup, return bytes, idempotent", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  const saved = await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "connector" }), env, service.fetcher);
  const savedBody = await saved.json();
  const token = savedBody.connector_token;
  assert.match(token, /^ifund_connector_/);
  assert.equal(JSON.stringify(service.state.server).includes(token), false);
  const got = await (await routeVideoGeneration(
    memberReq("/api/ai/videos/self-hosted/server"), env, service.fetcher)).json();
  assert.equal(got.server.connector_token_saved, true);
  assert.equal(JSON.stringify(got).includes(token), false);

  await routeVideoGeneration(generateReq(4), env, service.fetcher);
  const noToken = await routeVideoGeneration(
    new Request(API + "/api/ai/videos/self-hosted/pending"), env, service.fetcher);
  assert.equal(noToken.status, 401);
  const pending = await routeVideoGeneration(new Request(API + "/api/ai/videos/self-hosted/pending",
    { headers: { "x-ifund-connector-token": token } }), env, service.fetcher);
  const pendingBody = await pending.json();
  assert.equal(pendingBody.jobs.length, 1);
  assert.match(pendingBody.jobs[0].brief, /Community garden/);
  assert.equal(pendingBody.jobs[0].width > 0, true);

  const complete = () => routeVideoGeneration(new Request(
    API + `/api/ai/videos/self-hosted/jobs/${rid(4)}/complete`, {
      method: "POST",
      headers: { "x-ifund-connector-token": token, "content-type": "video/mp4" },
      body: mp4Bytes(),
    }), env, service.fetcher);
  const responses = await Promise.all([complete(), complete()]);
  const states = await Promise.all(responses.map(async res => (await res.json()).job.state));
  assert.ok(states.includes("completed"));
  assert.ok(states.every(state => ["saving", "completed"].includes(state)));
  assert.equal(service.media.length, 1);
  assert.equal(service.state.ownerCompleteCalls, 1);
  const again = await complete();
  assert.equal((await again.json()).job.state, "completed");
  assert.equal(service.media.length, 1);
});

test("connector fail records the reason; wrong token is refused", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  const saved = await (await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "connector" }), env, service.fetcher)).json();
  await routeVideoGeneration(generateReq(5), env, service.fetcher);
  const wrong = await routeVideoGeneration(new Request(
    API + `/api/ai/videos/self-hosted/jobs/${rid(5)}/fail`, {
      method: "POST", headers: { "x-ifund-connector-token": "ifund_connector_" + "0".repeat(64),
        "content-type": "application/json" },
      body: JSON.stringify({ reason: "nope" }),
    }), env, service.fetcher);
  assert.equal(wrong.status, 401);
  const failed = await routeVideoGeneration(new Request(
    API + `/api/ai/videos/self-hosted/jobs/${rid(5)}/fail`, {
      method: "POST", headers: { "x-ifund-connector-token": saved.connector_token,
        "content-type": "application/json" },
      body: JSON.stringify({ reason: "GPU out of memory" }),
    }), env, service.fetcher);
  const job = (await failed.json()).job;
  assert.equal(job.state, "failed");
  assert.equal(job.error, "GPU out of memory");
});

test("signed custom callback completes and stores; bad signature is refused", async () => {
  let callbackSecret = null;
  const external = async (url, options = {}) => {
    if (url === "https://gpu.example.com/jobs" && options.method === "POST") {
      callbackSecret = JSON.parse(options.body).callback_secret;
      return Response.json({ accepted: true, server_job_id: "srv-9" });
    }
    if (url === "https://gpu.example.com/out.mp4")
      return new Response(mp4Bytes(), { headers: { "content-type": "video/mp4" } });
    throw new Error("unexpected " + url);
  };
  const service = fakeServices(external);
  // A legacy deployment-wide credential must NOT be disclosed to a member URL.
  const env = { ...baseEnv(fakeBucket()), SELF_HOSTED_VIDEO_API_KEY: "member-secret-key" };
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "custom", base_url: "https://gpu.example.com" }), env, service.fetcher);
  await routeVideoGeneration(generateReq(6), env, service.fetcher);
  await routeVideoGeneration(advanceReq(6), env, service.fetcher);
  assert.ok(callbackSecret);

  const body = JSON.stringify({ state: "done", result_url: "https://gpu.example.com/out.mp4" });
  const bad = await routeVideoGeneration(new Request(
    API + `/api/ai/videos/self-hosted/jobs/${rid(6)}/callback`, {
      method: "POST", headers: { "content-type": "application/json", "x-ifund-signature": "0".repeat(64) },
      body,
    }), env, service.fetcher);
  assert.equal(bad.status, 401);

  const good = await routeVideoGeneration(new Request(
    API + `/api/ai/videos/self-hosted/jobs/${rid(6)}/callback`, {
      method: "POST",
      headers: { "content-type": "application/json",
        "x-ifund-signature": await signCallback(callbackSecret, body) },
      body,
    }), env, service.fetcher);
  assert.equal((await good.json()).job.state, "completed");
  assert.equal(service.media.length, 1);
  assert.equal(service.state.ownerCompleteCalls, 1);
});

test("at most two self-hosted jobs in flight per member", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  await routeVideoGeneration(memberReq("/api/ai/videos/self-hosted/server", "PUT",
    { type: "connector" }), env, service.fetcher);
  assert.equal((await routeVideoGeneration(generateReq(1), env, service.fetcher)).status, 202);
  assert.equal((await routeVideoGeneration(generateReq(2), env, service.fetcher)).status, 202);
  const third = await routeVideoGeneration(generateReq(3), env, service.fetcher);
  assert.equal(third.status, 429);
  assert.equal((await third.json()).code, "self_hosted_busy");
});

test("status advertises self-hosted availability alongside the platform provider", async () => {
  const service = fakeServices();
  const env = baseEnv(fakeBucket());
  const status = await (await routeVideoGeneration(
    new Request(API + "/api/ai/videos/status"), env, service.fetcher)).json();
  assert.equal(status.self_hosted_available, true);
  assert.equal(status.self_hosted_model, "Wan2.2-TI2V-5B");
  const noKey = await (await routeVideoGeneration(new Request(API + "/api/ai/videos/status"),
    { ...env, OAUTH_ENCRYPTION_KEY: "" }, service.fetcher)).json();
  assert.equal(noKey.self_hosted_available, false);
});
