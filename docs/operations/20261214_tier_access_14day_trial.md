> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Tier access: 14-day trial, browser-claim grant, referrals, editorial, fee split

Owner decisions 2026-12-14 (all tier calls settled). Pricing is persistent:
Premium $4.99/month, $49.99/year, $4.99 one-time month; email add-on
+$1/month (paid Premium required); planets $1 each, lifetime points/status
only, never cash. Superseded in part by the tier-final branch
(2026-12-15): Terms bumped to `2026-12-15-v5`, Unlimited added, and
monthly enrollment no longer fails closed before the replacement plan
exists — see docs/operations/20261215_tier_final.md.
`IFUND_PAYOUT_EXECUTION_ENABLED` is untouched. No live or simulated payment
was made building this branch.

## Decisions implemented

1. **One trial story: 14-day, card saved.** Monthly Premium starts with a
   14-day free trial; the payment method saved at PayPal approval is charged
   $4.99/month at trial end unless cancelled. This supersedes the 1-day
   PayPal trial and the 24-hour no-card internal trial. No new 24-hour
   trials start; already-started ones run to their existing expiry
   (grandfathered) and count as Premium for the withdrawal fee.
2. **Browser-claim instant grant + mandatory reconciliation.** When the
   browser returns from PayPal approval, the signed ledger records a
   provisional trialing entitlement immediately, then server-to-server
   reconciliation with PayPal confirms or revokes it in the same request.
   A scheduled sweep reconciles any claim left unreconciled; a failed
   reconciliation revokes. Without reconciliation this would be forgeable
   Premium, so every path that cannot reconcile fails closed. Annual has
   no trial and gets no provisional grant; paid access follows verified
   payment as before.
3. **Referrals: uncapped, 1 day unlimited AI each.** Each qualifying
   referral (new verified member uses the code before creating a campaign,
   then publishes a first campaign) adds 24 hours of unlimited AI creations
   and agent questions, stacking with no cap. Banked `pending_hours`
   convert to unlimited-AI time. Existing guards stay: one claim per
   referred account, no self-referral, code must predate the referred
   account, publish required. Residual risk, accepted with the no-cap
   decision: distinct verified accounts that each publish could farm days;
   mitigation is the publish requirement plus velocity monitoring, not a cap.
4. **No grace.** Immediate charge at trial end / payment due. A failed
   charge (`BILLING.SUBSCRIPTION.PAYMENT.FAILED`) ends Premium immediately
   even if PayPal keeps the subscription active for retry: inbox access
   ends, auto-post stops, editorial placement ends. Campaigns, stories,
   media, donor lists, and balances stay intact on Free.
5. **Editorial featuring is a paid-Premium entitlement**, distinct from
   planet featuring (points spend, unchanged). Owners submit published
   campaigns; verified admins pick for 1–30 days on Discover, labeled
   "Editorial pick", no guaranteed donations/reach. Trial does not include
   it. Placement ends immediately if paid Premium ends. Existing featured
   placement (including Hera's campaign) is grandfathered via the admin
   grandfathered flag — an admin must create that row if the current
   placement is editorial rather than planet spend; no campaign ID was
   fabricated.
6. **Withdrawal fee: 7% Free, 3% Premium** (trial counts as Premium),
   resolved server-side at withdrawal time via `ifund_resolve_access` /
   `ifund_withdrawal_fee_rate_bps`, recorded per withdrawal
   (`platform_fee_rate_bps`, `platform_fee_tier`), shown on plans,
   withdrawal, checkout, and Help. Historical rows read as legacy 700 bps.
7. **Legacy tiers hidden from /plans** (Outreach $49, Professional $99,
   Enterprise $199, Nonprofit $29). Catalog rows stay inactive server-side;
   worker catalog and frontend both filter to Premium (`basic`). /plans
   shows Free, Premium, and the $1 email add-on only.

## Allowances (unchanged levels, matrix gates added)

- Free and trial: 15 AI creations per rolling 7 days, 20 agent
  questions/day. Video and marketing-visual generation require Premium
  (trial included) or referral-unlimited/admin.
- Paid Premium: 50 AI creations/month (annual renews monthly through the
  paid year, no rollover), unlimited questions. One-time month counts.
- Auto-post and email add-on require verified paid Premium — trial, day
  pass, and admin do not qualify for the inbox; auto-post also still needs
  per-platform provider activation and is not advertised as live.
- `public.ifund_resolve_access()` is the single server-side resolver;
  frontend only displays.

## PayPal prerequisite — enrollment-safe flip (revised 2026-12-15)

The current monthly plan `P-6PL39489G7497582WNMPTOAQ` has a 1-day trial
and **stays purchasable** until the replacement 14-day plan exists and
`IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID` is set on the payments worker; the
verified readiness stamp then swaps the catalog row. Annual
(`P-77828359FT9590437NMFTFLI`) and one-time are unaffected. Existing
subscribers/trials are untouched. See 20261215_tier_final.md.

Create the plan (configuration only, no charge) with
`scripts/create-paypal-14day-trial-plan.mjs` — dry-run by default;
`--apply` needs `PAYPAL_CLIENT_ID`/`PAYPAL_CLIENT_SECRET` supplied by
Mikki/coordinator, reads `product_id` from the current plan, and prints the
new ID plus wiring checklist (worker constant, catalog migration, sync
trigger pin, paid-AI resolver pin, tests). Dashboard creation with the
same terms is equivalent. Do not deploy this branch alone if monthly
continuity is required.

Email add-on: code is env-bound (`IFUND_EMAIL_ADDON_PLAN_ID`,
`IFUND_EMAIL_ADDON_CHECKOUT_ENABLED`). The corrected unlimited $1/month
plan ID must be verified in env and checkout flipped only while Mikki is
watching; this branch does not flip it.

## Coordinator deploy sequence

1. Create the 14-day monthly PayPal plan; wire the new ID (follow-up commit).
2. Apply `20261214230000_ifund_tier_access_14day_trial.sql`.
3. Deploy payments worker, ledger Edge Function, main worker, and Pages in
   one coordinated window.
4. Verify readiness stamps monthly active only under the exact 14-day
   contract; annual/one-time still open.
5. Signed-out /plans: Free, Premium, $1 email add-on only — no legacy
   tiers; 14-day/card-saved, 7%/3% fee, editorial copy present.
6. Signed-in checks with saved login, no purchase: free account (referral
   code, editorial ineligible, 7% display, auto-post queues); trial/paid
   account if legitimately available (fee 3%, editorial submit, auto-post
   eligibility); admin editorial pick/end incl. grandfathered row for any
   pre-existing editorial placement; Discover editorial picks label.
7. Email add-on checkout flip only when Mikki is watching and env verified.
8. Terms/legal update for trial/no-grace/3% fee (frozen in this branch).

Rollback: monthly enrollment fails closed on any plan-contract mismatch;
provisional browser claims revoke on reconciliation failure; annual and
one-time continue independently.
