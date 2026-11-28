-- Stage the owner-supplied PayPal Basic Annual plan at $49.99/yr.
-- Owner decision 2026-11-28: Basic annual reprices from $115.00/yr to
-- $49.99/yr (4999 cents). The PayPal plan already exists live and verified:
-- P-77828359FT9590437NMFTFLI, "Interplanetary Fund Basic Annual", $49.99/yr,
-- status On, under product "Interplanetary Fund Premium" (subscription-002).
-- The button-factory SDK proves only that an ID was supplied, NOT its price,
-- merchant, current status, webhook support, or entitlement integration.
-- Keep enrollment disabled until provider checks and signed ledger verification.
-- This migration stages the catalog row only: active stays false and
-- verified_at stays null until subscription_plan_readiness verifies the live
-- PayPal plan and webhook, exactly as monthly was staged then verified.
-- NOTE: unlike the monthly staging migration, this does NOT gate on
-- ifund_agent_trial_control.paid_enrollment_ready=false. Monthly enrollment
-- is live now, so that hold no longer reflects the enrollment state; annual
-- staging must not be blocked by the monthly enrollment flag.
do $ifund_annual_plan_stage$
declare
 v_plan public.ifund_subscription_plans%rowtype;
begin
 select * into v_plan
 from public.ifund_subscription_plans
 where tier='basic' and interval='annual'
 for update;
 if not found then
   raise exception 'Basic annual catalog missing; stop subscription annual mapping';
 end if;
 if v_plan.active or v_plan.verified_at is not null or
    v_plan.webhook_verified_at is not null then
   raise exception 'Provider-verified or active catalog cannot be silently changed';
 end if;
 -- Idempotent re-run: a staged row already carries the new plan and price.
 -- This check must precede the $115.00 guard, which would otherwise reject
 -- the already-staged 4999-cent row.
 if v_plan.paypal_plan_id='P-77828359FT9590437NMFTFLI' then
   if v_plan.amount_cents=4999 and v_plan.paypal_product_id='subscription-002' then
     return;
   end if;
   raise exception 'Partially staged Basic annual plan requires reconciliation';
 end if;
 if v_plan.amount_cents<>11500 or v_plan.currency<>'USD' then
   raise exception 'Expected inactive $115.00 USD Basic annual plan; stop';
 end if;
 if exists(select 1 from public.ifund_subscription_intents
   where tier='basic' and interval='annual') then
   raise exception 'Existing Basic annual subscription intents require reconciliation';
 end if;
 if exists(select 1 from public.ifund_subscription_plan_mapping
   where tier='basic' and interval='annual' and verified_at is not null) then
   raise exception 'Existing verified Basic annual provider mapping requires reconciliation';
 end if;
 if v_plan.paypal_plan_id is not null then
   raise exception 'Unexpected prior PayPal plan mapping; stop';
 end if;
 update public.ifund_subscription_plans
 set amount_cents=4999,
     paypal_plan_id='P-77828359FT9590437NMFTFLI',
     paypal_product_id='subscription-002',
     paypal_webhook_id=null,
     webhook_verified_at=null,
     verified_at=null,
     active=false,
     catalog_version='2026-11-28-annual-4999-awaiting-provider-verification',
     updated_at=statement_timestamp()
 where id=v_plan.id
   and active=false and verified_at is null
   and amount_cents=11500
   and paypal_plan_id is null;
 if not found then
   raise exception 'Concurrent catalog modification; no change';
 end if;
end $ifund_annual_plan_stage$;
