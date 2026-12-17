# Slack operations delivery — 2026-12-17

Slack workspace Interplanetary Fund (`T0BR1RUL7HT`) has installed IFund Operations Bot (`A0CTT0GBBPT`) with `chat:write` as its only scope. The existing member Slack OpenID Connect flow is separate. Do not replace the OIDC client or use the private database executor secret `IFUND_OPS_BOT_TOKEN` as a Slack token.

The canonical private Worker `ifund-slack-operations` provides named RPC entrypoint `SlackOperations`: `health()` and `notify(event)` return a sanitized state/receipt. Default fetch is always 404; no public ingress, routes, preview URLs or cron. Only a deliberately bound, trusted internal service may invoke it for an owner-requested operation. No campaign, donor, financial, personal or private room text may be sent. There are three fixed notice types; do not automatically retry ambiguous delivery. The caller must retain the authoritative event/receipt in its existing audit store and avoid duplicate requests.

Production activation checklist:
- Confirm a designated internal Slack operations channel and invite bot to it (no scope expansion).
- Enter bot OAuth token directly as `SLACK_BOT_TOKEN` secret in Cloudflare; never put token in source or chat. Set `SLACK_OPERATIONS_CHANNEL_ID` and only then `SLACK_OPERATIONS_ENABLED=enabled` in intended deployment.
- Bind an existing trusted authorized caller to `ifund-slack-operations` with entrypoint `SlackOperations`. Never expose notify through a generic member endpoint; recheck owner authorization before any external send.
- Validate disabled state and nonpublic ingress, then request the single commissioning notice; verify Slack receipt channel and timestamp and confirm in Slack. Verify other clients cannot dispatch.
- Keep 1% log/trace sampling; no paid plan, queue, database, schedule, or hosting/DNS change. Disable `SLACK_OPERATIONS_ENABLED` for immediate outbound rollback. Keep Slack OIDC and owner in-app notifications unchanged.

Local Node test: `node --test tests/slack-operations.test.mjs`: four passing tests. Independent review completed: named entrypoint avoids Cloudflare context/fetcher mismatch. Provider delivery, caller binding and production secret configuration remain unverified until completed.