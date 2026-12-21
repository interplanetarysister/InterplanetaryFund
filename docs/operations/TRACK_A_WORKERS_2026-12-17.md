> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Track A — Workers monitoring/uniform transport (2026-12-17)

Owner go-ahead 2026-12-17 01:11 PST. Scope: uniform `/health` +
`/api/health`, release marker, `x-request-id`, `Allow` on 405, additive
error codes, `Retry-After` on 429, body caps, upstream timeouts, and
config-in-repo with full observability (logs 1.0 persisted + invocation
logs, traces 0.1, issues, redacted query strings) for active Workers.
No payout flip (`IFUND_PAYOUT_EXECUTION_ENABLED` stays absent), no
DNS/hosting/route changes, no Pages env/secret PATCHes, no payments.

## `/api/health` fronting route (updated 2026-12-17 audit repair)

At Track A time, `interplanetaryfund.com/api/health*` was a zone Worker
route to the legacy **`interplanetary-fund2`** Worker. Those legacy
routes were retired later on 2026-12-17; the apex `/api/health` is now
served by the Pages Function `apps/web/functions/api/[[path]].js`
delegating to `worker/index.js`, and apex `/health` by
`apps/web/functions/health.js` delegating to the same router (added in
the 2026-12-17 audit repair; it previously 404'd as an unknown SPA
path). Both return `production: true` on the apex / Pages `main`
branch, plus `x-request-id` and `x-ifund-worker-release` headers on
200 and 405.

## Health-alias inconsistency (documented, deliberately not rerouted)

Not every Worker answers both aliases: **ifund-payments** health is
`GET /api/payments/health` only (zone route `/api/payments/*`; no
`/health`), and the **training** Workers (ifund-training-peer,
ifund-training-research) answer `GET /health` only (no `/api/health`).
These are the live, verified shapes; changing them would require zone
route / binding changes and is deliberately not done here. Probe each
Worker at its documented path above.

## Migration prefix collision 20261217030000 (manual-apply record)

`20261217030000_ifund_inbox_scheduling.sql` and
`20261217030000_ifund_terms_v6_legal_disclosures.sql` share a version
prefix. Verified 2026-12-17 against live
`supabase_migrations.schema_migrations`: **neither** version is
recorded (20261217 rows present: 20261217020000, 20261217110900,
20261217110945, 20261217140000) — both were applied manually via the
Management API, never through the Supabase CLI. Renumbering either
repo file would make a future `supabase db push` treat it as unapplied
and re-run it against the live schema, so the files are **not**
renumbered. Do not CLI-push these; if CLI history is ever reconciled,
record both as applied (`migration repair --status applied
20261217030000` covers only one version slot — reconcile manually
with the owner first). Never apply `supabase/migrations/pending/`
blindly.

Other zone routes verified: `/api/payments/*` → ifund-payments,
`/api/payments/email-addon/*` → ifund-email-addon-billing,
`/api/missions/plan` + `/api/missions/explore` → ifund-what-if-ai-preview,
`/api/workflows/*` → ifund-workflows, `/api/notifications*` →
ifund-notifications. The what-if repo entry previously lacked the
explore handler its zone route targets (deployed bundle had it); fixed.

## Deployed in Track A (keep_bindings, bindings preserved)

ifund-agent-question, ifund-story-agent, ifund-communications-agent-preview,
ifund-growth-agent-preview, ifund-strategy-agent-preview,
ifund-managed-connections-agent-preview, ifund-what-if-ai-preview,
ifund-email-addon-billing. Release marker `2026.12.17-2`
(`worker/agents/workerMeta.js`). Story deploys from
`workers/ifund-story-agent/wrangler.jsonc` (production, enabled) —
never `worker/agents/wrangler.story.jsonc` (disabled preview).

Already uniform from earlier tracks, config observability expanded only:
ifund-payments, ifund-training-peer, ifund-training-research,
ifund-image-studio, ifund-studio-ai.

## Config-record only (no deploy — source missing or drifted)

- **ifund-email-ingress**: deployed Worker (email + scheduled retry, R2
  archive, `index.mjs` + `postal-mime-bundle.mjs`) has drifted from the
  stale minified `email.mjs` in repo (email handler only). Redeploying
  the repo copy would regress mail recovery; reconcile source first.
  workers.dev disabled, no zone route, so no public health surface.
- **ifund-workflows, ifund-notifications, ifund-stitch-scheduler,
  ifund-funding-source-monitor, ifund-agent-ops-autonomy**: no deployable
  source in repo (notifications/agent-ops reference modules absent from
  repo). Config records under `workers/<name>/wrangler.jsonc` omit
  `main` so a blind deploy fails closed. Observability already uniform
  live; health/release uniformity needs source recovery.
- **interplanetary-fund-api-migration** (root `wrangler.jsonc`): legacy,
  not zone-routed, observability intentionally left at 1% sampling.
- **interplanetary-fund2**: legacy Base44 fronting Worker, see above.

## Deploy / rollback procedure

Bundle entry with esbuild, upload via Cloudflare API multipart with
`keep_bindings` covering every existing binding type and the full
observability block; read back settings/bindings and probe health
before moving to the next Worker. Rollback = POST a deployment pinned
to the previous version id (recorded per Worker in the PR/report).
