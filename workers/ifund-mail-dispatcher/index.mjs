// IFund member-mail outbox dispatcher (Phase 3, 2026-12-19).
//
// Platform-wide: serves ANY entitled member's queued mail. No account,
// address, or member is special-cased; entitlement and routing
// verification are decided server-side per row by the claim RPC
// (routing_verified), and rate limits are generic (enforced atomically
// in SQL: <=90/day global, <=20/day per member; excess stays queued).
//
// Fail-closed: unless IFUND_MAIL_DISPATCH_ENABLED === "enabled" AND a
// Resend API key AND Supabase service credentials are present, the
// scheduled handler claims nothing and changes no state. Queued mail
// copy therefore stays honest until a live send is proven; this Worker
// never invents a sender identity (from_address comes from the row and
// must be the member's routing-verified alias).
//
// Idempotency: claim transitions queued -> sending atomically in SQL.
// The Resend Idempotency-Key is derived deterministically from the
// outbox row id, so a retry (including stale-claim recovery within
// Resend's 24h dedupe window) cannot double-send the same row.
// Completion records the provider message id on 'sent', or a short
// machine-readable failure_reason code on requeue/'failed'. Provider
// response bodies and member content are never logged or stored.

export const MAX_ATTEMPTS = 5;
export const BATCH_LIMIT = 10;
const RESEND_URL = "https://api.resend.com/emails";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;

// Backoff after attempt N (1-based) fails transiently.
export function backoffMs(attempts) {
  const table = [5, 15, 60, 240]; // minutes
  const minutes = table[Math.min(Math.max(attempts, 1), table.length) - 1];
  return minutes * 60_000;
}

// Classify a provider outcome. Transient outcomes requeue with backoff
// until MAX_ATTEMPTS; terminal outcomes fail immediately. Auth/config
// rejections (401/403, e.g. unverified sending domain) are transient so
// a configuration repair can still deliver queued mail, bounded by the
// same attempt cap.
export function classifyProviderStatus(status) {
  if (status === 429 || status === 408 || status >= 500) return "transient";
  if (status === 401 || status === 403) return "transient";
  return "terminal";
}

export function failureReasonForStatus(status) {
  if (status === 429) return "provider_rate_limited";
  if (status === 401 || status === 403) return "provider_auth_or_domain_unverified";
  if (status >= 500 || status === 408) return "provider_unavailable";
  return `provider_rejected_${status}`;
}

// Decide the completion for one claimed row given a send outcome.
// outcome: {ok:true, providerMessageId} | {ok:false, kind, reason}
export function completionFor(row, outcome, now = Date.now()) {
  if (outcome.ok) {
    return {
      p_id: row.id,
      p_status: "sent",
      p_provider_message_id: outcome.providerMessageId,
      p_failure_reason: null,
      p_next_attempt_at: null,
    };
  }
  const attempts = Number.isInteger(row.attempts) ? row.attempts : 1;
  if (outcome.kind === "transient" && attempts < MAX_ATTEMPTS) {
    return {
      p_id: row.id,
      p_status: "queued",
      p_provider_message_id: null,
      p_failure_reason: outcome.reason,
      p_next_attempt_at: new Date(now + backoffMs(attempts)).toISOString(),
    };
  }
  return {
    p_id: row.id,
    p_status: "failed",
    p_provider_message_id: null,
    p_failure_reason:
      outcome.kind === "transient" ? "attempts_exhausted" : outcome.reason,
    p_next_attempt_at: null,
  };
}

async function secretValue(binding) {
  if (typeof binding === "string") return binding.trim();
  if (binding && typeof binding.get === "function") {
    const value = await binding.get().catch(() => "");
    return typeof value === "string" ? value.trim() : "";
  }
  return "";
}

export async function readConfig(env) {
  const [resendKey, supabaseKey] = await Promise.all([
    secretValue(env?.RESEND_API_KEY),
    secretValue(env?.SUPABASE_SECRET_KEY).then(
      async (v) => v || secretValue(env?.SUPABASE_SERVICE_ROLE_KEY),
    ),
  ]);
  const supabaseUrl = String(env?.SUPABASE_URL || env?.IFUND_SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const enabled = env?.IFUND_MAIL_DISPATCH_ENABLED === "enabled";
  const validUrl = /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl);
  return {
    enabled,
    resendKey,
    supabaseKey,
    supabaseUrl: validUrl ? supabaseUrl : "",
    ready: enabled && resendKey.length >= 10 && supabaseKey.length >= 10 && validUrl,
  };
}

async function rpc(config, name, args, fetcher) {
  const res = await fetcher(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: config.supabaseKey,
      authorization: `Bearer ${config.supabaseKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`rpc_${name}_http_${res.status}`);
  return res.json();
}

export async function sendViaResend(config, row, fetcher) {
  let res;
  try {
    res = await fetcher(RESEND_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.resendKey}`,
        "content-type": "application/json",
        // Deterministic per-row key: retries of the same queued message
        // dedupe at the provider instead of double-sending.
        "idempotency-key": `ifund-outbox-${row.id}`,
      },
      body: JSON.stringify({
        from: row.from_address,
        to: [row.to_address],
        reply_to: row.from_address,
        subject: row.subject?.trim() ? row.subject : "(No subject)",
        text: row.body_text,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { ok: false, kind: "transient", reason: "provider_unreachable" };
  }
  if (!res.ok) {
    return {
      ok: false,
      kind: classifyProviderStatus(res.status),
      reason: failureReasonForStatus(res.status),
    };
  }
  const data = await res.json().catch(() => null);
  if (!data || typeof data.id !== "string" || !data.id) {
    // Accepted without a usable id: treat as transient; the idempotency
    // key makes the retry return the original provider message.
    return { ok: false, kind: "transient", reason: "provider_receipt_missing" };
  }
  return { ok: true, providerMessageId: data.id };
}

function validRow(row) {
  return (
    row &&
    UUID.test(row.id || "") &&
    UUID.test(row.owner_id || "") &&
    EMAIL.test(row.from_address || "") &&
    EMAIL.test(row.to_address || "") &&
    typeof row.body_text === "string" &&
    row.body_text.length >= 1 &&
    row.body_text.length <= 12_000 &&
    typeof row.subject === "string" &&
    row.subject.length <= 240
  );
}

// One dispatch pass. Returns a counts summary (no member content).
// Fail-closed: when not ready, performs zero network calls.
export async function dispatchOnce(env, fetcher = fetch, now = Date.now()) {
  const config = await readConfig(env);
  if (!config.ready) {
    return { ok: false, reason: "dispatcher_not_configured", claimed: 0 };
  }
  let rows;
  try {
    rows = await rpc(
      config,
      "ifund_member_mail_claim",
      { p_limit: BATCH_LIMIT },
      fetcher,
    );
  } catch {
    return { ok: false, reason: "claim_unavailable", claimed: 0 };
  }
  if (!Array.isArray(rows)) {
    return { ok: false, reason: "claim_unavailable", claimed: 0 };
  }
  const summary = { ok: true, claimed: rows.length, sent: 0, requeued: 0, failed: 0 };
  for (const row of rows) {
    let completion;
    if (!validRow(row)) {
      completion = completionFor(
        { id: row?.id, attempts: row?.attempts },
        { ok: false, kind: "terminal", reason: "invalid_outbox_row" },
        now,
      );
    } else if (row.routing_verified !== true) {
      // Never send from an alias whose routing/entitlement is not
      // currently verified for that member. Terminal + honest reason;
      // the member is notified by the outbox terminal-state trigger.
      completion = completionFor(
        row,
        { ok: false, kind: "terminal", reason: "sender_not_verified" },
        now,
      );
    } else {
      const outcome = await sendViaResend(config, row, fetcher);
      completion = completionFor(row, outcome, now);
    }
    try {
      const done = await rpc(config, "ifund_member_mail_complete", completion, fetcher);
      if (done !== true) throw new Error("complete_not_applied");
      if (completion.p_status === "sent") summary.sent += 1;
      else if (completion.p_status === "queued") summary.requeued += 1;
      else summary.failed += 1;
    } catch {
      // Row stays 'sending'; stale-claim recovery requeues it within
      // the provider dedupe window and the idempotency key prevents a
      // duplicate send. Counted separately, never claimed as sent.
      summary.completion_errors = (summary.completion_errors || 0) + 1;
    }
  }
  return summary;
}

// Internal trigger (2026-12-19): the account is at the Workers Free
// limit of five cron triggers, so ifund-stitch-scheduler's existing
// */5 cron piggybacks one dispatch pass per tick through a service
// binding. This Worker has no routes and workers.dev is disabled, so
// fetch is reachable only via service bindings; the shared-secret
// header is still required (defense in depth if a route is ever
// added). The secret lives only in secret_text bindings on both
// Workers (IFUND_MAIL_DISPATCH_TRIGGER_SECRET), set via the
// Cloudflare API; it is never in the repo. Triggering arms nothing:
// dispatchOnce stays fail-closed until IFUND_MAIL_DISPATCH_ENABLED,
// RESEND_API_KEY, and the Supabase secret are all set.
export const TRIGGER_PATH = "/internal/mail-dispatch";
export const TRIGGER_HEADER = "x-ifund-mail-dispatch-secret";

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

// Constant-time comparison over the full presented value; length
// mismatch still walks the expected secret so timing does not reveal
// the expected length class beyond the >=32 floor.
export function secretMatches(presented, expected) {
  if (typeof presented !== "string" || typeof expected !== "string") return false;
  if (expected.length < 32 || presented.length < 32) return false;
  let diff = presented.length ^ expected.length;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ presented.charCodeAt(i % presented.length);
  }
  return diff === 0;
}

export async function handleTrigger(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (request.method !== "POST" || url.pathname !== TRIGGER_PATH) return notFound();
  const expected = await secretValue(env?.IFUND_MAIL_DISPATCH_TRIGGER_SECRET);
  // Unconfigured secret or wrong secret: indistinguishable 404, no
  // oracle, no state change, zero downstream calls.
  if (!secretMatches(request.headers.get(TRIGGER_HEADER) || "", expected)) {
    return notFound();
  }
  const summary = await dispatchOnce(env, fetcher);
  console.log(JSON.stringify({ event: "mail_dispatch", via: "stitch_piggyback", ...summary }));
  return new Response(JSON.stringify(summary), {
    // 503 = authorized trigger but dispatcher disarmed/unconfigured or
    // claim unavailable; counts only, never member content.
    status: summary.ok ? 200 : 503,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export default {
  // No public HTTP surface: every path 404s except the secret-gated
  // internal trigger above, reachable only via service binding.
  async fetch(request, env) {
    return handleTrigger(request, env);
  },
  async scheduled(_event, env, ctx) {
    const run = dispatchOnce(env).then((summary) => {
      console.log(JSON.stringify({ event: "mail_dispatch", ...summary }));
    });
    if (ctx?.waitUntil) ctx.waitUntil(run);
    else await run;
  },
};
