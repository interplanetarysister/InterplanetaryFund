-- Tier-final (Mikki delegated finalization 2026-12-14 17:32 PST, plan §12;
-- approved to build 2026-12-15): three tiers only.
--   Free      $0                         7% withdrawal, 15 AI / rolling 7d
--   Premium   $4.99/mo $49.99/yr $4.99x  3% withdrawal, 50 AI/mo,
--             14-day card-saved trial (once replacement plan is flipped),
--             editorial featuring, auto-post gate, +$1/mo email add-on
--   Unlimited $9.99/mo $99.99/yr         1% withdrawal, unlimited AI with
--             disclosed fair-use ceiling of 200 creations/day, inbox
--             included, editorial priority
-- Legacy outreach/professional/enterprise/nonprofit: retired, inactive,
-- hidden from catalog surfaces; existing paid rows keep Premium-level fee.
--
-- ENROLLMENT SAFETY: this migration never deactivates or reprices a
-- purchasable row. Unlimited catalog rows are inserted INACTIVE with no
-- PayPal plan ID: they cannot enroll until the plans exist at PayPal, the
-- IDs are configured in the payments worker env, and the exact-contract
-- readiness stamp activates the row. The current Premium monthly plan
-- (1-day trial) likewise stays purchasable until the replacement 14-day
-- plan is configured and provider-verified; the stamp then swaps the
-- catalog plan ID and the browser-claim trial length follows the stamp.
--
-- Terms bump 2026-11-10-v4 -> 2026-12-15-v5: the frontend gate requires
-- v5 acceptance; has_current_terms accepts v4 or v5 during the transition
-- so nobody is locked out mid-deploy (drop v4 in a follow-up after the
-- re-acceptance window). IFUND_PAYOUT_EXECUTION_ENABLED untouched. No
-- live charge, no DNS/hosting change. Apply AFTER
-- 20261214230000_ifund_tier_access_14day_trial.sql, in the same window as
-- the payments worker + ledger + Pages deploy.

BEGIN;

-- ------------------------------------------------------------ tier checks
-- Widen tier domains to include 'unlimited' (drop whatever check currently
-- constrains the tier column on each table, then add the final domain).
do $$
declare r record;
begin
  for r in
    select conrelid::regclass::text as tbl, conname
    from pg_constraint
    where contype='c'
      and conrelid in ('public.ifund_subscription_plans'::regclass,
                       'public.ifund_subscription_intents'::regclass,
                       'ifund_access.member_entitlements'::regclass)
      and pg_get_constraintdef(oid) ilike '%tier%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;
alter table public.ifund_subscription_plans
  add constraint ifund_subscription_plans_tier_check
  check (tier in ('basic','unlimited','outreach','professional','enterprise','nonprofit'));
alter table public.ifund_subscription_intents
  add constraint ifund_subscription_intents_tier_check
  check (tier in ('basic','unlimited','outreach','professional','enterprise','nonprofit'));
alter table ifund_access.member_entitlements
  add constraint member_entitlements_tier_check
  check (tier in ('free','basic','unlimited','outreach','nonprofit','professional','enterprise'));

-- Unlimited catalog rows: inactive, no plan ID, fail closed until the
-- PayPal plans exist and are provider-verified (see header).
insert into public.ifund_subscription_plans
  (tier,interval,amount_cents,currency,catalog_version,paypal_plan_id,active)
select 'unlimited','monthly',999,'USD','2026-12-15-unlimited-awaiting-provider-plan',null,false
where not exists (select 1 from public.ifund_subscription_plans
                  where tier='unlimited' and interval='monthly');
insert into public.ifund_subscription_plans
  (tier,interval,amount_cents,currency,catalog_version,paypal_plan_id,active)
select 'unlimited','annual',9999,'USD','2026-12-15-unlimited-awaiting-provider-plan',null,false
where not exists (select 1 from public.ifund_subscription_plans
                  where tier='unlimited' and interval='annual');

-- Legacy tiers retired: never purchasable again (rows kept for history).
update public.ifund_subscription_plans
set active=false, updated_at=statement_timestamp()
where tier in ('outreach','professional','enterprise','nonprofit') and active;

-- Withdrawal fee columns accept the Unlimited 1% rate.
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where contype='c' and conrelid='ifund_finance.withdrawal'::regclass
      and pg_get_constraintdef(oid) ilike '%platform_fee%'
  loop
    execute format('alter table ifund_finance.withdrawal drop constraint %I', r.conname);
  end loop;
end $$;
alter table ifund_finance.withdrawal
  add constraint withdrawal_platform_fee_rate_bps_check
    check (platform_fee_rate_bps is null or platform_fee_rate_bps in (100,300,700)),
  add constraint withdrawal_platform_fee_tier_check
    check (platform_fee_tier is null or platform_fee_tier in ('free','premium','unlimited'));

-- Included-inbox routing attestation for Unlimited (no add-on billing row).
alter table public.ifund_campaign_email_options
  add column if not exists routing_verified_at timestamptz;

-- ------------------------------------------------------------- Terms v5
do $$
begin
  if exists (select 1 from pg_constraint
             where conname='ifund_legal_acceptances_terms_version_check') then
    alter table public.ifund_legal_acceptances
      drop constraint ifund_legal_acceptances_terms_version_check;
  end if;
  alter table public.ifund_legal_acceptances
    add constraint ifund_legal_acceptances_terms_version_check
    check (terms_version in ('2026-10-13-v3','2026-11-10-v4','2026-12-15-v5'));
exception when undefined_table then null;
end $$;
create or replace function public.ifund_current_user_has_current_terms()
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.ifund_legal_acceptances as la
    where la.owner_id = (select auth.uid())
      and la.terms_version in ('2026-11-10-v4','2026-12-15-v5')
      and la.explicit_consent is true
      and la.accepted_at is not null
  );
$$;

-- Community eligibility gate hard-coded v4; accept v4 or v5 in transition.
-- Guarded so partial-schema test fixtures without the community stack skip
-- it; production has verified_email_creator and gets the redefinition.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
             where n.nspname='ifund_private' and p.proname='verified_email_creator') then
    execute $sql$
      create or replace function public.ifund_eligible_community_member(p_user uuid)
      returns boolean language sql stable security invoker set search_path = ''
      as $fn$
        select p_user = auth.uid()
          and ifund_private.verified_email_creator()
          and exists (select 1 from public.ifund_profiles p
                      where p.id=p_user and p.account_status='active'
                        and p.account_deletion_pending=false)
          and exists (select 1 from public.ifund_legal_acceptances l
                      where l.owner_id=p_user and l.explicit_consent=true
                        and l.terms_version in ('2026-11-10-v4','2026-12-15-v5'))
      $fn$;
      revoke all on function public.ifund_eligible_community_member(uuid) from public;
      grant execute on function public.ifund_eligible_community_member(uuid) to authenticated;
    $sql$;
  end if;
end $$;

-- ------------------------------------------------------- fee rate helper
-- Unlimited (paid) 1%; Premium (paid, trialing, day pass, legacy paid,
-- grandfathered referral trial, verified admin) 3%; everyone else 7%.
create or replace function public.ifund_withdrawal_fee_rate_bps(p_owner uuid)
returns integer language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
begin
  if p_owner is null then return 700; end if;
  if exists (
    select 1 from ifund_access.member_entitlements e
    where e.owner_id=p_owner and e.verified_at<=now() and e.valid_until>now()
      and e.status='active' and e.tier='unlimited'
  ) then return 100; end if;
  if exists (
    select 1 from ifund_access.member_entitlements e
    where e.owner_id=p_owner and e.verified_at<=now() and e.valid_until>now()
      and (e.status='active'
        or (e.status='trialing' and e.trial_end>now())
        or e.day_pass_expires_at>now())
      and e.tier in ('basic','outreach','professional','enterprise','nonprofit')
  ) then return 300; end if;
  if exists (
    select 1 from public.ifund_referral_trial_accounts t
    join public.ifund_agent_trial_control c on c.singleton=true and c.enabled=true
    where t.owner_id=p_owner and t.trial_started_at is not null
      and t.trial_expires_at>now()
  ) then return 300; end if;
  if exists (
    select 1 from auth.users u
    where u.id=p_owner and coalesce(u.raw_app_meta_data->>'role','') in ('admin','super_admin')
  ) then return 300; end if;
  return 700;
end $fn$;
revoke all on function public.ifund_withdrawal_fee_rate_bps(uuid) from public,anon,authenticated;

-- -------------------------------------------------- story subscription()
-- Same as 20261127233000 plus the unlimited level (5).
create or replace function ifund_story_runtime.subscription() returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare
 v_uid uuid:=auth.uid();
 v_entitlement ifund_access.member_entitlements%rowtype;
 v_tier text:='free'; v_status text:='inactive'; v_level integer:=0;
begin
 if v_uid is null or not exists(
  select 1 from auth.users u join public.ifund_profiles p on p.id=u.id
  where u.id=v_uid
  and p.account_status='active' and p.account_deletion_pending is false
 ) then raise exception 'Member access required' using errcode='42501'; end if;
 if public.ifund_current_user_is_verified_admin() is true then
  return jsonb_build_object('tier','enterprise','level',4,'status','active','active',true,'admin_granted',true);
 end if;
 select * into v_entitlement from ifund_access.member_entitlements
 where owner_id=v_uid and verified_at<=now() and valid_until>now();
 if found then
  if v_entitlement.status='active' or
      (v_entitlement.status='trialing' and v_entitlement.trial_end>now()) then
    v_tier:=v_entitlement.tier;v_status:=v_entitlement.status;
  elsif v_entitlement.day_pass_expires_at>now() then
    v_tier:='basic';v_status:='day_pass';
  end if;
 end if;
 if v_tier='free' and exists (
  select 1 from public.ifund_referral_trial_accounts t
  join public.ifund_agent_trial_control c on c.singleton=true and c.enabled=true
  where t.owner_id=v_uid and t.trial_started_at is not null
   and t.trial_expires_at>now()
 ) then v_tier:='basic';v_status:='trialing'; end if;
 v_level:=case v_tier when 'basic' then 1 when 'outreach' then 2
   when 'nonprofit' then 2 when 'professional' then 3
   when 'enterprise' then 4 when 'unlimited' then 5 else 0 end;
 return jsonb_build_object('tier',v_tier,'level',v_level,
   'status',v_status,'active',v_level>0,'admin_granted',false);
end $fn$;
revoke all on function ifund_story_runtime.subscription() from public,anon,authenticated;
grant execute on function ifund_story_runtime.subscription() to authenticated;

-- ------------------------------------------------------------ resolve_access
-- Single server-side resolver: tier free|premium|unlimited, trial, email
-- add-on/included inbox, AI allowance (incl. fair-use ceiling), question
-- cap, withdrawal fee rate, feature gates. Frontend only displays this.
create or replace function public.ifund_resolve_access()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid:=auth.uid();
  v_sub jsonb;
  v_ent ifund_access.member_entitlements%rowtype;
  v_admin boolean:=false;
  v_level integer:=0;
  v_status text:='inactive';
  v_paid boolean:=false;
  v_unlimited boolean:=false;
  v_trial_until timestamptz;
  v_trial_source text;
  v_provisional boolean:=false;
  v_unlimited_until timestamptz;
  v_email jsonb:=null;
  v_fee_bps integer;
  v_tier text;
begin
  if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.ifund_current_account_is_active(),false) then
    raise exception 'Verified member required' using errcode='42501';
  end if;
  v_sub:=ifund_story_runtime.subscription();
  v_admin:=coalesce((v_sub->>'admin_granted')::boolean,false);
  v_level:=coalesce((v_sub->>'level')::integer,0);
  v_status:=coalesce(v_sub->>'status','inactive');
  select * into v_ent from ifund_access.member_entitlements
   where owner_id=v_uid and verified_at<=now() and valid_until>now();
  -- Paid = verified active entitlement (not trial, not day pass). One-time
  -- Premium counts; admin does not substitute for paid gates that require
  -- a payment (email add-on), matching existing policy.
  v_paid:=found and v_ent.status='active'
    and v_ent.tier in ('basic','outreach','professional','enterprise','nonprofit');
  v_unlimited:=found and v_ent.status='active' and v_ent.tier='unlimited';
  v_tier:=case when v_unlimited or v_admin then 'unlimited'
               when v_paid or v_status='trialing' or v_level>=1 then 'premium'
               else 'free' end;
  if v_status='trialing' then
    if found and v_ent.status='trialing' and v_ent.trial_end>now() then
      v_trial_until:=v_ent.trial_end; v_trial_source:='paypal_subscription';
    else
      select t.trial_expires_at into v_trial_until
        from public.ifund_referral_trial_accounts t
       where t.owner_id=v_uid and t.trial_expires_at>now();
      if v_trial_until is not null then v_trial_source:='referral_grandfathered'; end if;
    end if;
  end if;
  begin
    select exists (
      select 1 from public.ifund_subscription_intents i
      where i.member_id=v_uid and i.status='trialing'
        and i.browser_claim_at is not null
        and i.browser_claim_reconciled_at is null
        and i.browser_claim_revoked_at is null
    ) into v_provisional;
  exception when others then v_provisional:=false;
  end;
  select t.unlimited_ai_until into v_unlimited_until
    from public.ifund_referral_trial_accounts t where t.owner_id=v_uid;
  begin
    v_email:=public.ifund_campaign_email_addon_status();
  exception when others then v_email:=null;
  end;
  v_fee_bps:=public.ifund_withdrawal_fee_rate_bps(v_uid);
  return jsonb_build_object(
    'tier', v_tier,
    'display_name', case v_tier when 'unlimited' then 'Unlimited'
                                when 'premium' then 'Premium' else 'Free' end,
    'internal_tier', coalesce(v_sub->>'tier','free'),
    'level', v_level,
    'status', v_status,
    'admin_granted', v_admin,
    'paid_premium', v_paid,
    'paid_unlimited', v_unlimited,
    'trial_until', v_trial_until,
    'trial_source', v_trial_source,
    'trial_provisional', v_provisional,
    'email_addon', coalesce((v_email->>'active')::boolean,false),
    'email_included', v_unlimited,
    'email_addon_eligible', coalesce((v_email->>'eligible')::boolean,false),
    'ai_allowance', case
      when v_admin or (v_unlimited_until is not null and v_unlimited_until>now())
        then jsonb_build_object('limit',null,'window','unlimited')
      when v_unlimited
        then jsonb_build_object('limit',null,'window','unlimited',
                                'fair_use_daily_ceiling',200)
      when v_paid then jsonb_build_object('limit',50,'window','monthly')
      else jsonb_build_object('limit',15,'window','rolling_7_day') end,
    'agent_question_cap', case
      when v_admin or v_paid or v_unlimited
        or (v_unlimited_until is not null and v_unlimited_until>now()) then null
      when v_level>=3 then 60 when v_level>=2 then 40 else 20 end,
    'referral_unlimited_ai_until',
      case when v_unlimited_until>now() then v_unlimited_until else null end,
    'withdrawal_fee_rate_bps', v_fee_bps,
    'features', jsonb_build_object(
      'create_campaign', true,
      'manual_posting', true,
      'auto_post', v_admin or v_paid or v_unlimited,
      'marketing_visuals', v_tier<>'free',
      'video_generation', v_tier<>'free',
      'editorial_featuring', v_admin or v_paid or v_unlimited,
      'editorial_priority', v_unlimited,
      'email_addon', coalesce((v_email->>'active')::boolean,false),
      'email_inbox', coalesce((v_email->>'active')::boolean,false)
    )
  );
end $fn$;
revoke all on function public.ifund_resolve_access() from public,anon,authenticated;
grant execute on function public.ifund_resolve_access() to authenticated;
comment on function public.ifund_resolve_access() is
 'Single tier resolver: free|premium|unlimited, trial, email add-on/included inbox, AI allowance + fair-use ceiling, question cap, withdrawal fee rate, feature gates.';

-- ------------------------------------------- entitlement sync (catalog-driven)
-- Same safeguards as 20261214230000, generalized: an intent syncs only if
-- it matches a pinned current Premium plan (existing subscribers keep
-- renewing after the catalog flips to the replacement plan) OR the exact
-- active, provider-verified catalog row for its tier/interval/amount/plan
-- (replacement Premium monthly, Unlimited). Entitlement tier = intent tier.
create or replace function ifund_subscription_runtime.sync_verified_premium_entitlement()
returns trigger language plpgsql security definer
set search_path='' set row_security='off'
as $body$
declare
 v_payment public.ifund_subscription_ledger%rowtype;
 v_until timestamptz;
 v_control record;
 v_known boolean;
begin
 select enabled,contract_version,verified_merchant_id into v_control
   from ifund_subscription_runtime.control where singleton;
 if not found or v_control.enabled is not true or v_control.contract_version<>1
   or nullif(v_control.verified_merchant_id,'') is null then
   raise exception 'Verified atomic merchant control required' using errcode='55000';
 end if;
 v_known:= NEW.currency='USD' and NEW.paypal_subscription_id is not null and (
   (NEW.tier='basic' and NEW.interval='monthly' and NEW.amount_cents=499
     and NEW.paypal_plan_id='P-6PL39489G7497582WNMPTOAQ')
   or (NEW.tier='basic' and NEW.interval='annual' and NEW.amount_cents=4999
     and NEW.paypal_plan_id='P-77828359FT9590437NMFTFLI')
   or exists (select 1 from public.ifund_subscription_plans p
     where p.tier=NEW.tier and p.interval=NEW.interval
       and p.amount_cents=NEW.amount_cents and p.currency='USD'
       and p.paypal_plan_id=NEW.paypal_plan_id
       and p.active and p.verified_at is not null
       and p.webhook_verified_at is not null
       and NEW.tier in ('basic','unlimited')
       and ((NEW.tier='basic' and NEW.interval='monthly' and NEW.amount_cents=499)
         or (NEW.tier='basic' and NEW.interval='annual' and NEW.amount_cents=4999)
         or (NEW.tier='unlimited' and NEW.interval='monthly' and NEW.amount_cents=999)
         or (NEW.tier='unlimited' and NEW.interval='annual' and NEW.amount_cents=9999)))
 );
 if not v_known then return NEW; end if;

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
  if NEW.interval='annual' then
    v_until:=v_payment.provider_occurred_at+interval '1 year';
  else
    v_until:=v_payment.provider_occurred_at+interval '1 month';
  end if;
  if v_until<=statement_timestamp() then
    raise exception 'Expired payment cannot mint entitlement'
       using errcode='55000';
  end if;
  insert into ifund_access.member_entitlements(
      owner_id,tier,status,trial_started_at,trial_end,day_pass_expires_at,
      verified_at,valid_until,provider,receipt_id)
  values(NEW.member_id,NEW.tier,'active',null,null,null,
      v_payment.provider_occurred_at,v_until,'paypal',NEW.paypal_subscription_id)
  on conflict(owner_id) do update set
      tier=excluded.tier,status='active',trial_started_at=null,trial_end=null,
      day_pass_expires_at=null,
      verified_at=excluded.verified_at,valid_until=excluded.valid_until,
      provider='paypal',receipt_id=excluded.receipt_id
  where ifund_access.member_entitlements.provider='paypal';
 elsif NEW.status='trialing' and NEW.tier='basic' and NEW.interval='monthly'
    and NEW.trial_end is not null and NEW.trial_end>statement_timestamp() then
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
 elsif NEW.status in ('pending','approval_pending','initiated') then
   update ifund_access.member_entitlements
     set status='cancelled',valid_until=greatest(
       verified_at+interval '1 microsecond',statement_timestamp())
    where owner_id=NEW.member_id
      and provider='paypal' and receipt_id=NEW.paypal_subscription_id
      and status='trialing';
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

-- ------------------------------------- browser claim follows catalog stamp
-- Provisional trial length = the verified catalog trial for Premium
-- monthly (1 day on the current plan, 14 after the replacement flip).
-- Missing/invalid stamp defaults to 1 day: never grant more than the
-- plan the member actually approved. Reconciliation stays mandatory.
create or replace function public.ifund_apply_browser_claim_grant(p_event jsonb)
returns jsonb language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  v_intent public.ifund_subscription_intents%rowtype;
  v_trial_end timestamptz;
  v_trial_days integer:=1;
begin
  if current_user <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not exists(select 1 from ifund_subscription_runtime.control where singleton and enabled
      and contract_version=1 and verified_merchant_id=p_event->>'merchant_id') then
    raise exception 'atomic subscription accounting not ready' using errcode='55000';
  end if;
  if jsonb_typeof(p_event)<>'object'
    or (p_event->>'subscription_id') !~ '^I-[A-Z0-9]{10,30}$' then
    raise exception 'invalid browser claim' using errcode='22023';
  end if;
  select * into v_intent from public.ifund_subscription_intents
    where id=(p_event->>'intent_id')::uuid for update;
  if not found or v_intent.member_id is distinct from (p_event->>'member_id')::uuid
    or v_intent.paypal_subscription_id is distinct from p_event->>'subscription_id'
    or v_intent.paypal_plan_id is distinct from p_event->>'plan_id'
    or v_intent.tier<>'basic' or v_intent.interval<>'monthly'
    or v_intent.amount_cents<>499 or v_intent.currency<>'USD' then
    raise exception 'browser claim identity mismatch' using errcode='22023';
  end if;
  if v_intent.browser_claim_at is not null
     and v_intent.browser_claim_revoked_at is null
     and v_intent.status in ('trialing','active') then
    return jsonb_build_object('ok',true,'granted',true,'duplicate',true,
      'status',v_intent.status,'trial_end',v_intent.trial_end,
      'reconciled',v_intent.browser_claim_reconciled_at is not null);
  end if;
  if v_intent.status not in ('initiated','approval_pending','pending')
     or v_intent.last_payment_at is not null
     or v_intent.created_at < now()-interval '30 days'
     or exists (select 1 from public.ifund_subscription_ledger p
                where p.intent_id=v_intent.id and p.entry_type='payment') then
    raise exception 'browser claim not eligible' using errcode='40901';
  end if;
  select case when p.trial_interval_unit='DAY'
              and p.trial_interval_count between 1 and 31
              and p.trial_total_cycles=1
              and p.paypal_plan_id=v_intent.paypal_plan_id
         then p.trial_interval_count else 1 end
    into v_trial_days
    from public.ifund_subscription_plans p
   where p.tier='basic' and p.interval='monthly';
  v_trial_days:=coalesce(v_trial_days,1);
  v_trial_end:=statement_timestamp()+make_interval(days=>v_trial_days);
  update public.ifund_subscription_intents
  set status='trialing', trial_end=v_trial_end,
      browser_claim_at=statement_timestamp(),
      browser_claim_reconciled_at=null, browser_claim_revoked_at=null,
      last_state_event_at=statement_timestamp(), last_state_event_rank=1,
      updated_at=now()
  where id=v_intent.id;
  return jsonb_build_object('ok',true,'granted',true,'duplicate',false,
    'status','trialing','trial_end',v_trial_end,'trial_days',v_trial_days,
    'reconciled',false);
end $$;
revoke all on function public.ifund_apply_browser_claim_grant(jsonb) from public,anon,authenticated;
grant execute on function public.ifund_apply_browser_claim_grant(jsonb) to service_role;

-- ------------------------------------------ paid AI payment resolver
-- Premium (recurring pinned/catalog + one-time) and Unlimited (catalog)
-- verified payments. Returns the payment anchoring AI allowance/questions.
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
    or v_ent->>'tier' not in ('basic','unlimited') then return null; end if;
 select l.id into v_payment
 from public.ifund_subscription_intents i
 join public.ifund_subscription_ledger l
   on l.intent_id=i.id and l.member_id=i.member_id
 where i.member_id=v_owner and i.tier=v_ent->>'tier'
   and i.status='active'
   and i.currency='USD'
   and l.entry_type='payment'
   and l.currency='USD' and l.environment='live'
   and l.amount_cents=i.amount_cents
   and nullif(l.provider_resource_id,'') is not null
   and l.provider_occurred_at<=statement_timestamp()
   and (
     (i.tier='basic' and i.interval='monthly' and i.amount_cents=499
      and i.paypal_plan_id='P-6PL39489G7497582WNMPTOAQ')
     or (i.tier='basic' and i.interval='annual' and i.amount_cents=4999
      and i.paypal_plan_id='P-77828359FT9590437NMFTFLI')
     or exists (select 1 from public.ifund_subscription_plans p
       where p.tier=i.tier and p.interval=i.interval
         and p.amount_cents=i.amount_cents and p.currency='USD'
         and p.paypal_plan_id=i.paypal_plan_id
         and p.active and p.verified_at is not null
         and p.webhook_verified_at is not null)
   )
   and ((i.interval='monthly'
         and l.provider_occurred_at+interval '1 month'>statement_timestamp())
     or (i.interval='annual'
         and l.provider_occurred_at+interval '1 year'>statement_timestamp()))
   and not exists (
     select 1 from public.ifund_subscription_ledger r
     where r.intent_id=l.intent_id and r.entry_type in ('refund','reversal')
       and r.parent_provider_resource_id=l.provider_resource_id
   )
 order by l.provider_occurred_at desc,l.id desc limit 1;
 if v_payment is not null then return v_payment; end if;
 if v_ent->>'tier'<>'basic' then return null; end if;
 select p.id into v_payment
 from public.ifund_premium_one_time_purchases p
 join ifund_access.member_entitlements e on e.owner_id=p.member_id
 where p.member_id=v_owner
   and p.amount_cents=499 and p.currency='USD' and p.environment='live'
   and p.status='captured'
   and p.paypal_capture_id is not null and nullif(p.provider_merchant_id,'') is not null
   and p.captured_at<=statement_timestamp() and p.valid_until>statement_timestamp()
   and e.status='active' and e.provider='paypal'
   and e.receipt_id=p.paypal_capture_id and e.valid_until>statement_timestamp()
 order by p.captured_at desc,p.id desc limit 1;
 return v_payment;
end $body$;
revoke all on function public.ifund_premium_ai_paid_payment_id() from public,anon,authenticated;
grant execute on function public.ifund_premium_ai_paid_payment_id() to authenticated;

-- ------------------------------------------ AI allowance: Unlimited fair use
-- Same as 20261214230000 plus: paid Unlimited draws unlimited creations
-- with a disclosed fair-use ceiling of 200/day (UTC), counted on the same
-- idempotent reservation rows. Premium stays 50/month, Free/trial 15/7d.
create or replace function public.ifund_ai_content_reserve(p_request_id uuid,p_kind text)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' set lock_timeout='4s'
as $body$
declare
 v_owner uuid:=auth.uid();
 v_ent jsonb;
 v_payment uuid;
 v_cycle_start timestamptz;
 v_used int;
 v_old public.ifund_paid_ai_generations%rowtype;
 v_unlimited_until timestamptz;
 v_unlimited boolean:=false;
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
  or p_request_id is null or p_kind is null
  or p_kind not in ('campaign_story','image','image_edit','video','audio','marketing')
  or not coalesce(public.ifund_current_user_has_current_terms(),false)
  or not coalesce(public.ifund_current_account_is_active(),false)
 then raise exception 'Active verified member and valid request required' using errcode='42501'; end if;
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 if coalesce((v_ent->>'admin_granted')::boolean,false) then
   return jsonb_build_object('allowed',true,'state','admin_exempt','limit',null);
 end if;
 select t.unlimited_ai_until into v_unlimited_until
   from public.ifund_referral_trial_accounts t where t.owner_id=v_owner;
 if v_unlimited_until is not null and v_unlimited_until>statement_timestamp() then
   return jsonb_build_object('allowed',true,'state','referral_unlimited','limit',null,
     'unlimited_ai_until',v_unlimited_until);
 end if;
 if p_kind in ('video','marketing')
    and not (coalesce((v_ent->>'active')::boolean,false)
             and coalesce((v_ent->>'level')::integer,0)>=1) then
   return jsonb_build_object('allowed',false,'state','membership_required','limit',50);
 end if;
 if v_ent->>'status'='trialing' or v_ent->>'tier'='free' then
   return public.ifund_trial_ai_generation_reserve(p_request_id,p_kind);
 end if;
 v_unlimited:=v_ent->>'tier'='unlimited' and v_ent->>'status'='active';
 v_payment:=public.ifund_premium_ai_paid_payment_id();
 if v_payment is null then
   return jsonb_build_object('allowed',false,'state','membership_required','limit',50);
 end if;
 v_cycle_start:=public.ifund_premium_ai_paid_cycle_start(v_payment);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ifund-premium-ai:'||v_owner::text,0));
 select * into v_old from public.ifund_paid_ai_generations
  where owner_id=v_owner and request_id=p_request_id for update;
 if found then
   if v_old.kind<>p_kind or v_old.payment_id<>v_payment then
      raise exception 'Paid generation idempotency conflict' using errcode='23505';
   end if;
   if v_old.state='completed' then
      return jsonb_build_object('allowed',false,'state','already_completed',
        'limit',case when v_unlimited then null else 50 end);
   end if;
   if v_old.reserved_until>statement_timestamp() then
      return jsonb_build_object('allowed',false,'state','already_reserved',
        'limit',case when v_unlimited then null else 50 end);
   end if;
 end if;
 if v_unlimited then
   select count(*)::int into v_used from public.ifund_paid_ai_generations
    where owner_id=v_owner
      and created_at>=date_trunc('day',statement_timestamp() at time zone 'UTC')
                      at time zone 'UTC'
      and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
   if v_used>=200 then
     return jsonb_build_object('allowed',false,'state','fair_use_daily_limit',
       'limit',null,'fair_use_daily_ceiling',200,'remaining',0);
   end if;
 else
   select count(*)::int into v_used from public.ifund_paid_ai_generations
    where owner_id=v_owner and payment_id=v_payment
     and created_at>=coalesce(v_cycle_start,'-infinity'::timestamptz)
     and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
   if v_used>=50 then
     return jsonb_build_object('allowed',false,'state','monthly_limit','limit',50,'remaining',0);
   end if;
 end if;
 insert into public.ifund_paid_ai_generations(owner_id,request_id,payment_id,kind,state,reserved_until)
 values(v_owner,p_request_id,v_payment,p_kind,'reserved',statement_timestamp()+interval '30 minutes')
 on conflict(owner_id,request_id) do update
  set state='reserved',reserved_until=statement_timestamp()+interval '30 minutes',completed_at=null
  where public.ifund_paid_ai_generations.payment_id=v_payment
    and public.ifund_paid_ai_generations.kind=p_kind
    and public.ifund_paid_ai_generations.state='reserved'
    and public.ifund_paid_ai_generations.reserved_until<=statement_timestamp();
 if not found then
   return jsonb_build_object('allowed',false,'state','already_reserved',
     'limit',case when v_unlimited then null else 50 end);
 end if;
 if v_unlimited then
   return jsonb_build_object('allowed',true,'state','reserved','limit',null,
     'fair_use_daily_ceiling',200,'remaining',199-v_used);
 end if;
 return jsonb_build_object('allowed',true,'state','reserved','limit',50,'remaining',49-v_used);
end $body$;

create or replace function public.ifund_ai_content_status()
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off'
as $body$
declare
 v_owner uuid:=auth.uid();
 v_ent jsonb;
 v_payment uuid;
 v_cycle_start timestamptz;
 v_used int;
 v_unlimited_until timestamptz;
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
   or not coalesce(public.ifund_current_account_is_active(),false) then
  raise exception 'Verified member required' using errcode='42501';
 end if;
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 if coalesce((v_ent->>'admin_granted')::boolean,false) then
   return jsonb_build_object('limit',null,'remaining',null,'used',0,'trial',false,'paid',false,'admin',true,'free_pool',false);
 end if;
 select t.unlimited_ai_until into v_unlimited_until
   from public.ifund_referral_trial_accounts t where t.owner_id=v_owner;
 if v_unlimited_until is not null and v_unlimited_until>statement_timestamp() then
   return jsonb_build_object('limit',null,'remaining',null,'used',0,'trial',false,'paid',false,
     'admin',false,'free_pool',false,'referral_unlimited',true,
     'unlimited_ai_until',v_unlimited_until);
 end if;
 if v_ent->>'status'='trialing' or v_ent->>'tier'='free' then
   return public.ifund_trial_ai_generation_status();
 end if;
 v_payment:=public.ifund_premium_ai_paid_payment_id();
 if v_payment is null then
   return jsonb_build_object('limit',50,'used',0,'remaining',0,'trial',false,'paid',false,'entitled',false,'free_pool',false);
 end if;
 if v_ent->>'tier'='unlimited' then
   select count(*)::int into v_used from public.ifund_paid_ai_generations
    where owner_id=v_owner
      and created_at>=date_trunc('day',statement_timestamp() at time zone 'UTC')
                      at time zone 'UTC'
      and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
   return jsonb_build_object('limit',null,'used',v_used,
     'remaining',greatest(0,200-v_used),'fair_use_daily_ceiling',200,
     'trial',false,'paid',true,'entitled',true,'free_pool',false,'unlimited',true);
 end if;
 v_cycle_start:=public.ifund_premium_ai_paid_cycle_start(v_payment);
 select count(*)::int into v_used from public.ifund_paid_ai_generations
 where owner_id=v_owner and payment_id=v_payment
   and created_at>=coalesce(v_cycle_start,'-infinity'::timestamptz)
   and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
 return jsonb_build_object('limit',50,'used',v_used,'remaining',greatest(0,50-v_used),
   'trial',false,'paid',true,'entitled',true,'free_pool',false);
end $body$;

revoke all on function public.ifund_ai_content_reserve(uuid,text) from public,anon,authenticated;
revoke all on function public.ifund_ai_content_status() from public,anon,authenticated;
grant execute on function public.ifund_ai_content_reserve(uuid,text) to authenticated;
grant execute on function public.ifund_ai_content_status() to authenticated;

-- ------------------------------------------------- withdrawal fee tier label
-- ifund_request_withdrawal (20261214230000) records the tier from the rate;
-- patch only that expression via a guarded rewrite is not possible in SQL,
-- so the label is corrected by trigger-free convention: rate 100 must read
-- 'unlimited'. Recreate is avoided here to keep payout safeguards byte-
-- identical; instead a BEFORE INSERT trigger fixes the label.
create or replace function ifund_finance.fix_withdrawal_fee_tier()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.platform_fee_rate_bps=100 then new.platform_fee_tier:='unlimited';
  elsif new.platform_fee_rate_bps=300 then new.platform_fee_tier:='premium';
  elsif new.platform_fee_rate_bps=700 then new.platform_fee_tier:='free';
  end if;
  return new;
end $$;
drop trigger if exists ifund_fix_withdrawal_fee_tier on ifund_finance.withdrawal;
create trigger ifund_fix_withdrawal_fee_tier
  before insert or update of platform_fee_rate_bps on ifund_finance.withdrawal
  for each row execute function ifund_finance.fix_withdrawal_fee_tier();

-- ------------------------------------------------- editorial: Unlimited
create or replace function public.ifund_editorial_feature_pick(
  p_campaign_id uuid,p_days integer default 7,p_grandfathered boolean default false)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  v_owner uuid;
  v_row public.ifund_editorial_features%rowtype;
begin
  if not coalesce(public.ifund_current_user_is_verified_admin(),false) then
    raise exception 'Verified administrator required' using errcode='42501';
  end if;
  if p_days is null or p_days<1 or p_days>30 then
    raise exception 'Featured placement runs 1 to 30 days' using errcode='22023';
  end if;
  select c.owner_id into v_owner from public.ifund_campaigns c
   where c.id=p_campaign_id and c.status='active';
  if v_owner is null then
    raise exception 'Choose an active campaign' using errcode='22023';
  end if;
  if not coalesce(p_grandfathered,false) and not exists (
    select 1 from ifund_access.member_entitlements e
    where e.owner_id=v_owner and e.status='active'
      and e.tier in ('basic','unlimited','outreach','professional','enterprise','nonprofit')
      and e.verified_at<=now() and e.valid_until>now()
  ) then
    raise exception 'Editorial picks require a paid Premium or Unlimited campaign owner.' using errcode='42501';
  end if;
  insert into public.ifund_editorial_features(
    campaign_id,owner_id,status,source,submitted_at,featured_at,featured_until,picked_by)
  values(p_campaign_id,v_owner,'featured',
    case when coalesce(p_grandfathered,false) then 'grandfathered' else 'premium' end,
    now(),now(),now()+make_interval(days=>p_days),auth.uid())
  on conflict(campaign_id) do update set
    status='featured',
    source=case when coalesce(p_grandfathered,false) then 'grandfathered'
                else public.ifund_editorial_features.source end,
    featured_at=now(), featured_until=now()+make_interval(days=>p_days),
    picked_by=auth.uid(), updated_at=now()
  returning * into v_row;
  return jsonb_build_object('ok',true,'campaign_id',v_row.campaign_id,
    'status',v_row.status,'source',v_row.source,'featured_until',v_row.featured_until);
end $fn$;
revoke all on function public.ifund_editorial_feature_pick(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.ifund_editorial_feature_pick(uuid,integer,boolean) to authenticated;

-- Placement read: Unlimited owners sort first (editorial priority);
-- placement ends immediately when paid Premium/Unlimited ends (no grace).
create or replace function public.ifund_editorial_featured_active()
returns table(campaign_id uuid, featured_until timestamptz, label text)
language sql stable security definer set search_path='' set row_security='off' as $$
  select f.campaign_id, f.featured_until, 'Editorial pick'::text
  from public.ifund_editorial_features f
  join public.ifund_campaigns c on c.id=f.campaign_id and c.status='active'
  left join ifund_access.member_entitlements e
    on e.owner_id=f.owner_id and e.status='active'
   and e.verified_at<=now() and e.valid_until>now()
  where f.status='featured' and f.featured_until>now()
    and (f.source='grandfathered'
      or e.tier in ('basic','unlimited','outreach','professional','enterprise','nonprofit'))
  order by (e.tier='unlimited') desc nulls last, f.featured_until desc limit 25
$$;
revoke all on function public.ifund_editorial_featured_active() from public,anon,authenticated;
grant execute on function public.ifund_editorial_featured_active() to anon,authenticated;

-- ------------------------------------------------- email status: included
-- Premium + verified $1 add-on billing, OR Unlimited (inbox included, no
-- add-on payment). Both still require opt-in address + routing attestation
-- before the mailbox is active. can_send_email stays false until an
-- outbound provider is verified; compose queues to the outbox (below).
create or replace function public.ifund_campaign_email_addon_status()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off'
as $$
declare v_owner uuid:=auth.uid();
  v_membership ifund_access.member_entitlements%rowtype;
  v_option public.ifund_campaign_email_options%rowtype;
  v_bill ifund_ops.campaign_email_addon_billing%rowtype;
  v_paid boolean:=false;
  v_included boolean:=false;
  v_verified boolean:=false;
  v_ready boolean:=false;
begin
  if v_owner is null or not coalesce(public.ifund_current_account_is_active(),false)
    or not exists(select 1 from auth.users u where u.id=v_owner
       and u.email_confirmed_at is not null and u.is_anonymous is false)
  then raise exception 'Verified account required' using errcode='42501';end if;
  select * into v_membership from ifund_access.member_entitlements e
   where e.owner_id=v_owner and e.tier in ('basic','unlimited','outreach','professional','enterprise','nonprofit')
     and e.status='active'
     and e.provider='paypal'
     and e.verified_at is not null and e.verified_at<=now()
     and e.valid_until>now()
     and nullif(e.receipt_id,'') is not null;
  v_paid:=found;
  v_included:=v_paid and v_membership.tier='unlimited';
  select * into v_option from public.ifund_campaign_email_options o where o.owner_id=v_owner;
  select * into v_bill from ifund_ops.campaign_email_addon_billing b where b.owner_id=v_owner;
  v_verified:=coalesce(
    v_included
    or (v_paid and v_membership.tier='basic'
    and v_bill.state='active' and v_bill.provider='paypal'
    and v_bill.amount_cents=100 and v_bill.currency='USD'
    and v_bill.environment='live' and v_bill.verified_at is not null
    and v_bill.verified_at<=now()
    and nullif(v_bill.provider_plan_id,'') is not null
    and nullif(v_bill.provider_subscription_id,'') is not null
    and v_bill.paid_through>now()
    and nullif(v_bill.last_provider_event_id,'') is not null),
    false
  );
  v_ready:=coalesce(v_verified and (
    (v_bill.routing_verified_at is not null and v_bill.routing_verified_at<=now())
    or (v_included and v_option.routing_verified_at is not null
        and v_option.routing_verified_at<=now())),false);
  return jsonb_build_object(
    'eligible',v_paid and v_membership.tier in ('basic','unlimited'),
    'paid_tier',case when v_paid then v_membership.tier else null end,
    'email_included',v_included,
    'basic_addon_amount_cents',100,
    'currency','USD','interval','monthly',
    'opted_in',coalesce(v_option.opted_in,false),
    'linked_campaign_id',v_option.campaign_id,
    'requested_handle',v_option.local_part,
    'requested_address',case when v_option.local_part is not null
      then v_option.local_part||'@interplanetaryfund.com' else null end,
    'billing_verified',v_verified,
    'routing_verified',v_ready,
    'active',v_paid and v_option.opted_in and v_ready,
    'state',case
      when not v_paid then 'paid_subscription_required'
      when v_membership.tier not in ('basic','unlimited') then 'tier_policy_pending'
      when not coalesce(v_option.opted_in,false) then 'not_selected'
      when not v_verified then 'awaiting_verified_addon_payment'
      when not v_ready then 'awaiting_email_routing_verification'
      else 'active' end,
    'can_receive_email',v_paid and v_option.opted_in and v_ready,
    'can_send_email',false
  );
end $$;
revoke all on function public.ifund_campaign_email_addon_status()
 from public,anon,authenticated;
grant execute on function public.ifund_campaign_email_addon_status() to authenticated;

-- Inbound gate: Premium+$1 billing path unchanged; Unlimited path needs
-- paid Unlimited + opt-in + routing attestation (no add-on billing row).
create or replace function public.ifund_paid_campaign_email_inbound_recipient(p_address text)
returns table(owner_id uuid,campaign_id uuid,recipient_address text)
language sql stable security invoker
set search_path='' as $$
  select o.owner_id,o.campaign_id,(o.local_part||'@interplanetaryfund.com')::text
  from public.ifund_campaign_email_options o
  join public.ifund_profiles p on p.id=o.owner_id
  join auth.users u on u.id=o.owner_id
  join ifund_access.member_entitlements e on e.owner_id=o.owner_id
  left join ifund_ops.campaign_email_addon_billing b on b.owner_id=o.owner_id
  left join ifund_ops.campaign_email_billing_plan plan on plan.singleton=true
  where p_address is not null
    and p_address=lower(btrim(p_address))
    and p_address=(o.local_part||'@interplanetaryfund.com')
    and o.opted_in=true
    and p.account_status='active'
    and p.account_deletion_pending=false
    and u.is_anonymous=false and u.email_confirmed_at is not null
    and e.status='active' and e.provider='paypal'
    and e.verified_at is not null and e.verified_at<=now()
    and e.valid_until>now() and nullif(e.receipt_id,'') is not null
    and (
      (e.tier='unlimited'
        and o.routing_verified_at is not null and o.routing_verified_at<=now())
      or
      (e.tier='basic'
        and b.provider='paypal' and b.environment='live'
        and b.provider_plan_id=plan.provider_plan_id
        and b.amount_cents=100 and b.currency='USD'
        and b.state='active' and b.verified_at<=now()
        and b.paid_through>now()
        and b.routing_verified_at is not null
        and nullif(b.last_provider_event_id,'') is not null
        and plan.enabled and plan.provider='paypal'
        and plan.environment='live'
        and plan.amount_cents=100 and plan.currency='USD'
        and plan.interval='monthly'
        and plan.provider_verified_at<=now()
        and plan.webhook_verified_at<=now())
    )
    and (o.campaign_id is null or exists(
      select 1 from public.ifund_campaigns c
      where c.id=o.campaign_id and c.owner_id=o.owner_id
    ))
  limit 1
$$;
revoke all on function public.ifund_paid_campaign_email_inbound_recipient(text)
 from public,anon,authenticated;
grant execute on function public.ifund_paid_campaign_email_inbound_recipient(text)
 to service_role;

-- ------------------------------------------------- member mail (read/reply/compose)
-- Paid mail already lands owner-scoped in ifund_inbox_items via ingress.
-- Members with an ACTIVE mailbox (Premium+$1 add-on, or Unlimited
-- included) can list/read it and compose/reply into a queued outbox.
-- Outbound delivery stays fail-closed: rows sit 'queued' until a sending
-- provider is verified and a dispatcher is enabled -- compose never
-- claims a message was sent. Admin business mail stays admin-only.
create table if not exists public.ifund_member_mail_outbox (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  from_address text not null,
  to_address text not null,
  subject text not null default '',
  body_text text not null,
  in_reply_to uuid,
  status text not null default 'queued'
    check (status in ('queued','sending','sent','failed','cancelled')),
  idempotency_key text not null,
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id,idempotency_key)
);
create index if not exists ifund_member_mail_outbox_owner_idx
  on public.ifund_member_mail_outbox(owner_id,created_at desc);
alter table public.ifund_member_mail_outbox enable row level security;
revoke all on public.ifund_member_mail_outbox from public,anon,authenticated;

create or replace function public.ifund_member_mail_access()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid:=auth.uid();
  v_status jsonb;
begin
  if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.ifund_current_account_is_active(),false) then
    return jsonb_build_object('allowed',false,'reason','verified_member_required');
  end if;
  begin
    v_status:=public.ifund_campaign_email_addon_status();
  exception when others then
    return jsonb_build_object('allowed',false,'reason','mailbox_unavailable');
  end;
  return jsonb_build_object(
    'allowed',coalesce((v_status->>'active')::boolean,false),
    'address',v_status->>'requested_address',
    'paid_tier',v_status->>'paid_tier',
    'email_included',coalesce((v_status->>'email_included')::boolean,false),
    'state',v_status->>'state',
    'can_send_email',false,
    'compose_queues',coalesce((v_status->>'active')::boolean,false));
end $fn$;
revoke all on function public.ifund_member_mail_access() from public,anon,authenticated;
grant execute on function public.ifund_member_mail_access() to authenticated;

create or replace function public.ifund_member_mail_list()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid:=auth.uid();
  v_access jsonb:=public.ifund_member_mail_access();
begin
  if not coalesce((v_access->>'allowed')::boolean,false) then
    raise exception 'An active Premium email add-on or Unlimited inbox is required'
      using errcode='42501';
  end if;
  return jsonb_build_object('ok',true,'address',v_access->>'address',
    'messages',coalesce((
      select jsonb_agg(to_jsonb(m) order by m.received_at desc)
      from (
        select i.id,i.author as sender_address,i.recipient_address,
               i.content,i.status,i.campaign_id,i.campaign_title,
               i.created_at as received_at,
               (i.status='done') as is_read
        from public.ifund_inbox_items i
        where i.owner_id=v_uid and i.platform='iFund Email'
        order by i.created_at desc limit 100
      ) m),'[]'::jsonb),
    'outbox',coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from (
        select id,from_address,to_address,subject,body_text,in_reply_to,
               status,created_at
        from public.ifund_member_mail_outbox
        where owner_id=v_uid order by created_at desc limit 50
      ) o),'[]'::jsonb));
end $fn$;
revoke all on function public.ifund_member_mail_list() from public,anon,authenticated;
grant execute on function public.ifund_member_mail_list() to authenticated;

create or replace function public.ifund_member_mail_set_read(
  p_message uuid,p_read boolean default true)
returns boolean language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_uid uuid:=auth.uid(); v_count integer;
begin
  if not coalesce((public.ifund_member_mail_access()->>'allowed')::boolean,false) then
    raise exception 'An active Premium email add-on or Unlimited inbox is required'
      using errcode='42501';
  end if;
  update public.ifund_inbox_items
     set status=case when coalesce(p_read,true) then 'done' else 'open' end
   where id=p_message and owner_id=v_uid and platform='iFund Email';
  get diagnostics v_count=row_count;
  return v_count=1;
end $fn$;
revoke all on function public.ifund_member_mail_set_read(uuid,boolean) from public,anon,authenticated;
grant execute on function public.ifund_member_mail_set_read(uuid,boolean) to authenticated;

create or replace function public.ifund_member_mail_compose(
  p_to text,p_subject text,p_body text,
  p_in_reply_to uuid default null,p_idempotency_key text default null)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid:=auth.uid();
  v_access jsonb:=public.ifund_member_mail_access();
  v_to text:=lower(btrim(coalesce(p_to,'')));
  v_subject text:=btrim(coalesce(p_subject,''));
  v_body text:=coalesce(p_body,'');
  v_key text:=btrim(coalesce(p_idempotency_key,''));
  v_row public.ifund_member_mail_outbox%rowtype;
begin
  if not coalesce((v_access->>'allowed')::boolean,false) then
    raise exception 'An active Premium email add-on or Unlimited inbox is required'
      using errcode='42501';
  end if;
  if v_to !~ '^[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$'
     or char_length(v_to)>254
     or char_length(v_subject)>240
     or char_length(btrim(v_body))<1 or char_length(v_body)>12000
     or v_key !~ '^[A-Za-z0-9_-]{16,100}$' then
    raise exception 'Check the recipient, subject, message, and retry key'
      using errcode='22023';
  end if;
  if p_in_reply_to is not null and not exists (
    select 1 from public.ifund_inbox_items i
    where i.id=p_in_reply_to and i.owner_id=v_uid and i.platform='iFund Email') then
    raise exception 'Reply target not found in your mailbox' using errcode='42501';
  end if;
  insert into public.ifund_member_mail_outbox
    (owner_id,from_address,to_address,subject,body_text,in_reply_to,idempotency_key)
  values (v_uid,v_access->>'address',v_to,v_subject,v_body,p_in_reply_to,v_key)
  on conflict (owner_id,idempotency_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.ifund_member_mail_outbox
     where owner_id=v_uid and idempotency_key=v_key;
    if v_row.to_address<>v_to or v_row.subject<>v_subject
       or v_row.body_text<>v_body then
      raise exception 'Compose idempotency conflict' using errcode='23505';
    end if;
  end if;
  -- Honest state: queued, not sent. A verified outbound provider +
  -- dispatcher must exist before any row can move to 'sent'.
  return jsonb_build_object('ok',true,'id',v_row.id,'status',v_row.status,
    'from_address',v_row.from_address,'to_address',v_row.to_address,
    'created_at',v_row.created_at);
end $fn$;
revoke all on function public.ifund_member_mail_compose(text,text,text,uuid,text)
  from public,anon,authenticated;
grant execute on function public.ifund_member_mail_compose(text,text,text,uuid,text)
  to authenticated;

COMMIT;
