-- Monthly Basic plan replacement (owner directive 2026-12-13: trial for
-- any user, no setup fee). Dashboard-verified 2026-12-13: the previous
-- monthly plan P-8RG59105D5286480MNMBOKJA carries a $0.49 setup fee (trial $0
-- 1 day x1, then $4.99/mo, zero subscribers, left On in PayPal untouched).
-- Replacement P-6PL39489G7497582WNMPTOAQ: setup fee $0.00, trial $0 1 day x1,
-- $4.99/mo unlimited, no tax, On, Fixed pricing, product subscription-002.
-- This migration swaps the catalog row to the replacement (readiness
-- re-verifies and stamps active/verified; until then the row stays
-- inactive/unverified, fail-closed) and recreates the two entitlement
-- guards that pin the monthly plan ID, byte-identical except the ID:
-- sync_verified_premium_entitlement (from 20261213020000) and
-- ifund_premium_ai_paid_payment_id (from 20261128180200). Historical
-- migrations are not edited. Idempotent: guarded catalog update,
-- create-or-replace functions, drop-trigger-if-exists.

BEGIN;

alter table public.ifund_subscription_plans
  add column if not exists webhook_verified_at timestamptz;
alter table public.ifund_subscription_intents
  add column if not exists trial_end timestamptz;

update public.ifund_subscription_plans
set paypal_plan_id='P-6PL39489G7497582WNMPTOAQ',
    paypal_product_id='subscription-002',
    active=false,
    verified_at=null,
    webhook_verified_at=null,
    catalog_version='2026-12-13-basic-monthly-awaiting-provider-verification',
    updated_at=statement_timestamp()
where tier='basic' and interval='monthly'
  and amount_cents=499 and currency='USD'
  and paypal_plan_id in ('P-8RG59105D5286480MNMBOKJA','P-6PL39489G7497582WNMPTOAQ');

create or replace function public.ifund_premium_ai_paid_payment_id()
returns uuid language plpgsql stable security definer
set search_path='' set row_security='off'
as $body$
declare
 v_owner uuid:=auth.uid();
 v_ent jsonb;
 v_payment uuid;
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
  or not coalesce(public.ifund_current_account_is_active(),false)
  or not coalesce(public.ifund_current_user_has_current_terms(),false) then
   return null;
 end if;
 v_ent:=ifund_story_runtime.subscription();
 if v_ent->>'status'<>'active' or coalesce((v_ent->>'admin_granted')::boolean,false)
    or v_ent->>'tier'<>'basic' then return null; end if;
 select l.id into v_payment
 from public.ifund_subscription_intents i
 join public.ifund_subscription_ledger l
   on l.intent_id=i.id and l.member_id=i.member_id
 where i.member_id=v_owner and i.tier='basic'
   and i.status='active'
   and i.currency='USD'
   and l.entry_type='payment'
   and l.currency='USD' and l.environment='live'
   and nullif(l.provider_resource_id,'') is not null
   and l.provider_occurred_at<=statement_timestamp()
   and (
     (i.interval='monthly' and i.amount_cents=499
      and i.paypal_plan_id='P-6PL39489G7497582WNMPTOAQ'
      and l.amount_cents=499
      and l.provider_occurred_at+interval '1 month'>statement_timestamp())
     or
     (i.interval='annual' and i.amount_cents=4999
      and i.paypal_plan_id='P-77828359FT9590437NMFTFLI'
      and l.amount_cents=4999
      and l.provider_occurred_at+interval '1 year'>statement_timestamp())
   )
   and not exists (
     select 1 from public.ifund_subscription_ledger r
     where r.intent_id=l.intent_id and r.entry_type in ('refund','reversal')
       and r.parent_provider_resource_id=l.provider_resource_id
   )
 order by l.provider_occurred_at desc,l.id desc limit 1;
 return v_payment;
end $body$;
revoke all on function public.ifund_premium_ai_paid_payment_id() from public,anon,authenticated;
grant execute on function public.ifund_premium_ai_paid_payment_id() to authenticated;


create or replace function ifund_subscription_runtime.sync_verified_premium_entitlement()
returns trigger language plpgsql security definer
set search_path='' set row_security='off'
as $body$
declare
 v_payment public.ifund_subscription_ledger%rowtype;
 v_until timestamptz;
 v_control record;
begin
 -- Trigger runs as its security-definer owner; caller authorization is enforced
 -- by the intent table's write grants and signed service-role ledger, below.
 select enabled,contract_version,verified_merchant_id into v_control
   from ifund_subscription_runtime.control where singleton;
 if not found or v_control.enabled is not true or v_control.contract_version<>1
   or nullif(v_control.verified_merchant_id,'') is null then
   raise exception 'Verified atomic merchant control required' using errcode='55000';
 end if;
 -- Only the owner-authorized, verified Basic contracts are eligible:
 -- $4.99/mo monthly or $49.99/yr annual. Never rewrite other plan entitlements.
 if NEW.tier<>'basic' or NEW.currency<>'USD' or NEW.paypal_subscription_id is null
    or not (
      (NEW.interval='monthly' and NEW.amount_cents=499
       and NEW.paypal_plan_id='P-6PL39489G7497582WNMPTOAQ')
      or
      (NEW.interval='annual' and NEW.amount_cents=4999
       and NEW.paypal_plan_id='P-77828359FT9590437NMFTFLI')
    ) then return NEW; end if;

 if NEW.status='active' and NEW.last_payment_at is not null then
  select l.* into v_payment from public.ifund_subscription_ledger l
   where l.intent_id=NEW.id and l.member_id=NEW.member_id
     and l.paypal_subscription_id=NEW.paypal_subscription_id
     and l.entry_type='payment' and l.amount_cents=NEW.amount_cents
     and l.currency='USD' and l.environment='live'
     and l.provider_merchant_id=v_control.verified_merchant_id
     and nullif(l.provider_resource_id,'') is not null
     and l.provider_occurred_at=NEW.last_payment_at
     and not exists(select 1 from public.ifund_subscription_ledger r
       where r.intent_id=l.intent_id and r.entry_type in ('refund','reversal')
         and r.parent_provider_resource_id=l.provider_resource_id)
   order by l.provider_occurred_at desc,l.id desc limit 1;
  if not found then
    raise exception 'No independently verified current recurring payment'
       using errcode='55000';
  end if;
  -- Annual entitlement runs a full year from the verified payment; monthly
  -- runs one month. The verified payment, not a calendar date, anchors it.
  if NEW.interval='annual' then
    v_until:=v_payment.provider_occurred_at+interval '1 year';
  else
    v_until:=v_payment.provider_occurred_at+interval '1 month';
  end if;
  if v_until<=statement_timestamp() then
    raise exception 'Expired payment cannot mint Premium entitlement'
       using errcode='55000';
  end if;
  insert into ifund_access.member_entitlements(
      owner_id,tier,status,trial_started_at,trial_end,day_pass_expires_at,
      verified_at,valid_until,provider,receipt_id)
  values(NEW.member_id,'basic','active',null,null,null,
      v_payment.provider_occurred_at,v_until,'paypal',NEW.paypal_subscription_id)
  on conflict(owner_id) do update set
      tier='basic',status='active',trial_started_at=null,trial_end=null,
      day_pass_expires_at=null,
      verified_at=excluded.verified_at,valid_until=excluded.valid_until,
      provider='paypal',receipt_id=excluded.receipt_id
  where ifund_access.member_entitlements.provider='paypal';
 elsif NEW.status='trialing' and NEW.trial_end is not null
    and NEW.trial_end>statement_timestamp() then
  -- Trial entitlement only: never downgrade an existing paid active row,
  -- and never satisfy paid-only gates (the campaign-email add-on requires
  -- status='active'). Cancel/suspend below revokes trialing rows too.
  insert into ifund_access.member_entitlements(
      owner_id,tier,status,trial_started_at,trial_end,day_pass_expires_at,
      verified_at,valid_until,provider,receipt_id)
  values(NEW.member_id,'basic','trialing',statement_timestamp(),NEW.trial_end,null,
      statement_timestamp(),NEW.trial_end,'paypal',NEW.paypal_subscription_id)
  on conflict(owner_id) do update set
      tier='basic',status='trialing',
      trial_started_at=excluded.trial_started_at,trial_end=excluded.trial_end,
      day_pass_expires_at=null,
      verified_at=excluded.verified_at,valid_until=excluded.valid_until,
      provider='paypal',receipt_id=excluded.receipt_id
  where ifund_access.member_entitlements.provider='paypal'
    and ifund_access.member_entitlements.status<>'active';
 elsif NEW.status in ('canceled','past_due') then
   update ifund_access.member_entitlements
     set status='cancelled',valid_until=greatest(
       verified_at+interval '1 microsecond',statement_timestamp())
    where owner_id=NEW.member_id
      and provider='paypal' and receipt_id=NEW.paypal_subscription_id
      and status in ('active','trialing');
 end if;
 return NEW;
end $body$;

drop trigger if exists ifund_sync_premium_entitlement on public.ifund_subscription_intents;
create trigger ifund_sync_premium_entitlement
 after update of status,last_payment_at,last_reversal_at,trial_end on public.ifund_subscription_intents
 for each row
 when (old.status is distinct from new.status
   or old.last_payment_at is distinct from new.last_payment_at
   or old.last_reversal_at is distinct from new.last_reversal_at
   or old.trial_end is distinct from new.trial_end)
 execute function ifund_subscription_runtime.sync_verified_premium_entitlement();

revoke all on function ifund_subscription_runtime.sync_verified_premium_entitlement()
 from public,anon,authenticated;

COMMIT;
