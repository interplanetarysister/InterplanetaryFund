# ifund-mail-dispatcher

Cron Worker (every 5 minutes) that dispatches queued member mail from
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
