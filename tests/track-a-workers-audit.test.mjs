// 2026-12-17 Track A Worker audit: every active isolated Worker answers
// uniform /health + /api/health with the release marker, x-request-id,
// Allow on 405, additive error codes and Retry-After on 429, and fails
// closed signed-out. Config records in-repo must carry full observability
// and the production story config must never be the disabled preview.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import agentQuestion from "../workers/ifund-agent-question/index.mjs";
import story from "../workers/ifund-story-agent/index.mjs";
import communications from "../workers/ifund-communications-agent-preview/index.mjs";
import growth from "../workers/ifund-growth-agent-preview/index.mjs";
import strategy from "../workers/ifund-strategy-agent-preview/index.mjs";
import managed from "../workers/ifund-managed-connections-agent-preview/index.mjs";
import whatIf from "../workers/ifund-what-if-ai-preview/index.mjs";
import emailAddon from "../workers/ifund-email-addon-billing/index.mjs";
import { IFUND_WORKER_RELEASE, dailyRetryAfterSeconds } from "../worker/agents/workerMeta.js";
import { createWorkerWrapper } from "../worker/isolatedWorker.js";

const ORIGIN = "https://ssibsfmtodgximseeqsv.supabase.co";
const base = {
  SUPABASE_URL: ORIGIN,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
  AI: { run: async () => ({ response: "{}" }) },
};
const envs = {
  "ifund-agent-question": { ...base, IFUND_TEAM_QUESTIONS_ENABLED: "enabled", IFUND_TEAM_CONTEXT_ENABLED: "enabled" },
  "ifund-story-agent": { ...base, IFUND_STORY_ENABLED: "enabled", IFUND_STORY_AI_ENABLED: "enabled", IFUND_TEAM_CONTEXT_ENABLED: "enabled", IFUND_CAMPAIGN_DOCUMENTS_ENABLED: "enabled", IFUND_WORKFORCE_ENVIRONMENT: "production" },
  "ifund-communications-agent": { ...base, IFUND_COMMUNICATIONS_ENABLED: "enabled" },
  "ifund-growth-agent": { ...base, IFUND_GROWTH_ENABLED: "enabled" },
  "ifund-strategy-agent": { ...base, IFUND_STRATEGY_ENABLED: "enabled" },
  "ifund-managed-connections-agent": { ...base, IFUND_CONNECTIONS_ENABLED: "enabled" },
  "ifund-what-if-ai-preview": { ...base, IFUND_WHAT_IF_ENABLED: "enabled", IFUND_WHAT_IF_AI_ENABLED: "enabled" },
  "ifund-email-addon-billing": {
    IFUND_SUPABASE_URL: ORIGIN, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_mock_public",
    IFUND_EMAIL_ADDON_CHECKOUT_ENABLED: "disabled", IFUND_PAYPAL_MODE: "live",
  },
};
const workers = {
  "ifund-agent-question": agentQuestion,
  "ifund-story-agent": story,
  "ifund-communications-agent": communications,
  "ifund-growth-agent": growth,
  "ifund-strategy-agent": strategy,
  "ifund-managed-connections-agent": managed,
  "ifund-what-if-ai-preview": whatIf,
  "ifund-email-addon-billing": emailAddon,
};
const req = (path, init = {}) => new Request("https://w.test" + path, init);

for (const [service, worker] of Object.entries(workers)) {
  test(`${service} uniform health, headers, 405 Allow`, async () => {
    for (const path of ["/health", "/api/health"]) {
      const res = await worker.fetch(req(path), envs[service]);
      assert.equal(res.status, 200, `${service} ${path}`);
      assert.equal(res.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
      assert.ok(res.headers.get("x-request-id"), "x-request-id present");
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.service, service);
      assert.equal(body.release, IFUND_WORKER_RELEASE);
    }
    const head = await worker.fetch(req("/health", { method: "HEAD" }), envs[service]);
    assert.equal(head.status, 200);
    const post = await worker.fetch(req("/health", { method: "POST" }), envs[service]);
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET, HEAD");
    assert.equal((await post.json()).code, "method_not_allowed");
  });
}

test("caller x-request-id is echoed only when it is a safe token", async () => {
  const good = await whatIf.fetch(
    req("/health", { headers: { "x-request-id": "track-a-test-123" } }),
    envs["ifund-what-if-ai-preview"]);
  assert.equal(good.headers.get("x-request-id"), "track-a-test-123");
  const bad = await whatIf.fetch(
    req("/health", { headers: { "x-request-id": "leak me please" } }),
    envs["ifund-what-if-ai-preview"]);
  assert.notEqual(bad.headers.get("x-request-id"), "leak me please");
});

test("what-if explore is routed (zone route target) and 405s with Allow", async () => {
  const get = await whatIf.fetch(req("/api/missions/explore"), envs["ifund-what-if-ai-preview"]);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  assert.equal((await get.json()).code, "method_not_allowed");
  const post = await whatIf.fetch(req("/api/missions/explore", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: "fund a shelter" }),
  }), envs["ifund-what-if-ai-preview"]);
  assert.equal(post.status, 200);
  assert.equal((await post.json()).provider_actions_executed, 0);
  const missing = await whatIf.fetch(req("/nope"), envs["ifund-what-if-ai-preview"]);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");
});

test("email-addon fails closed signed-out, 405s, caps bodies before auth work", async () => {
  const env = envs["ifund-email-addon-billing"];
  const status = await emailAddon.fetch(req("/api/payments/email-addon/status"), env);
  assert.equal(status.status, 401);
  assert.equal((await status.json()).code, "verified_member_required");
  const wrong = await emailAddon.fetch(req("/api/payments/email-addon/status", { method: "POST" }), env);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "GET");
  const health = await (await emailAddon.fetch(req("/health"), env)).json();
  assert.equal(health.checkout_enabled, false);
  assert.equal(health.monthly_amount_cents, 100);
  // Oversized webhook body is 413 from the streamed cap, no provider call.
  const big = await emailAddon.fetch(req("/api/payments/email-addon/webhook", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ pad: "x".repeat(30000) }),
  }), { ...env, IFUND_EMAIL_ADDON_WEBHOOK_ID: "WH12345678", IFUND_EMAIL_ADDON_PLAN_ID: "P-" + "A".repeat(24) });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).code, "invalid_paypal_webhook_size");
});

test("429 responses gain Retry-After and a code through the wrapper", async () => {
  const worker = createWorkerWrapper({
    service: "test",
    handler: async () => Response.json({ error: "Daily limit." }, { status: 429 }),
  });
  const res = await worker.fetch(req("/api/x"), {});
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("retry-after")) >= 60);
  assert.equal((await res.json()).code, "rate_limited");
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(dailyRetryAfterSeconds(now), 12 * 3600);
});

test("production story config is enabled; preview config stays disabled", () => {
  const prod = readFileSync(new URL("../workers/ifund-story-agent/wrangler.jsonc", import.meta.url), "utf8");
  assert.match(prod, /"name": "ifund-story-agent"/);
  assert.match(prod, /"IFUND_STORY_ENABLED": "enabled"/);
  assert.doesNotMatch(prod, /"disabled"/);
  const preview = readFileSync(new URL("../worker/agents/wrangler.story.jsonc", import.meta.url), "utf8");
  assert.match(preview, /ifund-story-agent-preview/);
  assert.match(preview, /"IFUND_STORY_ENABLED": "disabled"/);
});

test("no-source worker configs omit main so deploys fail closed", () => {
  // ifund-notifications and ifund-stitch-scheduler left this list
  // 2026-12-19: live source recovered byte-identical into the repo.
  for (const name of ["ifund-workflows",
    "ifund-funding-source-monitor", "ifund-agent-ops-autonomy", "ifund-email-ingress"]) {
    const cfg = readFileSync(new URL(`../workers/${name}/wrangler.jsonc`, import.meta.url), "utf8");
    assert.doesNotMatch(cfg, /"main":/, name);
    assert.match(cfg, /CONFIG RECORD ONLY/, name);
  }
});
