> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# IFund migration plan — issue #137
Source: [interplanetarysister/interplanetary-fund2](https://github.com/interplanetarysister/interplanetary-fund2) (read-only), not `interplanetaryfund-base44`. Destination: InterplanetaryFund migration branch.

This is a **preview scaffold**, not production parity. Cloudflare Pages will host React/Vite; the Worker serves independently developed APIs; Supabase provides Auth/Postgres/Storage/Edge Functions. Wix keeps marketing hosting until authorized cutover.

Read [BLOCKERS](migration/BLOCKERS.md), [STATUS](migration/STATUS.md) and [INVENTORY](migration/INVENTORY.md). The initial SQL in `supabase/migrations/20261025011400_initial.sql` is **unapplied staging-only proposal** with four illustrative tables; it does not map all 95 entities. Respect existing private `ifund_ops` and shadow schema. No live data was imported, no secrets migrated and no DNS or deployment changes were performed.
