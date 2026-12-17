import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import payments from "../workers/ifund-payments/worker.js";
import peer from "../worker/training/weeklyAgentPeer.js";
import research from "../worker/training/weeklyAgentResearch.js";

// 2026-12-17 Track 3 Worker audit: ifund-payments + ifund-training-peer +
// ifund-training-research share uniform health/release markers, x-request-id,
// structured content-free logs, Allow on 405, additive error codes,
// Retry-After on retryable states, streamed body caps and bounded upstream
// calls. No payment behavior, pricing or payout gating changes: payout
// execution stays absent/disabled and no provider call is made here.

const RELEASE = "2026.12.17-1";
const paymentsEnv = {
  IFUND_ALLOWED_ORIGINS: "https://interplanetaryfund.com",
  IFUND_PAYMENTS_ENABLED: "true",
  IFUND_PAYPAL_MODE: "live",
  // IFUND_PAYOUT_EXECUTION_ENABLED deliberately absent, as in production.
};
const req = (path, init = {}) => new Request("https://w.test" + path, init);

test("payments health reports release and payout execution disabled", async () => {
  const res = await payments.fetch(req("/api/payments/health"), paymentsEnv);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-ifund-worker-release"), RELEASE);
  assert.ok(res.headers.get("x-request-id"));
  const body = await res.json();
  assert.equal(body.service, "ifund-payments");
  assert.equal(body.release, RELEASE);
  assert.equal(body.enabled, true);
  assert.equal(body.mode, "live");
  assert.equal(body.payout_execution_enabled, false);

  const head = await payments.fetch(
    req("/api/payments/health", { method: "HEAD" }), paymentsEnv);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");

  const post = await payments.fetch(
    req("/api/payments/health", { method: "POST" }), paymentsEnv);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal((await post.json()).code, "method_not_allowed");
});

test("payments payout execute stays disabled and wrong methods get Allow", async () => {
  const res = await payments.fetch(req("/api/payments/payouts/execute", {
    method: "POST",
    headers: { origin: "https://interplanetaryfund.com", "content-type": "application/json" },
    body: "{}",
  }), paymentsEnv);
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, "payout_execution_disabled");
  assert.equal(body.code, "payout_execution_disabled");

  const wrong = await payments.fetch(req("/api/payments/create-order"), paymentsEnv);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST");

  const missing = await payments.fetch(req("/api/payments/nope"), paymentsEnv);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");
});

test("payments oversized body is 413 before any provider call", async () => {
  let fetches = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { fetches++; throw new Error("must not call"); };
  try {
    const res = await payments.fetch(req("/api/payments/create-order", {
      method: "POST",
      headers: { origin: "https://interplanetaryfund.com", "content-type": "application/json" },
      body: JSON.stringify({ pad: "x".repeat(40000) }),
    }), paymentsEnv);
    assert.equal(res.status, 413);
    assert.equal((await res.json()).code, "payload_too_large");
    assert.equal(fetches, 0);
  } finally { globalThis.fetch = original; }
});

test("payments echoes a safe x-request-id and replaces an unsafe one", async () => {
  const ok = await payments.fetch(req("/api/payments/health", {
    headers: { "x-request-id": "audit-req-1234" },
  }), paymentsEnv);
  assert.equal(ok.headers.get("x-request-id"), "audit-req-1234");
  const bad = await payments.fetch(req("/api/payments/health", {
    headers: { "x-request-id": "has spaces and secrets" },
  }), paymentsEnv);
  assert.notEqual(bad.headers.get("x-request-id"), "has spaces and secrets");
});

test("peer health names the deployed service and release", async () => {
  const env = { AI: { run: async () => ({}) }, PEER_EXECUTION_MODE: "free_allocation_capped" };
  const res = await peer.fetch(req("/health"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-ifund-worker-release"), RELEASE);
  const body = await res.json();
  assert.equal(body.service, "ifund-training-peer");
  assert.equal(body.release, RELEASE);
  assert.equal(body.requires_authorization, true);

  const wrong = await peer.fetch(req("/review"), env);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST");
  assert.equal((await wrong.json()).code, "method_not_allowed");

  const missing = await peer.fetch(req("/nope"), env);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");

  const unauth = await peer.fetch(req("/review", { method: "POST", body: "{}" }), env);
  assert.equal(unauth.status, 401);
  assert.equal((await unauth.json()).code, "unauthorized");
});

test("research health exists and errors are coded and uncacheable", async () => {
  const env = { AI: { run: async () => ({}) }, DB: {} };
  const res = await research.fetch(req("/health"), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.service, "ifund-training-research");
  // Bumped 2026-12-17 for the super-admin training trigger.
  assert.equal(body.release, "2026.12.17-3");
  assert.equal(body.requires_authorization, true);

  const wrong = await research.fetch(req("/run"), env);
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST");
  assert.equal(wrong.headers.get("cache-control"), "no-store");
  assert.equal((await wrong.json()).code, "method_not_allowed");

  const missing = await research.fetch(req("/nope"), env);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");

  const invalid = await research.fetch(req("/results"), env);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.headers.get("cache-control"), "no-store");
  assert.equal((await invalid.json()).code, "invalid_request");

  const unauth = await research.fetch(
    req("/plans", { method: "POST", body: "{}" }), env);
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get("cache-control"), "no-store");
  assert.equal((await unauth.json()).code, "unauthorized");
});

test("research pending results are 202 with Retry-After and public cache", async () => {
  const env = {
    AI: { run: async () => ({}) },
    DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
  };
  const res = await research.fetch(
    req("/results?week_key=2026-12-20&agent_id=nexus"), env);
  assert.equal(res.status, 202);
  assert.equal(res.headers.get("retry-after"), "60");
  assert.equal(res.headers.get("cache-control"), "public, max-age=60");
  assert.equal((await res.json()).status, "pending");
});

test("source: bounded upstream, body caps, pricing truth, payout flag absent", () => {
  const pay = readFileSync(new URL("../workers/ifund-payments/worker.js", import.meta.url), "utf8");
  assert.match(pay, /upstreamJson\(String\(env\.IFUND_SUPABASE_URL\)/);
  assert.match(pay, /upstream_timeout/);
  assert.match(pay, /PAYPAL_PAYOUT_TIMEOUT/);
  assert.match(pay, /amount_cents:499/);
  assert.match(pay, /amount_cents:999/);
  assert.match(pay, /trial_days:14/);
  assert.doesNotMatch(pay, /IFUND_PAYOUT_EXECUTION_ENABLED\s*[:=]\s*"true"/);
  const cfg = readFileSync(new URL("../workers/ifund-payments/wrangler.jsonc", import.meta.url), "utf8");
  assert.match(cfg, /"name": "ifund-payments"/);
  assert.match(cfg, /IFUND_PAYOUT_EXECUTION_ENABLED is deliberately ABSENT/);
  assert.doesNotMatch(cfg, /sb_publishable|"vars"\s*:/i);

  for (const file of ["weeklyAgentPeer.js", "weeklyAgentResearch.js"]) {
    const src = readFileSync(new URL("../worker/training/" + file, import.meta.url), "utf8");
    assert.match(src, /readJsonCapped/, file);
    assert.match(src, /bounded\(/, file);
    assert.match(src, file === "weeklyAgentResearch.js"
      ? /2026\.12\.17-3/ : /2026\.12\.17-1/, file);
    // Provider error text must never be reflected to callers.
    assert.doesNotMatch(src, /reason:String\(e\)|message:String\(e\)/, file);
  }
});
