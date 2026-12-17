> **Historical (2026-12-15).** Terms have since moved to v6 (`2026-12-17-v6`); current state: [CURRENT_STATE_20261217.md](CURRENT_STATE_20261217.md). Tier prices/fees below remain current; Terms v5 references below are superseded by v6.

# Tier-final: Free / Premium / Unlimited (2026-12-15)

Mikki delegated finalization 2026-12-14 17:32 PST (tier plan §12) and
approved building all worktrees 2026-12-15. This branch cherry-picks the
14-day-trial tier work (372d3c49b) and adds Unlimited, Terms v5, and the
member mailbox. `IFUND_PAYOUT_EXECUTION_ENABLED` untouched. No payment,
no DNS/hosting/Git-trigger change was made building this branch.

| Tier | Price | Withdrawal fee | AI creations | Questions | Unlocks |
|---|---|---|---|---|---|
| Free | $0 | 7% | 15 / rolling 7 days | 20/day | Create/publish/share/donate/withdraw, manual posting |
| Premium | $4.99/mo · $49.99/yr · $4.99 once | 3% | 50/mo | unlimited | Editorial featuring, auto-post gate, marketing visuals, +$1/mo email add-on |
| Unlimited | $9.99/mo · $99.99/yr | 1% | unlimited, 200/day fair use | unlimited | Everything Premium + inbox included + editorial priority |

Legacy Outreach/Professional/Enterprise/Nonprofit are retired: inactive
catalog rows, hidden from every catalog surface, never enrollable.
`public.ifund_resolve_access()` returns tier `free|premium|unlimited`,
trial, email add-on/included, AI allowance + fair-use ceiling, question
cap, withdrawal fee rate, and feature gates; every server gate reads it
(or the entitlement rows behind it). Referrals stay uncapped (+1 day
unlimited AI each). No grace: a failed charge ends paid access at once,
data kept. Planets unchanged: $1, lifetime points/status, never cash.

## Enrollment safety (the critical mechanism)

The 14-day Premium plan and both Unlimited plans **do not exist yet**.
Deploying this branch cannot break current enrollment:

- The payments worker registry defaults Premium monthly to the **current
  purchasable plan** `P-6PL39489G7497582WNMPTOAQ` (1-day $0 trial) and
  annual to `P-77828359FT9590437NMFTFLI`. The monthly contract requires
  exactly the registered trial length (1 day today).
- Setting `IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID` to a real, well-formed
  plan ID switches the monthly contract to require the 14-day trial. The
  readiness writer verifies the exact contract at PayPal and stamps the
  catalog row (the ledger allows that one provider-verified plan
  replacement); enrollment then uses the new plan. Absent/malformed env
  = current plan stays purchasable. **Do not deactivate the current plan
  in PayPal until the flip verifies**; existing subscribers keep
  renewing on it (entitlement sync pins it).
- Unlimited enters the registry only when
  `IFUND_UNLIMITED_MONTHLY_PLAN_ID` / `IFUND_UNLIMITED_ANNUAL_PLAN_ID`
  are set, and enrolls only after the exact-contract stamp activates its
  catalog row (inserted inactive, no plan ID). Until then /plans and
  /subscriptions show Unlimited as "Not yet available", never buyable,
  and `subscription_begin` hard-rejects it.
- Trial copy everywhere is derived from the verified catalog stamp
  (1 day today, 14 after the flip) — the site never promises 14 days
  before that plan is purchasable. The browser-claim provisional grant
  likewise follows the stamp, with mandatory reconciliation/revoke.

## PayPal plans (created + read back ACTIVE 2026-12-15 19:12 PST)

- Premium Monthly 14-day: `P-2GU736645U493611TNMRACPQ` → `IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID`
- Unlimited Monthly $9.99: `P-1EE791775L017063DNMRACYQ` → `IFUND_UNLIMITED_MONTHLY_PLAN_ID`
- Unlimited Annual $99.99: `P-9MV761395R1948548NMRADFQ` → `IFUND_UNLIMITED_ANNUAL_PLAN_ID`
- Existing annual (unchanged): `P-77828359FT9590437NMFTFLI`; existing 1-day monthly (unchanged until flip verifies): `P-6PL39489G7497582WNMPTOAQ`
- Email add-on `P-35M101722A9995459NMPT5OA` verified ACTIVE $1/mo; checkout stays fail-closed (outbound sending unverified).
- Setup-fee-failure-action not exposed in PayPal UI; no setup fee, acceptable.
- Flip only after exact-contract provider-readiness + catalog stamp; unset env to roll back to the 1-day plan.

## PayPal plan specs used

Create under the existing product **Interplanetary Fund Premium** (the
product of the current monthly plan; read its `product_id` from that
plan). All USD, status ACTIVE, setup fee $0, taxes 0% not inclusive,
`auto_bill_outstanding: true`, `setup_fee_failure_action: CONTINUE`,
`payment_failure_threshold: 0`. Script:
`scripts/create-paypal-tier-plans.mjs` (dry-run default; `--apply` with
coordinator credentials, or create in the dashboard with these terms).

1. **Premium monthly (14-day)** — name `Interplanetary Fund Premium Monthly`
   - Cycle 1: TRIAL, DAY × 14, total_cycles 1, fixed price $0
   - Cycle 2: REGULAR, MONTH × 1, total_cycles 0 (unlimited), $4.99
   - Then set `IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID=<new id>`
2. **Unlimited monthly** — name `Interplanetary Fund Unlimited Monthly`
   - One cycle: REGULAR, MONTH × 1, total_cycles 0, $9.99, no trial
   - Then set `IFUND_UNLIMITED_MONTHLY_PLAN_ID=<new id>`
3. **Unlimited annual** — name `Interplanetary Fund Unlimited Annual`
   - One cycle: REGULAR, YEAR × 1, total_cycles 0, $99.99, no trial
   - Then set `IFUND_UNLIMITED_ANNUAL_PLAN_ID=<new id>`

After each env set: hit provider-readiness, confirm the plan-ready flags
and catalog stamp, confirm /plans availability flips, and only then
announce. A wrong-terms plan fails the exact contract and stays closed.

## Email add-on flip (fail-closed until verified)

Plan `P-35M101722A9995459NMPT5OA` ($1/month unlimited) is registered.
Checkout stays closed until ALL of these are verified while Mikki is
watching: (1) the plan at PayPal is ACTIVE with exactly one REGULAR
MONTH × 1 cycle at $1.00 USD, total_cycles 0, setup fee $0/absent;
(2) email-addon worker env `IFUND_EMAIL_ADDON_PLAN_ID=P-35M101722A9995459NMPT5OA`,
`IFUND_EMAIL_ADDON_WEBHOOK_ID` set to a webhook subscribed to the
subscription sale/failure/cancel events, `IFUND_PAYPAL_MODE=live`;
(3) DB `campaign_email_billing_plan` row enabled with that plan ID and
provider/webhook verified stamps; (4) inbound routing for a test alias
verified end-to-end (mail lands in the member inbox); (5) only then set
`IFUND_EMAIL_ADDON_CHECKOUT_ENABLED=enabled`. Member read/reply/compose
is built (Mail page; compose queues to `ifund_member_mail_outbox`), but
**outbound sending has no verified provider yet**: queued messages are
honestly shown as not sent, and checkout should not flip until sending
is verified or Mikki explicitly accepts receive+queue first. Unlimited
inbox inclusion needs the same routing attestation per alias
(`ifund_campaign_email_options.routing_verified_at`).

## Terms v5

`TERMS_VERSION` 2026-11-10-v4 → **2026-12-15-v5**: fees 7/3/1, trial
with card saved + no grace, referrals, planets points-never-cash,
sole-proprietorship operator, donations not tax-deductible, inbox terms.
Migration adds v5 to the accepted set; `has_current_terms` accepts v4 or
v5 during transition; the MemberAccess gate requires v5 acceptance.
Follow-up after the re-acceptance window: drop v4 from has_current_terms.

## Apply / deploy order (coordinator)

1. Apply `20261214230000_ifund_tier_access_14day_trial.sql`, then
   `20261215020000_ifund_tier_final_unlimited_terms_inbox.sql`
   (both additive/idempotent; neither deactivates a purchasable row).
2. Deploy payments worker, ledger Edge Function, main worker, Pages in
   one window (Terms v5 + catalog copy move together).
3. Verify: current monthly still enrollable with honest 1-day trial
   copy; annual + one-time open; Unlimited visible but not buyable;
   legacy tiers absent; signed-in free/trial/paid resolve_access and
   fee displays (7/3/1); editorial submit/pick; Mail mailbox section
   fail-closed for non-members.
4. Create the three PayPal plans above, set env vars, verify stamps and
   14-day/Unlimited enrollment opens; then retire the old monthly plan
   for new subscriptions in PayPal (existing subscribers untouched).
5. Email flip only per the checklist above, while Mikki is watching.

Rollback: unset the new env vars — monthly falls back to the current
plan contract, Unlimited closes; catalog rows stamped for replacement
plans must be re-stamped by readiness against the restored registry.
