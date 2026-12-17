// 2026-12-16 audit repairs for the isolated ifund-image-studio and
// ifund-studio-ai Workers (Pages service bindings, workers.dev disabled):
// uniform /health + release marker, security headers, x-request-id,
// Allow on 405, additive error codes, Retry-After on 429, and bounded
// upstream inference. Auth/quota/body-cap behavior must stay unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import imageStudioWorker from "../workers/ifund-image-studio/index.mjs";
import studioAiWorker from "../workers/ifund-studio-ai/index.mjs";
import { IFUND_WORKER_RELEASE, bounded } from "../worker/agents/workerMeta.js";
import { routeImageStudio } from "../worker/imageStudio.js";

const API = "https://interplanetaryfund.com";
const CANONICAL = "https://ssibsfmtodgximseeqsv.supabase.co";
const imageEnv = {
  SUPABASE_URL: CANONICAL,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  IFUND_IMAGE_AI_ENABLED: "enabled",
  AI: { run: async () => ({ response: "Fresh paint, bright futures" }) },
};
const studioEnv = {
  SUPABASE_URL: CANONICAL,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  IFUND_STUDIO_ENABLED: "enabled",
  IFUND_STUDIO_AI_ENABLED: "enabled",
  AI: { run: async () => ({ response: "{}" }) },
};

test("both workers answer GET /health with service, release and readiness booleans", async () => {
  const image = await imageStudioWorker.fetch(new Request(API + "/health"), imageEnv);
  assert.equal(image.status, 200);
  const imageBody = await image.json();
  assert.equal(imageBody.ok, true);
  assert.equal(imageBody.service, "ifund-image-studio");
  assert.equal(imageBody.release, IFUND_WORKER_RELEASE);
  assert.equal(imageBody.image_ai_enabled, true);
  assert.equal(imageBody.caption_ai_enabled, true);
  assert.equal(image.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
  assert.equal(image.headers.get("x-content-type-options"), "nosniff");
  assert.equal(image.headers.get("referrer-policy"), "no-referrer");

  const studio = await studioAiWorker.fetch(new Request(API + "/health"), studioEnv);
  assert.equal(studio.status, 200);
  const studioBody = await studio.json();
  assert.equal(studioBody.service, "ifund-studio-ai");
  assert.equal(studioBody.studio_enabled, true);
  assert.equal(studioBody.ai_enabled, true);

  const unconfigured = await studioAiWorker.fetch(new Request(API + "/health"), {});
  assert.equal((await unconfigured.json()).studio_enabled, false);

  const head = await imageStudioWorker.fetch(
    new Request(API + "/health", { method: "HEAD" }), imageEnv);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("405 carries Allow + code, 404 carries code, both carry security headers", async () => {
  const wrong = await imageStudioWorker.fetch(
    new Request(API + "/api/ai/images/generate"), imageEnv);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST");
  assert.equal((await wrong.json()).code, "method_not_allowed");
  assert.equal(wrong.headers.get("cache-control"), "no-store");

  const wrongStudio = await studioAiWorker.fetch(
    new Request(API + "/api/studio/status", { method: "POST" }), studioEnv);
  assert.equal(wrongStudio.status, 405);
  assert.equal(wrongStudio.headers.get("allow"), "GET");

  const missing = await studioAiWorker.fetch(new Request(API + "/nope"), studioEnv);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");
});

test("x-request-id is echoed when safe and replaced when not", async () => {
  const echoed = await imageStudioWorker.fetch(new Request(API + "/health", {
    headers: { "x-request-id": "audit-check-123" },
  }), imageEnv);
  assert.equal(echoed.headers.get("x-request-id"), "audit-check-123");

  const replaced = await imageStudioWorker.fetch(new Request(API + "/health", {
    headers: { "x-request-id": "bad id with spaces and secrets!" },
  }), imageEnv);
  assert.match(replaced.headers.get("x-request-id"),
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test("error bodies gain an additive code without losing the message", async () => {
  const refused = await studioAiWorker.fetch(new Request(API + "/api/studio/status"), studioEnv);
  assert.equal(refused.status, 401);
  const body = await refused.json();
  assert.equal(body.error, "Sign in with an administrator account.");
  assert.equal(body.code, "unauthorized");
});

test("bounded() rejects a hung upstream with a coded 503 and passes fast results", async () => {
  await assert.rejects(bounded(new Promise(() => {}), 20),
    (error) => error.status === 503 && error.code === "upstream_timeout");
  assert.equal(await bounded(Promise.resolve("ok"), 1000), "ok");
});

test("image quota 429 carries Retry-After and a code", async () => {
  const account = { uid: "11111111-1111-4111-8111-111111111111", jwt: "mock.jwt.token" };
  const fetcher = async (url) => {
    const path = String(url);
    if (path.includes("ifund_current_user_is_verified_admin"))
      return Response.json(false);
    if (path.includes("ifund_ai_permission_preferences"))
      return Response.json([{ owner_id: account.uid, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (path.includes("ifund_ai_content_reserve"))
      return Response.json({ allowed: true, state: "reserved", remaining: 14 });
    if (path.includes("ifund_ai_image_consume_free_quota"))
      return Response.json(false);
    throw new Error("unexpected fetch " + path);
  };
  const request = new Request(API + "/api/ai/images/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: "Help a family recover",
      description: "A family rebuilding after a house fire needs community support",
      style: "futuristic",
    }),
  });
  const res = await routeImageStudio(request, imageEnv, fetcher, account);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "60");
  assert.equal((await res.json()).code, "image_quota_limited");
});

test("oversized image-improve body is still capped before auth or inference", async () => {
  let aiCalls = 0;
  const env = { ...imageEnv, AI: { run: async () => { aiCalls++; return {}; } } };
  const res = await imageStudioWorker.fetch(new Request(API + "/api/ai/images/improve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reference_jpeg: "x".repeat(1_400_000) }),
  }), env);
  assert.equal(res.status, 413);
  assert.equal((await res.json()).code, "payload_too_large");
  assert.equal(aiCalls, 0);
});

test("monthly_limit is a 429 with Retry-After, not a 503 (matches audio/video/preview)", async () => {
  const account = { uid: "11111111-1111-4111-8111-111111111111", jwt: "mock.jwt.token" };
  const fetcher = async (url) => {
    const path = String(url);
    if (path.includes("ifund_ai_permission_preferences"))
      return Response.json([{ owner_id: account.uid, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (path.includes("ifund_ai_content_reserve"))
      return Response.json({ allowed: false, state: "monthly_limit", remaining: 0 });
    throw new Error("unexpected fetch " + path);
  };
  const res = await routeImageStudio(new Request(API + "/api/ai/images/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      title: "Help a family recover",
      description: "A family rebuilding after a house fire needs community support",
      style: "futuristic",
    }),
  }), imageEnv, fetcher, account);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "3600");
  const body = await res.json();
  assert.equal(body.code, "monthly_limit");
  assert.match(body.error, /this month's AI creation limit/);
});

test("decorate drops a stale content-length when it adds an error code", async () => {
  const { createIsolatedWorker } = await import("../worker/isolatedWorker.js");
  const worker = createIsolatedWorker({
    service: "test-worker",
    routes: {
      "/api/test": {
        methods: ["GET"],
        handler: async () => new Response(JSON.stringify({ error: "Nope." }), {
          status: 403,
          headers: { "content-type": "application/json", "content-length": "17" },
        }),
      },
    },
  });
  const res = await worker.fetch(new Request(API + "/api/test"), {});
  assert.equal(res.status, 403);
  assert.notEqual(res.headers.get("content-length"), "17");
  const body = await res.json();
  assert.equal(body.code, "forbidden");
  assert.equal(body.error, "Nope.");
});
