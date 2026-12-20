# ifund-stitch-scheduler

Live Worker source recovered 2026-12-19 via Cloudflare API
`GET /workers/scripts/ifund-stitch-scheduler/content/v2` and committed
byte-identical before any modification:

| File | Bytes | SHA-256 |
|---|---:|---|
| index.mjs | 4534 | 9e8ba5fd399b870f9329ee17a34d43617e1700f61218cf7a60b0a5e11630872f |

Cron `*/5 * * * *` (one of the account's five Workers Free cron
triggers). Each tick: optional health probes via service bindings
(`IFUND_WORKFLOW_HEALTH` → ifund-workflows, `IFUND_NOTIFICATION_HEALTH`
→ ifund-notifications) and flag-gated Stitch jobs dispatched via
service-binding `tick()` RPCs. Only `IFUND_STITCH_HEALTH_ENABLED` and
`IFUND_STITCH_OPPORTUNITIES_ENABLED` were enabled at recovery; the
other job flags are disabled and their bindings absent, so those jobs
report `blocked_missing_binding` only if a flag is flipped without its
binding. Fetch handler 404s; workers.dev disabled; no zone routes.

Deploy only with bindings preserved (API `keep_bindings` /
wrangler `keep_vars`): 3 service bindings, 12 `IFUND_STITCH_*_ENABLED`
plain_text flags (values never in repo beyond the enabled/disabled
state recorded in wrangler.jsonc comments).

## Mail-dispatch piggyback (2026-12-19)

The account is at the Workers Free limit of five cron triggers, so
this existing `*/5` tick also triggers one `ifund-mail-dispatcher`
pass via the `IFUND_MAIL_DISPATCHER` service binding
(`POST /internal/mail-dispatch`, shared-secret header
`IFUND_MAIL_DISPATCH_TRIGGER_SECRET`, secret_text on both Workers,
set via the Cloudflare API only). It runs after all existing
health/job work and log lines, is fully try/catch-wrapped with a
120s timeout, and logs state codes/counts only. Kill switch:
`IFUND_STITCH_MAIL_DISPATCH_ENABLED` (plain_text) gates only the
call; it does not arm the dispatcher, which stays fail-closed until
its own flag + Resend key + Supabase secret are set.
