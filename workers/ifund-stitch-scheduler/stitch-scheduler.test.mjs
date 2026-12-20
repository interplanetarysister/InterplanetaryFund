import test from "node:test";
import assert from "node:assert/strict";
import { piggybackMailDispatch, runTick, normalizeSlot, due, JOBS } from "./index.mjs";

// Mail-dispatch piggyback on the existing */5 stitch cron (Workers
// Free five-cron limit). The piggyback must never break the host
// tick, never arm the dispatcher, and log state codes/counts only.

const secret = "s".repeat(48);
const baseEnv = {
  IFUND_STITCH_SCHEDULER_ENABLED: "enabled",
  IFUND_STITCH_MAIL_DISPATCH_ENABLED: "enabled",
  IFUND_MAIL_DISPATCH_TRIGGER_SECRET: secret,
};
const slot = normalizeSlot(Date.UTC(2026, 11, 19, 20, 30, 0));

test("piggyback disabled flag: no call, state disabled", async () => {
  let calls = 0;
  const env = {
    ...baseEnv,
    IFUND_STITCH_MAIL_DISPATCH_ENABLED: "disabled",
    IFUND_MAIL_DISPATCHER: { fetch: async () => { calls += 1; } },
  };
  assert.deepEqual(await piggybackMailDispatch(env), { job: "mail-dispatch", state: "disabled" });
  assert.equal(calls, 0);
});

test("piggyback missing binding or short secret fails closed without calling", async () => {
  assert.equal((await piggybackMailDispatch({ ...baseEnv })).state, "blocked_missing_binding");
  const env = {
    ...baseEnv,
    IFUND_MAIL_DISPATCH_TRIGGER_SECRET: "short",
    IFUND_MAIL_DISPATCHER: { fetch: async () => { throw new Error("must not call"); } },
  };
  assert.equal((await piggybackMailDispatch(env)).state, "blocked_missing_secret");
});

test("piggyback sends secret header to internal path; disarmed dispatcher -> not_configured", async () => {
  let seen;
  const env = {
    ...baseEnv,
    IFUND_MAIL_DISPATCHER: {
      fetch: async (url, opts) => {
        seen = { url: String(url), opts };
        return Response.json(
          { ok: false, reason: "dispatcher_not_configured", claimed: 0 },
          { status: 503 },
        );
      },
    },
  };
  const result = await piggybackMailDispatch(env);
  assert.deepEqual(result, { job: "mail-dispatch", state: "dispatcher_not_configured" });
  assert.equal(seen.url, "https://ifund.internal/internal/mail-dispatch");
  assert.equal(seen.opts.method, "POST");
  assert.equal(seen.opts.headers["x-ifund-mail-dispatch-secret"], secret);
  assert.ok(seen.opts.signal, "timeout signal present");
});

test("piggyback dispatched summary carries counts only", async () => {
  const env = {
    ...baseEnv,
    IFUND_MAIL_DISPATCHER: {
      fetch: async () => Response.json({ ok: true, claimed: 2, sent: 2, requeued: 0, failed: 0 }),
    },
  };
  assert.deepEqual(await piggybackMailDispatch(env), {
    job: "mail-dispatch", state: "dispatched", claimed: 2, sent: 2, requeued: 0, failed: 0,
  });
});

test("piggyback throw / 404 / garbage never propagates", async () => {
  for (const fetchImpl of [
    async () => { throw new Error("boom"); },
    async () => new Response("Not found", { status: 404 }),
    async () => new Response("garbage", { status: 200 }),
  ]) {
    const env = { ...baseEnv, IFUND_MAIL_DISPATCHER: { fetch: fetchImpl } };
    const result = await piggybackMailDispatch(env);
    assert.ok(["unavailable", "failed"].includes(result.state), result.state);
  }
});

test("runTick: existing work unchanged, piggyback appended last, host survives dispatcher failure", async () => {
  const lines = [];
  const env = {
    ...baseEnv,
    IFUND_STITCH_HEALTH_ENABLED: "disabled",
    IFUND_MAIL_DISPATCHER: { fetch: async () => { throw new Error("down"); } },
  };
  const results = await runTick({ scheduledTime: slot }, env, (r) => lines.push(r));
  // No job flags enabled in this env, so existing results are empty;
  // the dispatch-completed line still reports jobs:0 exactly as
  // before, and the mail result is appended after it.
  assert.equal(lines[0].job, "dispatch");
  assert.equal(lines[0].state, "completed");
  assert.equal(lines[0].jobs, 0);
  assert.deepEqual(results, [{ job: "mail-dispatch", state: "unavailable" }]);
  assert.equal(lines.at(-1).job, "mail-dispatch");
});

test("runTick: scheduler disabled -> no piggyback call either", async () => {
  let calls = 0;
  const env = {
    ...baseEnv,
    IFUND_STITCH_SCHEDULER_ENABLED: "disabled",
    IFUND_MAIL_DISPATCHER: { fetch: async () => { calls += 1; } },
  };
  assert.deepEqual(await runTick({ scheduledTime: slot }, env, () => {}), []);
  assert.equal(calls, 0);
});

test("recovered scheduler contract intact: jobs, slot normalization, due()", () => {
  assert.equal(JOBS.length, 10);
  assert.equal(normalizeSlot(slot), slot);
  assert.equal(normalizeSlot(123), null);
  assert.equal(due({ minutes: 5, offset: 0 }, slot), true);
});
