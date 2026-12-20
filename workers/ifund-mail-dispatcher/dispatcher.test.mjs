import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dispatchOnce,
  completionFor,
  classifyProviderStatus,
  backoffMs,
  MAX_ATTEMPTS,
} from "./index.mjs";

// Phase 3 outbox dispatcher. Platform-wide: fixtures use two unrelated
// members; nothing is keyed to a specific account or address.

const memberA = "11111111-1111-4111-8111-111111111111";
const memberB = "22222222-2222-4222-8222-222222222222";
const row = (over = {}) => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  owner_id: memberA,
  from_address: "member-a@interplanetaryfund.com",
  to_address: "friend@example.org",
  subject: "Hello",
  body_text: "Body text",
  in_reply_to: null,
  attempts: 1,
  routing_verified: true,
  ...over,
});
const env = {
  IFUND_MAIL_DISPATCH_ENABLED: "enabled",
  RESEND_API_KEY: "re_test_key_1234567890",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SECRET_KEY: "service-key-1234567890",
};

// Fake fetcher routing claim/complete RPCs and the Resend API.
function harness({ rows = [row()], resendStatus = 200, resendId = "re_msg_1" } = {}) {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/rpc/ifund_member_mail_claim"))
      return Response.json(rows);
    if (String(url).endsWith("/rpc/ifund_member_mail_complete"))
      return Response.json(true);
    if (String(url) === "https://api.resend.com/emails")
      return resendStatus === 200
        ? Response.json({ id: resendId })
        : Response.json({ message: "provider detail must not leak" }, { status: resendStatus });
    throw new Error("unexpected fetch " + url);
  };
  return { calls, fetcher };
}
const completions = (calls) =>
  calls
    .filter((c) => c.url.endsWith("/rpc/ifund_member_mail_complete"))
    .map((c) => JSON.parse(c.options.body));

test("fail-closed: disabled or unconfigured dispatcher makes zero calls", async () => {
  for (const badEnv of [
    { ...env, IFUND_MAIL_DISPATCH_ENABLED: "disabled" },
    { ...env, IFUND_MAIL_DISPATCH_ENABLED: undefined },
    { ...env, RESEND_API_KEY: "" },
    { ...env, SUPABASE_SECRET_KEY: "" },
    { ...env, SUPABASE_URL: "https://evil.example.org" },
    {},
  ]) {
    const { calls, fetcher } = harness();
    const summary = await dispatchOnce(badEnv, fetcher);
    assert.equal(summary.ok, false);
    assert.equal(summary.claimed, 0);
    assert.equal(calls.length, 0, "no claim, no send, no state change");
  }
});

test("sends any member's verified mail and completes sent with provider id", async () => {
  const rows = [
    row(),
    row({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      owner_id: memberB,
      from_address: "member-b@interplanetaryfund.com",
    }),
  ];
  const { calls, fetcher } = harness({ rows });
  const summary = await dispatchOnce(env, fetcher);
  assert.deepEqual(
    { claimed: summary.claimed, sent: summary.sent, failed: summary.failed },
    { claimed: 2, sent: 2, failed: 0 },
  );
  const sends = calls.filter((c) => c.url === "https://api.resend.com/emails");
  assert.equal(sends.length, 2);
  // From is each member's own verified alias; idempotency key per row.
  assert.equal(JSON.parse(sends[0].options.body).from, "member-a@interplanetaryfund.com");
  assert.equal(JSON.parse(sends[1].options.body).from, "member-b@interplanetaryfund.com");
  assert.equal(sends[0].options.headers["idempotency-key"], `ifund-outbox-${rows[0].id}`);
  assert.equal(sends[1].options.headers["idempotency-key"], `ifund-outbox-${rows[1].id}`);
  for (const c of completions(calls)) {
    assert.equal(c.p_status, "sent");
    assert.equal(c.p_provider_message_id, "re_msg_1");
    assert.equal(c.p_failure_reason, null);
  }
});

test("unverified sender fails closed per-message without a provider call", async () => {
  const { calls, fetcher } = harness({ rows: [row({ routing_verified: false })] });
  const summary = await dispatchOnce(env, fetcher);
  assert.equal(summary.failed, 1);
  assert.equal(calls.filter((c) => c.url.includes("resend.com")).length, 0);
  assert.equal(completions(calls)[0].p_status, "failed");
  assert.equal(completions(calls)[0].p_failure_reason, "sender_not_verified");
});

test("transient provider errors requeue with backoff; terminal fail", async () => {
  for (const [status, expected, reason] of [
    [429, "queued", "provider_rate_limited"],
    [500, "queued", "provider_unavailable"],
    [403, "queued", "provider_auth_or_domain_unverified"],
    [422, "failed", "provider_rejected_422"],
    [400, "failed", "provider_rejected_400"],
  ]) {
    const { calls, fetcher } = harness({ resendStatus: status });
    const now = Date.parse("2026-12-19T20:00:00Z");
    await dispatchOnce(env, fetcher, now);
    const [c] = completions(calls);
    assert.equal(c.p_status, expected, `status ${status}`);
    assert.equal(c.p_failure_reason, reason);
    if (expected === "queued")
      assert.equal(Date.parse(c.p_next_attempt_at), now + backoffMs(1));
    // Provider body text never reaches stored failure reasons.
    assert.doesNotMatch(JSON.stringify(c), /must not leak/);
  }
});

test("retry classification and attempt cap", () => {
  assert.equal(classifyProviderStatus(429), "transient");
  assert.equal(classifyProviderStatus(503), "transient");
  assert.equal(classifyProviderStatus(422), "terminal");
  const exhausted = completionFor(
    row({ attempts: MAX_ATTEMPTS }),
    { ok: false, kind: "transient", reason: "provider_unavailable" },
  );
  assert.equal(exhausted.p_status, "failed");
  assert.equal(exhausted.p_failure_reason, "attempts_exhausted");
  assert.ok(backoffMs(1) < backoffMs(2) && backoffMs(2) < backoffMs(3));
});

test("network failure is transient, never a fake sent", async () => {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith("/rpc/ifund_member_mail_claim"))
      return Response.json([row()]);
    if (String(url).endsWith("/rpc/ifund_member_mail_complete"))
      return Response.json(true);
    throw new Error("socket reset");
  };
  const summary = await dispatchOnce(env, fetcher);
  assert.equal(summary.sent, 0);
  assert.equal(summary.requeued, 1);
  assert.equal(completions(calls)[0].p_failure_reason, "provider_unreachable");
});

test("migration enforces generic caps and does not flip can_send_email", () => {
  const sql = readFileSync(
    new URL(
      "../../supabase/migrations/20261219230000_ifund_mail_outbox_dispatcher.sql",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(sql, /90 - count\(\*\)/); // global <=90/day
  assert.match(sql, /20 - \(/); // per-member <=20/day
  assert.match(sql, /pg_try_advisory_xact_lock/);
  assert.match(sql, /stale_claim_outcome_unknown/);
  assert.match(sql, /ifund_paid_campaign_email_inbound_recipient/);
  assert.doesNotMatch(sql, /'can_send_email',\s*true/);
  assert.doesNotMatch(sql, /hera|interplanetarysister|cuddleme/i);
});
