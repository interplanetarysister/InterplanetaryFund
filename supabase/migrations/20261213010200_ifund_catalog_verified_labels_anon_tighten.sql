-- Catalog label repair + anonymous catalog exposure tightening
-- (owner directive 2026-12-13: activate/verify all features).
--
-- Label repair: the two Basic rows were staged with
-- catalog_version='...-awaiting-provider-verification'
-- (20261122130000 monthly, 20261128180000 annual) and the readiness flow
-- (subscription_plan_readiness in the payment-ledger Edge Function) sets
-- active/verified_at/webhook_verified_at without ever relabeling, so
-- provider-verified live rows still read as awaiting verification. This
-- migration relabels ONLY rows that are already active and verified and
-- whose plan ID and amount exactly match the known provider-verified
-- Basic contracts; it invents no plan IDs and activates nothing. A row
-- that is not yet verified keeps its awaiting label, honestly.
--
-- Exposure tightening: 20261112150500 granted table-wide SELECT to anon
-- and authenticated with a using(true) policy, exposing paypal_plan_id,
-- paypal_product_id, paypal_webhook_id and every inactive tier's pricing
-- to anyone. Traced consumers (2026-12-13): the public plans API
-- (/api/payments/subscriptions/plans in workers/ifund-payments) reads the
-- catalog through the payment-ledger Edge Function with the service role
-- and republishes only tier/interval/amount/currency/available/verified;
-- no web, mobile or Worker code selects this table directly as anon or
-- authenticated. So anon/authenticated keep only a public price list:
-- column-scoped SELECT on (tier, interval, amount_cents, currency,
-- active, verified_at) and a policy limited to active rows. Provider IDs
-- and inactive pricing are no longer readable without the service role.
-- Service-role grants are untouched.
-- Idempotent: guarded updates, drop-policy-if-exists, repeatable
-- revoke/grant; safe to re-run.

update public.ifund_subscription_plans
set catalog_version='2026-11-22-subscription-002-provider-verified',
    updated_at=statement_timestamp()
where tier='basic' and interval='monthly'
  and amount_cents=499 and currency='USD'
  and paypal_plan_id='P-8RG59105D5286480MNMBOKJA'
  and active=true and verified_at is not null
  and catalog_version is distinct from '2026-11-22-subscription-002-provider-verified';

update public.ifund_subscription_plans
set catalog_version='2026-11-28-annual-4999-provider-verified',
    updated_at=statement_timestamp()
where tier='basic' and interval='annual'
  and amount_cents=4999 and currency='USD'
  and paypal_plan_id='P-77828359FT9590437NMFTFLI'
  and active=true and verified_at is not null
  and catalog_version is distinct from '2026-11-28-annual-4999-provider-verified';

revoke select on public.ifund_subscription_plans from anon, authenticated;
grant select (tier, interval, amount_cents, currency, active, verified_at)
  on public.ifund_subscription_plans to anon, authenticated;

drop policy if exists ifund_subscription_plans_public_read
  on public.ifund_subscription_plans;
create policy ifund_subscription_plans_public_read
on public.ifund_subscription_plans for select
to anon, authenticated
using (active is true);
