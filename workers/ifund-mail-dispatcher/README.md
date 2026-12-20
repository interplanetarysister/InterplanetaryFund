# ifund-mail-dispatcher

Worker that dispatches queued member mail from
`ifund_member_mail_outbox` via Resend. Platform-wide: it serves any
entitled member's queued mail; entitlement/routing verification and
rate limits (≤90/day global, ≤20/day per member) are enforced
server-side in `ifund_member_mail_claim`. No account is special-cased.

Fail-closed: unless `IFUND_MAIL_DISPATCH_ENABLED=enabled` and
`RESEND_API_KEY`, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY` are set, it
claims nothing and changes no state. From-address is always the
member's own routing-verified alias from the outbox row; unverified
senders fail per-message with `sender_not_verified`.

Release order (parent/coordinator): apply migration
`20261219230000_ifund_mail_outbox_dispatcher.sql`, verify Resend domain
SPF/DKIM, set secrets via secure route, deploy with bindings preserved,
prove one live send, only then flip `can_send_email` and update copy.

## Trigger: stitch-scheduler piggyback (no own cron)

The account is at the Workers Free limit of five cron triggers
(ifund-email-ingress, ifund-payments, ifund-stitch-scheduler,
ifund-training-research, ifund-workflows), so this Worker owns no
cron. `ifund-stitch-scheduler`'s existing `*/5` tick calls
`POST /internal/mail-dispatch` through the `IFUND_MAIL_DISPATCHER`
service binding with the `x-ifund-mail-dispatch-secret` header
(shared `IFUND_MAIL_DISPATCH_TRIGGER_SECRET` secret_text binding on
both Workers, generated and set via the Cloudflare API only — never
in repo/chat/files). No routes + workers.dev disabled means fetch is
reachable only via service bindings; wrong/missing secret still
404s indistinguishably. Triggering arms nothing: until
`IFUND_MAIL_DISPATCH_ENABLED=enabled` + `RESEND_API_KEY` +
`SUPABASE_SECRET_KEY` are set, an authorized trigger returns
`503 dispatcher_not_configured` and claims nothing.
