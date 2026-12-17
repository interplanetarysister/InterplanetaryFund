import test from "node:test";
import assert from "node:assert/strict";
import { storyRoute } from "../worker/agents/story.js";
import { routeTeamQuestion } from "../worker/agents/teamQuestion.js";
import {
  IFUND_WORKER_RELEASE, errorCode, errorStatus, retryAfterSeconds,
} from "../worker/agents/workerMeta.js";

// 2026-12-16 Worker update: both isolated agent Workers report an honest
// health/status shape with a release marker, fail closed signed-out, and
// shape errors with machine-readable codes — never member data.

const storyEnv = {
  IFUND_STORY_ENABLED: "enabled",
  IFUND_STORY_AI_ENABLED: "enabled",
  IFUND_TEAM_CONTEXT_ENABLED: "enabled",
  IFUND_CAMPAIGN_DOCUMENTS_ENABLED: "enabled",
  IFUND_WORKFORCE_ENVIRONMENT: "production",
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "public-test",
  AI: { run: async () => ({ response: "{}" }) },
};
const questionEnv = {
  IFUND_TEAM_QUESTIONS_ENABLED: "enabled",
  IFUND_TEAM_CONTEXT_ENABLED: "enabled",
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "public-test",
  AI: { run: async () => ({ response: "A helpful answer." }) },
};

test("story /health reports release, flags and membership honestly", async () => {
  const res = await storyRoute(new Request("https://w.test/health"), storyEnv);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
  assert.equal(res.headers.get("cache-control"), "public, max-age=30");
  const body = await res.json();
  assert.equal(body.service, "ifund-story-agent");
  assert.equal(body.release, IFUND_WORKER_RELEASE);
  assert.equal(body.enabled, true);
  assert.equal(body.ai_enabled, true);
  assert.equal(body.team_context, true);
  // storyEnv carries no executor secret: health must say so (boolean
  // only) so a binding-dropping deploy is caught before signed-in 503s.
  assert.equal(body.executor_configured, false);
  assert.equal(body.requires_membership, true);
  assert.equal(body.publishing, false);

  const configured = await storyRoute(new Request("https://w.test/health"), {
    ...storyEnv, IFUND_WORKFORCE_EXECUTOR_KEY: "a".repeat(64),
  });
  const configuredBody = await configured.json();
  assert.equal(configuredBody.executor_configured, true);
  assert.ok(!JSON.stringify(configuredBody).includes("a".repeat(64)));
});

test("story /health rejects writes with Allow, drafts fail closed signed-out", async () => {
  const post = await storyRoute(
    new Request("https://w.test/health", { method: "POST" }), storyEnv);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal((await post.json()).code, "method_not_allowed");

  const drafts = await storyRoute(new Request(
    "https://w.test/api/agents/story/drafts",
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  ), storyEnv);
  assert.equal(drafts.status, 401);
  assert.equal(drafts.headers.get("cache-control"), "no-store");
  assert.equal(drafts.headers.get("x-ifund-worker-release"), IFUND_WORKER_RELEASE);
});

test("question /health and status agree and name the release", async () => {
  for (const path of ["/health", "/api/agents/team/status"]) {
    const res = await routeTeamQuestion(
      new Request("https://w.test" + path), questionEnv);
    assert.equal(res.status, 200, path);
    const body = await res.json();
    assert.equal(body.service, "ifund-agent-question");
    assert.equal(body.release, IFUND_WORKER_RELEASE);
    assert.equal(body.configured, true);
    assert.equal(body.chat, "live");
    assert.equal(body.team_context, true);
    assert.equal(body.requires_membership, false);
    assert.equal(body.question_requires_membership, true);
    assert.equal(body.external_publishing, false);
  }
  const health = await routeTeamQuestion(
    new Request("https://w.test/health"), questionEnv);
  assert.equal(health.headers.get("cache-control"), "public, max-age=30");
  const status = await routeTeamQuestion(
    new Request("https://w.test/api/agents/team/status"), questionEnv);
  assert.equal(status.headers.get("cache-control"), "no-store");
});

test("question worker fails closed signed-out and shapes 404/405", async () => {
  const ask = await routeTeamQuestion(new Request(
    "https://w.test/api/agents/team/question",
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
  ), questionEnv);
  assert.equal(ask.status, 401);

  const missing = await routeTeamQuestion(
    new Request("https://w.test/nope"), questionEnv);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");

  const wrongMethod = await routeTeamQuestion(
    new Request("https://w.test/api/agents/team/question"), questionEnv);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("allow"), "POST");
});

test("unconfigured question worker reports unavailable, never fake-live", async () => {
  const res = await routeTeamQuestion(
    new Request("https://w.test/health"), {});
  const body = await res.json();
  assert.equal(body.configured, false);
  assert.equal(body.chat, "unavailable");
  assert.deepEqual(body.agents, []);
});

test("error shaping drops non-token codes and clamps statuses", () => {
  assert.equal(errorCode({ code: "daily_limit" }), "daily_limit");
  assert.equal(errorCode({ code: "P1001 detail leak" }), undefined);
  assert.equal(errorCode({}), undefined);
  assert.equal(errorStatus({ status: 429 }), 429);
  assert.equal(errorStatus({ status: 200 }), 503);
  assert.equal(errorStatus(new Error("boom")), 503);
});

test("retryAfterSeconds converts future timestamps and rejects the rest", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  assert.equal(retryAfterSeconds("2026-12-16T12:02:00Z", now), 120);
  assert.equal(retryAfterSeconds("2026-12-16T11:00:00Z", now), null);
  assert.equal(retryAfterSeconds("not-a-date", now), null);
  assert.equal(retryAfterSeconds(undefined, now), null);
  assert.equal(retryAfterSeconds("2027-12-16T12:00:00Z", now), 86400);
});
