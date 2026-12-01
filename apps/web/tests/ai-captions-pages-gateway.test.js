import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequest } from "../functions/api/ai/captions/[[path]].js";

const BASE = "https://preview.example/api/ai/captions/";
const enabled = {
  IFUND_IMAGE_AI_ENABLED: "enabled",
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  AI: { run: async () => { throw new Error("Authless request must never reach AI"); } },
};
const input = {
  title: "Rebuild the Westside Playground",
  description: "Our neighborhood is rebuilding the playground at Westside Park for local kids.",
  kind: "image",
};
function request(action, method = "GET", body = null) {
  return new Request(BASE + action, {
    method,
    headers: { ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
    ...(method === "POST" ? { body: JSON.stringify(body ?? input) } : {}),
  });
}
function assertSecureHeaders(response) {
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
}

test("Pages captions gateway falls back locally and reports honestly when unconfigured", async () => {
  const status = await onRequest({ request: request("status"), env: {} });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).captionAi, "not_configured");
  assertSecureHeaders(status);
  const refused = await onRequest({ request: request("generate", "POST"), env: {} });
  assert.equal(refused.status, 503);
  assert.match((await refused.json()).error, /not currently available/i);
  assertSecureHeaders(refused);
});

test("Pages captions gateway enforces exact routes and HTTP method boundaries", async () => {
  assert.equal((await onRequest({ request: request("other"), env: enabled })).status, 404);
  assert.equal((await onRequest({ request: request("generate", "GET"), env: enabled })).status, 405);
  assert.equal((await onRequest({ request: request("status", "POST"), env: enabled })).status, 405);
});

test("Pages captions gateway reuses the Worker caption implementation and no secrets", () => {
  const gateway = readFileSync(new URL("../functions/api/ai/captions/[[path]].js", import.meta.url), "utf8");
  assert.match(gateway, /routeCaptionGeneration\(context\.request, context\.env\)/);
  assert.match(gateway, /IFUND_IMAGE_STUDIO\?\.fetch/);
  assert.doesNotMatch(gateway, /SUPABASE_SECRET_KEY|OAUTH_ENCRYPTION_KEY|service_role|api\.cloudflare\.com/);
});

test("Pages captions gateway reaches the bound Workers AI service and preserves its answer", async () => {
  for (const action of ["status", "generate"]) {
    let called = 0;
    const env = { IFUND_IMAGE_STUDIO: { async fetch(req) {
      called++;
      assert.equal(new URL(req.url).pathname, "/api/ai/captions/" + action);
      assert.equal(req.headers.get("authorization"), null);
      return Response.json(
        action === "status"
          ? { captionAi: "enabled", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" }
          : { error: "Sign in to use AI caption suggestions." },
        { status: action === "status" ? 200 : 401 },
      );
    } } };
    const result = await onRequest({
      request: request(action, action === "status" ? "GET" : "POST"), env,
    });
    assert.equal(called, 1);
    assert.equal(result.status, action === "status" ? 200 : 401);
    assertSecureHeaders(result);
    if (action === "status") assert.equal((await result.json()).captionAi, "enabled");
  }
});
