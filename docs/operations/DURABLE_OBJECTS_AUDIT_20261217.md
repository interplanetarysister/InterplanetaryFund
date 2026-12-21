# Durable Objects audit — 2026-12-17

## Verified facts
- No Durable Object class, binding, or migration existed in InterplanetaryFund
  or ExecutiveAgent source (grep across both repos).
- Live Cloudflare: IFund account has 2 SQLite DO namespaces
  (`pocketspace-quest-demo_Room`, `ring-guardian-guide_GuideAllowance`) —
  unrelated projects, proving DOs are usable on the account. Executive
  account has none. Story/Mission/Pages Workers have no DO bindings.
- Pages Functions cannot define DO classes; they bind namespaces exported by
  a separate Worker. Pages deploys must never use a local wrangler config
  (2026-12-01 config wipe); bindings are managed via API/dashboard.
- Free plan (Cloudflare docs verified 2026-12-17): SQLite-backed only;
  100k requests/day, 13k GB-s/day, 5M rows read/day, 100k rows written/day,
  5 GB stored; exceeding a limit fails that operation type until 00:00 UTC.
  Therefore all DO callers fail open/degrade; Supabase stays canonical.

## Added (genuinely useful, free tier)
- `workers/ifund-coordination` Worker exporting SQLite classes:
  - `RateLimiter` — atomic per-key burst windows (alarm-pruned). Wired into
    Zenith maps gateway at 60/min/user, fail-open; Supabase tier quotas remain
    authoritative. AI counters were NOT moved: existing Supabase RPCs are
    atomic and tier-aware; duplicating them in DOs would split authority.
  - `ActivityRoom` — per-user/campaign live activity ring buffer (100 events,
    24h alarm prune) with hibernating WebSocket subscribers, replacing
    polling. Zenith maps publishes real running events. Subscribers read-only;
    publishing only via authenticated gateway.
- `worker/coordination.js` fail-open helpers + `GET /api/coordination/status`.

## Not added, with reasons
- Session state: Supabase Auth sessions already authoritative.
- Queue coordination/alarms for video: existing concierge pickup + cron
  health monitor cover it; revisit if pickup latency becomes a problem.
- ExecutiveAgent DOs: no current coordination need; memory deck is Supabase.
- Ledger/payment/donor data: never in DOs (directive + canonical-store rule).
