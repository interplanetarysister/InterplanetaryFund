// Routing contract: every AI entrypoint that has an isolated Workers AI
// service must prefer the bound service and fall back to the local handler
// (fail-closed) only when unbound. A regression to direct-local-only
// routing — the class that left captions, strategy, growth and connections
// reporting 503 on Pages, which has no AI binding — must fail here.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { captionAIReady } from "../worker/captionGeneration.js";
import { imageAIReady } from "../worker/imageStudio.js";
import { videoAIReady } from "../worker/videoGeneration.js";

const API = "https://interplanetaryfund.com";
const CANONICAL = "https://ssibsfmtodgximseeqsv.supabase.co";

function serviceStub() {
  let calls = 0;
  return {
    calls: () => calls,
    fetch: async (request) => {
      calls++;
      return Response.json(
        { proxied: true, path: new URL(request.url).pathname },
        { status: 200 },
      );
    },
  };
}

function requestFor(path, method) {
  return new Request(API + path, {
    method,
    ...(method === "POST"
      ? { headers: { "Content-Type": "application/json" }, body: "{}" }
      : {}),
  });
}

// [route, method, binding]
const BOUND_CASES = [
  ["/api/agents/team/status", "GET", "IFUND_AGENT_SERVICE"],
  ["/api/agents/team/question", "POST", "IFUND_AGENT_SERVICE"],
  ["/api/agents/communications/workspace", "GET", "IFUND_COMMUNICATIONS_AGENT"],
  ["/api/agents/strategy/workspace", "GET", "IFUND_STRATEGY_AGENT"],
  ["/api/agents/growth/workspace", "GET", "IFUND_GROWTH_AGENT"],
  ["/api/agents/connections/workspace", "GET", "IFUND_CONNECTIONS_AGENT"],
  ["/api/ai/images/generate", "POST", "IFUND_IMAGE_STUDIO"],
  ["/api/ai/captions/status", "GET", "IFUND_IMAGE_STUDIO"],
  ["/api/ai/captions/generate", "POST", "IFUND_IMAGE_STUDIO"],
  ["/api/studio/status", "GET", "IFUND_STUDIO_AI_SERVICE"],
  ["/api/studio/generate", "POST", "IFUND_STUDIO_AI_SERVICE"],
];

test("bound AI services are preferred over the local handler", async () => {
  for (const [path, method, binding] of BOUND_CASES) {
    const stub = serviceStub();
    const response = await worker.fetch(requestFor(path, method), {
      [binding]: stub,
    });
    assert.equal(response.status, 200, path);
    const result = await response.json();
    assert.equal(result.proxied, true, path);
    assert.equal(result.path, path, path);
    assert.equal(stub.calls(), 1, path);
  }
});

// [route, method, expected status, expected error pattern]
const UNBOUND_CASES = [
  ["/api/agents/communications/workspace", "GET", 503, /not available/i],
  ["/api/agents/strategy/workspace", "GET", 503, /not available yet/i],
  ["/api/agents/growth/workspace", "GET", 503, /not available yet/i],
  ["/api/agents/connections/workspace", "GET", 503, /not available yet/i],
  ["/api/ai/images/generate", "POST", 503, /not currently available/i],
  ["/api/ai/captions/generate", "POST", 503, /not currently available/i],
  ["/api/agents/team/question", "POST", 503, /not enabled/i],
  ["/api/studio/status", "GET", 503, /not enabled/i],
  ["/api/studio/generate", "POST", 503, /not enabled/i],
];

test("unbound AI routes fail closed with an honest 503, never a fabricated success", async () => {
  for (const [path, method, status, pattern] of UNBOUND_CASES) {
    const response = await worker.fetch(requestFor(path, method), {});
    assert.equal(response.status, status, path);
    const result = await response.json();
    assert.match(result.error, pattern, path);
  }
});

test("unbound team status honestly reports not configured", async () => {
  const response = await worker.fetch(
    new Request(API + "/api/agents/team/status"),
    {},
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).configured, false);
});

test("unbound captions status honestly reports not configured", async () => {
  const response = await worker.fetch(
    new Request(API + "/api/ai/captions/status"),
    {},
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).captionAi, "not_configured");
});

test("readiness checks pass only with a configured env", () => {
  const configured = {
    SUPABASE_URL: CANONICAL,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
    AI: { run: async () => ({ response: "ok" }) },
  };
  assert.equal(captionAIReady(configured), true);
  assert.equal(captionAIReady({}), false);
  assert.equal(captionAIReady({ ...configured, AI: undefined }), false);
  assert.equal(
    imageAIReady({ ...configured, IFUND_IMAGE_AI_ENABLED: "enabled" }),
    true,
  );
  assert.equal(imageAIReady(configured), false);
  assert.equal(imageAIReady({}), false);
});

test("video stays not configured without a provider credential", async () => {
  assert.equal(videoAIReady({}), false);
  assert.equal(
    videoAIReady({ AI: { run: async () => ({}) } }),
    false,
  );
  const response = await worker.fetch(
    new Request(API + "/api/ai/videos/status"),
    {},
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).videoGeneration, "not_configured");
});
