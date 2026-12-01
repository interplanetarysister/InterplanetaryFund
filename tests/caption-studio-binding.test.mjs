// Regression: AI caption wording must reach the isolated Workers AI
// service (ifund-image-studio), which holds the AI binding the Pages
// deployment lacks. Pages Functions and the standalone api-migration
// Worker both prefer the bound service and fall back to the local
// handler (fail-closed when unconfigured) when it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import ifundApi from "../worker/index.js";
import imageStudioWorker from "../workers/ifund-image-studio/index.mjs";
import { captionAIReady } from "../worker/captionGeneration.js";

const API = "https://interplanetaryfund.com";
const CANONICAL = "https://ssibsfmtodgximseeqsv.supabase.co";
const configuredEnv = {
  SUPABASE_URL: CANONICAL,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  AI: { run: async () => ({ response: "Fresh paint, bright futures" }) },
};

test("standalone api worker prefers the bound image-studio service for captions", async () => {
  for (const [path, method] of [["/api/ai/captions/status", "GET"], ["/api/ai/captions/generate", "POST"]]) {
    let called = 0;
    const env = { IFUND_IMAGE_STUDIO: { fetch: async (req) => {
      called++;
      assert.equal(new URL(req.url).pathname, path);
      assert.equal(req.headers.get("authorization"), null);
      return Response.json({ captionAi: "enabled" }, { status: 200 });
    } } };
    const res = await ifundApi.fetch(new Request(API + path, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/json" } : {},
      ...(method === "POST" ? { body: JSON.stringify({ title: "Rebuild the Westside Playground" }) } : {}),
    }), env);
    assert.equal(called, 1);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).captionAi, "enabled");
  }
});

test("standalone api worker falls back locally when the image-studio binding is absent", async () => {
  const status = await ifundApi.fetch(new Request(API + "/api/ai/captions/status"), {});
  assert.equal(status.status, 200);
  assert.equal((await status.json()).captionAi, "not_configured");
  const refused = await ifundApi.fetch(new Request(API + "/api/ai/captions/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Rebuild the Westside Playground" }),
  }), {});
  assert.equal(refused.status, 503);
});

test("isolated image-studio worker answers caption status and generate from its own AI binding", async () => {
  const enabled = await imageStudioWorker.fetch(new Request(API + "/api/ai/captions/status"), configuredEnv);
  assert.equal(enabled.status, 200);
  assert.equal((await enabled.json()).captionAi, "enabled");
  const unconfigured = await imageStudioWorker.fetch(new Request(API + "/api/ai/captions/status"), {});
  assert.equal(unconfigured.status, 200);
  assert.equal((await unconfigured.json()).captionAi, "not_configured");
  const refused = await imageStudioWorker.fetch(new Request(API + "/api/ai/captions/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Rebuild the Westside Playground" }),
  }), {});
  assert.equal(refused.status, 503);
  const unknown = await imageStudioWorker.fetch(new Request(API + "/api/ai/captions/other"), configuredEnv);
  assert.equal(unknown.status, 404);
});

test("captionAIReady needs the AI binding plus canonical Supabase config", () => {
  assert.equal(captionAIReady(configuredEnv), true);
  assert.equal(captionAIReady({ ...configuredEnv, AI: undefined }), false);
  assert.equal(captionAIReady({ ...configuredEnv, SUPABASE_URL: "https://example.supabase.co" }), false);
  assert.equal(captionAIReady({ ...configuredEnv, SUPABASE_PUBLISHABLE_KEY: "short" }), false);
  assert.equal(captionAIReady({}), false);
});
