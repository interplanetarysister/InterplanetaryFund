> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, NEXUS single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Track A — Workers monitoring/uniform transport (2026-12-17)

Owner go-ahead 2026-12-17 01:11 PST. Scope: uniform `/health` +
`/api/health`, release marker, `x-request-id`, `Allow` on 405, additive
error codes, `Retry-After` on 429, body caps, upstream timeouts, and
config-in-repo with full observability (logs 1.0 persisted + invocation
logs, traces 0.1, issues, redacted query strings) for active Workers.
No payout flip (`IFUND_PAYOUT_EXECUTION_ENABLED` stays absent), no
DNS/hosting/route changes, no Pages env/secret PATCHes, no payments.

## `/api/health` fronting route (verified 2026-12-17)

`interplanetaryfund.com/api/health*` and `www.…/api/health*` are zone
Worker routes to the legacy **`interplanetary-fund2`** Worker, which
returns `{"ok":true,"service":"interplanetary-fund","runtime":"cloudflare-worker","mcp_proxy":"base44","status":"healthy"}`
with no release marker. The repo handler (`worker/index.js`
`/api/health`) is therefore **not** what answers on the apex. Track A
adds the `/api/health` alias to every isolated Worker and to the repo
API handler, but claiming an apex release marker requires an owner
decision to retire/repoint the `interplanetary-fund2` routes
(`/api/health*`, `/api/mcp*`, `/api/v1/*`, `/.well-known/*`) — a
hosting change, deliberately not done here.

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
