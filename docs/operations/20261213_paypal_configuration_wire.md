> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# PayPal configuration wire-in — 2026-12-13

Dashboard-verified by Mikki's signed-in browser session 2026-12-13
16:17-16:34 PST. No live charges or subscriptions created.

## Monthly Basic plan replacement
- Previous: `P-8RG59105D5286480MNMBOKJA` — setup fee $0.49 confirmed,
  trial $0 1 day x1, then $4.99/mo. Still On in PayPal, zero subscribers;
  left untouched, nothing enrolls on it.
- Replacement: `P-6PL39489G7497582WNMPTOAQ` — setup $0.00, trial $0
  1 day x1, $4.99/mo unlimited, no tax, On, Fixed pricing, product
  `subscription-002`.
- Wired in `workers/ifund-payments/worker.js` (`BASIC_MONTHLY_PLAN`),
  catalog + entitlement guards via migration
  `20261213170000_ifund_basic_monthly_plan_replacement.sql`.
  Readiness verification already accepts Fixed pricing
  (`pricing_scheme.fixed_price`) and rejects any setup fee.

## Donor-cover rate
- Sample: Nov 25 2026 Direct Card Payments (VISA), gross $5.50,
  fee $0.45, net $5.05 = 2.89% + $0.29 exactly; the prior provisional
  ~~2.99% + $0.49~~ (superseded: donor fee cover 2.89% + $0.29) would be ~$0.65.
- Server defaults and worker env set to 2.89 / 29
  (`IFUND_PAYPAL_FEE_PCT`, `IFUND_PAYPAL_FEE_FIXED_CENTS`).
- Uncertainty: one card sample does not settle PayPal-balance/Venmo/
  checkout-button schedules (earlier $1.00 receipts carried $0.52).
  The computed cover is an estimate; IFund absorbs actual excess
  (`absorbed_fee_cents`). Revisit with more settled samples per type.

## Email add-on — created plan does not meet the worker contract
- Created: plan `P-6D1057729N193080PNMPTP7Q`, product
  `PROD-4V780462GH4070049`, $1.00/mo, no setup/trial, On — but
  **1 billing cycle total**.
- `workers/ifund-email-addon-billing/index.mjs` `exactPlan` requires
  `total_cycles===0` (unlimited recurring; test asserts 1-cycle is
  rejected), and the webhook path requires a next billing time.
  A 1-cycle plan would expire after one month and fail verification.
- Therefore the plan was **not** registered in
  `ifund_ops.campaign_email_billing_plan` (registering would lock the
  singleton registry to an incompatible identity and enable checkout),
  and `IFUND_EMAIL_ADDON_CHECKOUT_ENABLED` was not enabled.
- Webhook `6HN425953K4658411` (live app "Interplanetary fund",
  `https://interplanetaryfund.com/api/payments/email-addon/webhook`,
  7 billing/sale events) and merchant `R6BSQSLEAF9RS` are recorded
  here and bound as worker env so the endpoint fail-closes on
  unsigned payloads instead of reporting unconfigured.
- Remaining gate: create a replacement $1.00/mo plan with
  **unlimited cycles** (total_cycles 0), no setup fee, no trial;
  then register plan/product/merchant, enable checkout flag, and
  prove inbound routing for a real alias before telling users the
  mailbox receives mail.

## Email add-on — corrected plan registered 2026-12-13
- Corrected plan `P-35M101722A9995459NMPT5OA` created in PayPal:
  $1.00/mo, **unlimited cycles**, setup $0, no trial, no tax, Fixed,
  On, product `PROD-4V780462GH4070049`. The earlier 1-cycle plan
  `P-6D1057729N193080PNMPTP7Q` remains unregistered/incompatible.
- Repair found while registering: `service_role` had no usage on
  schema `ifund_ops` and no privileges on the email tables, so every
  security-invoker service-only email RPC failed 42501. Migration
  `20261213230000_ifund_email_addon_service_role_grants.sql` grants
  only the four email tables; applied live.
- Registered via `ifund_register_campaign_email_verified_plan` as
  service_role; registry row enabled=true, 100 cents, live,
  merchant `R6BSQSLEAF9RS` (read back).
- Worker env flipped 2026-12-18: `IFUND_EMAIL_ADDON_PLAN_ID` set to
  the corrected plan and `IFUND_EMAIL_ADDON_CHECKOUT_ENABLED=enabled`
  on `ifund-email-addon-billing`, all 9 bindings preserved, read back
  verified. Signed-out: status/start 401 verified-member gate,
  unsigned webhook fail-closed. Remaining: authenticated checkout
  verification as Hera stopping before PayPal approval, and inbound
  routing proof for a real alias (requires an active paid add-on)
  before any mailbox claim.
