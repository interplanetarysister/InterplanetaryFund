# ifund-notifications

Live Worker source recovered 2026-12-19 via Cloudflare API
`GET /workers/scripts/ifund-notifications/content/v2` and committed
byte-identical (not redeployed in that pass):

| File | Bytes | SHA-256 |
|---|---:|---|
| worker/bodyLimit.js | 1635 | b9d75b284f7fbaae953b95162f14979d5d3ad0be6eca1d5aea09e236f6fee7e9 |
| worker/notificationsWorker.js | 5603 | 64401fc0031087bd21f23604a36db2aa2ba397030ae426e60fce375c62f2949a |
| worker/reads.js | 6877 | da53ac34b753ab234feeba3dc74f1a205a434294ee2b7f731054ff60de759d6f |

Platform-wide: authenticates any signed-in member's Supabase JWT and
lists/acknowledges only that member's `ifund_notifications` rows
(owner_id = caller uid, member JWT, no service role). Read/acknowledge
only — it sends no email and creates no notifications.

Deploy only with bindings preserved (`keep_vars` in wrangler.jsonc /
API `keep_bindings`): plain_text `IFUND_NOTIFICATIONS_ENABLED`,
`MIGRATION_API_PREVIEW`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`.
Zone routes `/api/notifications*` are managed outside this config.
