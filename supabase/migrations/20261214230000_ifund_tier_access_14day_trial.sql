-- Tier access plan implementation (owner decisions 2026-12-14):
-- * One trial story: 14-day Premium trial, payment method saved at PayPal
--   approval and charged $4.99/month when the trial ends. Supersedes the
--   1-day PayPal plan trial and the 24-hour no-card internal trial (already
--   started referral trials run to their existing expiry; no new starts).
-- * Browser-claim instant grant: returning from the PayPal approval flow
--   grants trialing Premium immediately through the signed ledger broker,
--   bound to a server-created subscription intent. Server reconciliation
--   (confirm/status/webhook/scheduled sweep) is mandatory and revokes the
--   provisional grant when the provider does not confirm an active trial
--   or a charge fails. No grace: a failed charge ends Premium immediately;
--   campaigns, stories, media, donor lists and balances are never deleted.
-- * Referrals: no cap. Each qualifying referral (referred verified member
--   publishes a first campaign) earns the referrer 24 hours of unlimited AI
--   creations + agent questions, stacking without limit.
-- * Withdrawal fee: Free 7%, Premium 3% (trial Premium counts as Premium),
--   resolved at withdrawal-request time and recorded per withdrawal.
-- * Editorial featuring: paid Premium campaigns are eligible for IFund
--   editorial picks (owner submits, editor picks); distinct from planet
--   featuring, which is unchanged. Grandfathered picks keep placement.
-- * Legacy tiers stay as inactive catalog rows; they are hidden from the
--   public catalog by the payments worker, not deleted here.
-- Pricing is persistent: Premium $4.99/mo, $49.99/yr, $4.99 one-time,
-- $1/mo email add-on (paid Premium required).
-- IFUND_PAYOUT_EXECUTION_ENABLED is untouched. No live charge is created
-- by this migration. ENROLLMENT SAFETY (2026-12-15 revision): this
-- migration does NOT deactivate the current monthly catalog row. The
-- current 1-day-trial monthly plan stays purchasable until the
-- replacement 14-day plan exists at PayPal and its ID is configured in
-- the payments worker env; the verified readiness stamp then swaps the
-- catalog row. See 20261215010000_ifund_tier_final_unlimited_terms_inbox.sql
-- and docs/operations/20261215_tier_final.md.

BEGIN;

-- ---------------------------------------------------------------- columns
alter table public.ifund_subscription_intents
  add column if not exists browser_claim_at timestamptz,
  add column if not exists browser_claim_reconciled_at timestamptz,
  add column if not exists browser_claim_revoked_at timestamptz;

alter table public.ifund_referral_trial_accounts
  add column if not exists unlimited_ai_until timestamptz;

alter table ifund_finance.withdrawal
  add column if not exists platform_fee_rate_bps integer
    check (platform_fee_rate_bps is null or platform_fee_rate_bps in (300,700)),
  add column if not exists platform_fee_tier text
    check (platform_fee_tier is null or platform_fee_tier in ('free','premium'));

-- Deliberately NO catalog deactivation here: current monthly enrollment
-- must survive deploying this migration (see header). The trial length a
-- new subscriber gets is whatever the verified catalog stamp says (1 day
-- today, 14 days after the replacement plan flip).

-- ------------------------------------------------------- fee rate helper
-- Entitlement-driven withdrawal fee for an owner, evaluated now. Premium
-- (paid, trialing, day pass, legacy paid tier, grandfathered referral
-- trial, verified admin) pays 3%; everyone else pays 7%.
create or replace function public.ifund_withdrawal_fee_rate_bps(p_owner uuid)
returns integer language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
begin
  if p_owner is null then return 700; end if;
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

-- ------------------------------------------------------------ resolve_access
-- Single server-side resolver for tier gates (plan section 6). Frontend
-- only displays this; every gate re-checks server-side. Trial Premium is
-- Premium-minus: free-level AI allowance (15/rolling 7 days) and question
-- cap (20/day), no email add-on, no auto-post, no editorial eligibility;
-- withdrawal fee is the Premium 3% rate.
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
  v_premium boolean:=false;
  v_paid boolean:=false;
  v_trial_until timestamptz;
  v_trial_source text;
  v_provisional boolean:=false;
  v_unlimited_until timestamptz;
  v_email jsonb:=null;
  v_fee_bps integer;
begin
  if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.ifund_current_account_is_active(),false) then
    raise exception 'Verified member required' using errcode='42501';
  end if;
  v_sub:=ifund_story_runtime.subscription();
  v_admin:=coalesce((v_sub->>'admin_granted')::boolean,false);
  v_level:=coalesce((v_sub->>'level')::integer,0);
  v_status:=coalesce(v_sub->>'status','inactive');
  v_premium:=v_admin or (coalesce((v_sub->>'active')::boolean,false) and v_level>=1);
  select * into v_ent from ifund_access.member_entitlements
   where owner_id=v_uid and verified_at<=now() and valid_until>now();
  -- Paid Premium: a verified active entitlement (not trial, not day pass).
  -- One-time Premium counts; admin does not substitute for paid gates that
  -- require a payment (email add-on), matching existing policy.
  v_paid:=found and v_ent.status='active'
    and v_ent.tier in ('basic','outreach','professional','enterprise','nonprofit');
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
    'tier', case when v_premium then 'premium' else 'free' end,
    'display_name', case when v_premium then 'Premium' else 'Free' end,
    'internal_tier', coalesce(v_sub->>'tier','free'),
    'level', v_level,
    'status', v_status,
    'admin_granted', v_admin,
    'paid_premium', v_paid,
    'trial_until', v_trial_until,
    'trial_source', v_trial_source,
    'trial_provisional', v_provisional,
    'email_addon', coalesce((v_email->>'active')::boolean,false),
    'email_addon_eligible', coalesce((v_email->>'eligible')::boolean,false),
    'ai_allowance', case
      when v_admin or (v_unlimited_until is not null and v_unlimited_until>now())
        then jsonb_build_object('limit',null,'window','unlimited')
      when v_paid then jsonb_build_object('limit',50,'window','monthly')
      else jsonb_build_object('limit',15,'window','rolling_7_day') end,
    'agent_question_cap', case
      when v_admin or v_paid
        or (v_unlimited_until is not null and v_unlimited_until>now()) then null
      when v_level>=3 then 60 when v_level>=2 then 40 else 20 end,
    'referral_unlimited_ai_until',
      case when v_unlimited_until>now() then v_unlimited_until else null end,
    'withdrawal_fee_rate_bps', v_fee_bps,
    'features', jsonb_build_object(
      'create_campaign', true,
      'manual_posting', true,
      'auto_post', v_admin or v_paid,
      'marketing_visuals', v_premium,
      'video_generation', v_premium,
      'editorial_featuring', v_admin or v_paid,
      'email_addon', coalesce((v_email->>'active')::boolean,false)
    )
  );
end $fn$;
revoke all on function public.ifund_resolve_access() from public,anon,authenticated;
grant execute on function public.ifund_resolve_access() to authenticated;
comment on function public.ifund_resolve_access() is
 'Single tier resolver: free|premium, trial, email add-on, AI allowance, question cap, withdrawal fee rate, feature gates.';

-- ------------------------------------------------------------- referrals
-- No new 24-hour no-card trial starts and no trial extensions: the trial
-- is the 14-day card-saved Premium trial. Already-started referral trials
-- keep their existing expiry (grandfathered). Banked pending_hours from
-- the old scheme convert to unlimited-AI time, uncapped. Referral codes
-- keep issuing exactly as before.
create or replace function public.ifund_agent_referral_status()
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
 v_owner uuid:=auth.uid();
 v_created timestamptz;
 v_enabled boolean;
 v_attempt integer;
 v_row public.ifund_referral_trial_accounts%rowtype;
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
   raise exception 'Verified member required' using errcode='42501';
 end if;
 select u.created_at into v_created from auth.users u
 join public.ifund_profiles p on p.id=u.id
 where u.id=v_owner and u.email_confirmed_at is not null
 and p.account_status='active' and p.account_deletion_pending is false;
 if v_created is null then
   raise exception 'Active verified member required' using errcode='42501';
 end if;
 for v_attempt in 1..5 loop
   begin
     insert into public.ifund_referral_trial_accounts(owner_id,referral_code)
     values(v_owner,upper(substr(replace(pg_catalog.gen_random_uuid()::text,'-',''),1,12)))
     on conflict(owner_id) do nothing;
     exit;
   exception when unique_violation then
     if v_attempt=5 then raise; end if;
   end;
 end loop;
 select * into v_row from public.ifund_referral_trial_accounts where owner_id=v_owner for update;
 select enabled into v_enabled from public.ifund_agent_trial_control where singleton is true;
 if v_row.pending_hours>0 then
   update public.ifund_referral_trial_accounts
   set unlimited_ai_until=greatest(coalesce(unlimited_ai_until,statement_timestamp()),statement_timestamp())
         + (pending_hours * interval '1 hour'),
       pending_hours=0
   where owner_id=v_owner returning * into v_row;
 end if;
 return jsonb_build_object(
  'referral_code',v_row.referral_code,
  'trial_enabled',coalesce(v_enabled,false),
  'trial_started_at',v_row.trial_started_at,
  'trial_expires_at',v_row.trial_expires_at,
  'trial_active',coalesce(v_enabled,false)
    and v_row.trial_expires_at is not null
    and v_row.trial_expires_at>statement_timestamp(),
  'trial_available',false,
  'pending_hours',v_row.pending_hours,
  'successful_referrals',v_row.successful_referrals,
  'unlimited_ai_until',v_row.unlimited_ai_until,
  'unlimited_ai_active',v_row.unlimited_ai_until is not null
    and v_row.unlimited_ai_until>statement_timestamp()
 );
end $fn$;
revoke all on function public.ifund_agent_referral_status() from public,anon,authenticated;
grant execute on function public.ifund_agent_referral_status() to authenticated;
comment on function public.ifund_agent_referral_status() is
 'Owner-scoped referral code, grandfathered trial state, and uncapped referral unlimited-AI time. No new no-card trial starts.';

-- Publish -> credit, verified end to end in tests: claim is once per
-- referred verified account, before any campaign, referrer must be older
-- and verified, self-referral is impossible, and the reward fires once on
-- the referred member's first campaign publish. Reward: +24 hours of
-- unlimited AI, stacking without a cap (owner decision 2026-12-14).
create or replace function public.ifund_credit_published_referral()
returns trigger
language plpgsql security definer set search_path = '' as $fn$
declare v_referrer uuid;
begin
 if new.status<>'active' or
    (tg_op='UPDATE' and old.status='active') then return new; end if;
 if not exists (
  select 1 from auth.users u join public.ifund_profiles p on p.id=u.id
  where u.id=new.owner_id and u.email_confirmed_at is not null
  and p.account_status='active' and p.account_deletion_pending is false
 ) then return new; end if;
 update public.ifund_referral_claims
 set rewarded_at=statement_timestamp(),qualifying_campaign_id=new.id
 where referred_id=new.owner_id and rewarded_at is null
 and claimed_at<=statement_timestamp()
 returning referrer_id into v_referrer;
 if v_referrer is null then return new; end if;
 update public.ifund_referral_trial_accounts
 set successful_referrals=successful_referrals+1,
     unlimited_ai_until=greatest(coalesce(unlimited_ai_until,statement_timestamp()),statement_timestamp())
       + interval '24 hours'
 where owner_id=v_referrer;
 return new;
end $fn$;
revoke all on function public.ifund_credit_published_referral() from public,anon,authenticated;
comment on function public.ifund_credit_published_referral() is
 'Trigger-only uncapped +24h unlimited-AI credit after referred member first publishes a campaign.';

-- ------------------------------------------- AI allowance: referral + gates
-- Rolling-7 free allowance (15) and paid monthly allowance (50) are
-- unchanged from 20261213010000. Additions: referral unlimited-AI time
-- bypasses the creation cap untracked (like admin_exempt), and
-- video/marketing kinds are Premium (trial counts) per the tier matrix.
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
      return jsonb_build_object('allowed',false,'state','already_completed','limit',50);
   end if;
   if v_old.reserved_until>statement_timestamp() then
      return jsonb_build_object('allowed',false,'state','already_reserved','limit',50);
   end if;
 end if;
 select count(*)::int into v_used from public.ifund_paid_ai_generations
  where owner_id=v_owner and payment_id=v_payment
   and created_at>=coalesce(v_cycle_start,'-infinity'::timestamptz)
   and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
 if v_used>=50 then
   return jsonb_build_object('allowed',false,'state','monthly_limit','limit',50,'remaining',0);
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
   return jsonb_build_object('allowed',false,'state','already_reserved','limit',50);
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

-- Agent questions: referral unlimited-AI time also lifts the daily cap.
-- Paid Premium unlimited and free/trial 20/day are unchanged.
CREATE OR REPLACE FUNCTION public.ifund_reserve_agent_question(p_request_id uuid, p_input_sha256 text, p_agent_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
declare
 v_owner uuid:=auth.uid();
 v_access jsonb;
 v_limit int;
 v_unlimited boolean:=false;
 v_used int;
 v_old public.ifund_agent_question_usage%rowtype;
 v_day date:=(now() at time zone 'UTC')::date;
begin
 if v_owner is null or p_request_id is null or p_input_sha256 is null
   or p_input_sha256 !~ '^[a-f0-9]{64}$' or p_agent_id is null
   or p_agent_id not in ('nexus','story','orbit','polaris','forge','echo','pulse','link','discover')
   or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
   raise exception 'Invalid question request or account' using errcode='22023';
 end if;
 if not coalesce(public.ifund_current_account_is_active(),false) then
   raise exception 'Active account required' using errcode='42501';
 end if;
 v_access:=public.ifund_story_subscription();
 v_unlimited:=coalesce((v_access->>'admin_granted')::boolean,false) is true
   or public.ifund_premium_ai_paid_payment_id() is not null
   or exists (select 1 from public.ifund_referral_trial_accounts t
              where t.owner_id=v_owner and t.unlimited_ai_until>statement_timestamp());
 v_limit:=case when (v_access->>'level')::integer>=3 then 60
               when (v_access->>'level')::integer>=2 then 40 else 20 end;
 perform pg_advisory_xact_lock(hashtextextended(v_owner::text||':'||v_day::text,0));
 select * into v_old from public.ifund_agent_question_usage
   where owner_id=v_owner and request_id=p_request_id for update;
 if found then
   if v_old.input_sha256<>p_input_sha256 or v_old.agent_id<>p_agent_id then
     raise exception 'Question idempotency conflict' using errcode='23505';
   end if;
   if v_old.status='completed'
      or v_old.reservation_expires_at > statement_timestamp() then
     return jsonb_build_object('allowed',false,'state','already_reserved');
   end if;
   select count(*) into v_used from public.ifund_agent_question_usage
     where owner_id=v_owner and used_on=v_day
       and (status='completed' or (status='reserved' and reservation_expires_at>statement_timestamp()));
   if not v_unlimited and v_used>=v_limit then
     return jsonb_build_object('allowed',false,'state','daily_limit','limit',v_limit);
   end if;
   update public.ifund_agent_question_usage
     set used_on=v_day,created_at=statement_timestamp(),
         reservation_expires_at=statement_timestamp()+interval '10 minutes',
         completed_at=null,status='reserved'
     where owner_id=v_owner and request_id=p_request_id;
   return jsonb_build_object('allowed',true,'state','reserved','remaining',case when v_unlimited then null else v_limit-v_used-1 end,'limit',case when v_unlimited then null else v_limit end,'unlimited',v_unlimited);
 end if;
 select count(*) into v_used from public.ifund_agent_question_usage
   where owner_id=v_owner and used_on=v_day
     and (status='completed' or (status='reserved' and reservation_expires_at>statement_timestamp()));
 if not v_unlimited and v_used>=v_limit then
   return jsonb_build_object('allowed',false,'state','daily_limit','limit',v_limit);
 end if;
 insert into public.ifund_agent_question_usage(
   owner_id,request_id,input_sha256,agent_id,used_on,status,reservation_expires_at
 ) values (
   v_owner,p_request_id,p_input_sha256,p_agent_id,v_day,'reserved',
   statement_timestamp()+interval '10 minutes'
 );
 return jsonb_build_object('allowed',true,'state','reserved','remaining',case when v_unlimited then null else v_limit-v_used-1 end,'limit',case when v_unlimited then null else v_limit end,'unlimited',v_unlimited);
end
$function$;
revoke all on function public.ifund_reserve_agent_question(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ifund_reserve_agent_question(uuid,text,text) to authenticated;

-- ------------------------------------------- browser-claim instant grant
-- Owner override 2026-12-14: a browser return from the PayPal approval
-- flow mints trialing Premium instantly, recorded through the signed
-- ledger broker. The claim is bound to a server-created intent and its
-- bound PayPal subscription id; a browser cannot invent an intent, extend
-- the trial by re-claiming, or claim for another member. Provisional
-- value is bounded: trial allowances stay free-level, email/auto-post/
-- editorial stay paid-only. Reconciliation is mandatory: the payments
-- worker reconciles on confirm, on status read, on webhook, and in a
-- scheduled sweep of unreconciled claims; failure revokes immediately.
create or replace function public.ifund_apply_browser_claim_grant(p_event jsonb)
returns jsonb language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  v_intent public.ifund_subscription_intents%rowtype;
  v_trial_end timestamptz;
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
  -- Idempotent: a repeat claim never extends the trial.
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
  v_trial_end:=statement_timestamp()+interval '14 days';
  update public.ifund_subscription_intents
  set status='trialing', trial_end=v_trial_end,
      browser_claim_at=statement_timestamp(),
      browser_claim_reconciled_at=null, browser_claim_revoked_at=null,
      last_state_event_at=statement_timestamp(), last_state_event_rank=1,
      updated_at=now()
  where id=v_intent.id;
  return jsonb_build_object('ok',true,'granted',true,'duplicate',false,
    'status','trialing','trial_end',v_trial_end,'reconciled',false);
end $$;
revoke all on function public.ifund_apply_browser_claim_grant(jsonb) from public,anon,authenticated;
grant execute on function public.ifund_apply_browser_claim_grant(jsonb) to service_role;

-- Revoke a provisional claim that reconciliation could not confirm.
-- Never revokes a reconciled trial or a paid subscription.
create or replace function public.ifund_revoke_browser_claim(p_event jsonb)
returns jsonb language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare v_intent public.ifund_subscription_intents%rowtype;
begin
  if current_user <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_intent from public.ifund_subscription_intents
    where id=(p_event->>'intent_id')::uuid for update;
  if not found or v_intent.paypal_subscription_id is distinct from p_event->>'subscription_id' then
    raise exception 'browser claim identity mismatch' using errcode='22023';
  end if;
  if v_intent.browser_claim_at is null
     or v_intent.browser_claim_reconciled_at is not null
     or v_intent.status<>'trialing'
     or v_intent.last_payment_at is not null then
    return jsonb_build_object('ok',true,'revoked',false,'status',v_intent.status);
  end if;
  update public.ifund_subscription_intents
  set status='pending', trial_end=null,
      browser_claim_revoked_at=statement_timestamp(), updated_at=now()
  where id=v_intent.id;
  -- The sync trigger's pending branch cancels the trialing entitlement.
  return jsonb_build_object('ok',true,'revoked',true,'status','pending');
end $$;
revoke all on function public.ifund_revoke_browser_claim(jsonb) from public,anon,authenticated;
grant execute on function public.ifund_revoke_browser_claim(jsonb) to service_role;

create or replace function public.ifund_mark_browser_claim_reconciled(p_event jsonb)
returns jsonb language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare v_intent public.ifund_subscription_intents%rowtype;
begin
  if current_user <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into v_intent from public.ifund_subscription_intents
    where id=(p_event->>'intent_id')::uuid for update;
  if not found or v_intent.paypal_subscription_id is distinct from p_event->>'subscription_id' then
    raise exception 'browser claim identity mismatch' using errcode='22023';
  end if;
  if v_intent.browser_claim_at is not null
     and v_intent.browser_claim_reconciled_at is null
     and v_intent.status in ('trialing','active') then
    update public.ifund_subscription_intents
    set browser_claim_reconciled_at=statement_timestamp(), updated_at=now()
    where id=v_intent.id;
  end if;
  return jsonb_build_object('ok',true,'status',v_intent.status);
end $$;
revoke all on function public.ifund_mark_browser_claim_reconciled(jsonb) from public,anon,authenticated;
grant execute on function public.ifund_mark_browser_claim_reconciled(jsonb) to service_role;

-- Scheduled reconciliation sweep source: unreconciled provisional claims.
create or replace function public.ifund_pending_browser_claims()
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if current_user <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return jsonb_build_object('ok',true,'claims',coalesce((
    select jsonb_agg(jsonb_build_object(
      'intent_id',i.id,'member_id',i.member_id,
      'paypal_subscription_id',i.paypal_subscription_id,
      'browser_claim_at',i.browser_claim_at) order by i.browser_claim_at)
    from (select * from public.ifund_subscription_intents
          where status='trialing' and browser_claim_at is not null
            and browser_claim_reconciled_at is null
            and browser_claim_revoked_at is null
          order by browser_claim_at limit 25) i
  ),'[]'::jsonb));
end $$;
revoke all on function public.ifund_pending_browser_claims() from public,anon,authenticated;
grant execute on function public.ifund_pending_browser_claims() to service_role;

-- Failed charge: no grace. A provider-verified BILLING.SUBSCRIPTION.
-- PAYMENT.FAILED (identity checked by the worker against PayPal before
-- this signed call) moves the intent to past_due immediately; the sync
-- trigger cancels the entitlement in the same transaction. Data is kept.
create or replace function public.ifund_apply_subscription_payment_failure(p_event jsonb)
returns jsonb language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare
  v_intent public.ifund_subscription_intents%rowtype;
  v_fingerprint jsonb;
begin
  if current_user <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not exists(select 1 from ifund_subscription_runtime.control where singleton and enabled
      and contract_version=1 and verified_merchant_id=p_event->>'merchant_id') then
    raise exception 'atomic subscription accounting not ready' using errcode='55000';
  end if;
  if (p_event->>'event_id') !~ '^WH-[A-Z0-9-]{8,90}$'
     or (p_event->>'subscription_id') !~ '^I-[A-Z0-9]{10,30}$' then
    raise exception 'invalid payment failure event' using errcode='22023';
  end if;
  select * into v_intent from public.ifund_subscription_intents
    where id=(p_event->>'intent_id')::uuid for update;
  if not found or v_intent.member_id is distinct from (p_event->>'member_id')::uuid
    or v_intent.paypal_subscription_id is distinct from p_event->>'subscription_id'
    or v_intent.paypal_plan_id is distinct from p_event->>'plan_id'
    or v_intent.custom_id is distinct from p_event->>'custom_id' then
    raise exception 'payment failure identity mismatch' using errcode='22023';
  end if;
  v_fingerprint:=jsonb_build_object('kind','payment_failed','intent',v_intent.id,
    'member',v_intent.member_id,'subscription',v_intent.paypal_subscription_id,
    'merchant',p_event->>'merchant_id');
  insert into public.ifund_subscription_events(paypal_event_id,paypal_subscription_id,event_type,verified_fingerprint)
    values(p_event->>'event_id',v_intent.paypal_subscription_id,
           'BILLING.SUBSCRIPTION.PAYMENT.FAILED',v_fingerprint)
    on conflict(paypal_event_id) do nothing;
  if exists (select 1 from public.ifund_subscription_events e
             where e.paypal_event_id=p_event->>'event_id'
               and e.verified_fingerprint is distinct from v_fingerprint) then
    raise exception 'provider event identity conflict' using errcode='23505';
  end if;
  if v_intent.status in ('trialing','active','pending','approval_pending') then
    update public.ifund_subscription_intents
    set status='past_due', trial_end=null,
        browser_claim_revoked_at=case when browser_claim_at is not null
          and browser_claim_reconciled_at is null
          then statement_timestamp() else browser_claim_revoked_at end,
        last_state_event_at=statement_timestamp(), last_state_event_rank=2,
        updated_at=now()
    where id=v_intent.id;
  end if;
  return jsonb_build_object('ok',true,'status',
    (select status from public.ifund_subscription_intents where id=v_intent.id));
end $$;
revoke all on function public.ifund_apply_subscription_payment_failure(jsonb) from public,anon,authenticated;
grant execute on function public.ifund_apply_subscription_payment_failure(jsonb) to service_role;

-- Entitlement sync: identical to 20261213170000 plus a pending branch so
-- reconciliation that lands on pending/approval_pending (provider never
-- activated, card not saved) cancels a provisional trialing entitlement
-- instead of leaving it to expire. Paid active rows are never touched by
-- the pending branch. Plan-ID pin updates with the 14-day plan wiring.
create or replace function ifund_subscription_runtime.sync_verified_premium_entitlement()
returns trigger language plpgsql security definer
set search_path='' set row_security='off'
as $body$
declare
 v_payment public.ifund_subscription_ledger%rowtype;
 v_until timestamptz;
 v_control record;
begin
 select enabled,contract_version,verified_merchant_id into v_control
   from ifund_subscription_runtime.control where singleton;
 if not found or v_control.enabled is not true or v_control.contract_version<>1
   or nullif(v_control.verified_merchant_id,'') is null then
   raise exception 'Verified atomic merchant control required' using errcode='55000';
 end if;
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

-- Paid AI payment resolver: restore the one-time Premium branch dropped by
-- the annual migration (20261128180200) so a verified $4.99 one-time month
-- draws the same 50/month allowance and unlimited questions as recurring.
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
 if v_payment is not null then return v_payment; end if;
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

-- ---------------------------------------------------------- withdrawal fee
-- Free 7% / Premium 3% (trial counts as Premium), resolved at request
-- time and recorded per withdrawal. Historical rows keep a null rate
-- and are read as the legacy 700 bps. Payout execution safeguards and
-- IFUND_PAYOUT_EXECUTION_ENABLED are unchanged.
create or replace function public.ifund_request_withdrawal(
  p_campaign_id uuid,p_gross_cents bigint,p_request_key text
) returns uuid
language plpgsql security definer
set search_path='' set row_security='off'
as $fn$
declare
  v_user uuid:=auth.uid();
  v_owner uuid;
  v_existing ifund_finance.withdrawal%rowtype;
  v_cleared bigint:=0;
  v_paid bigint:=0;
  v_reserved bigint:=0;
  v_fee bigint;
  v_rate_bps integer;
  v_id uuid;
  v_hold_id uuid;
begin
  if v_user is null or not public.ifund_current_account_is_active()
     or not ifund_private.withdrawal_mfa_ready() then
    raise exception 'Verified email and AAL2 MFA required' using errcode='42501';
  end if;
  if not exists (
    select 1 from ifund_finance.connected_payout_account a
    where a.owner_auth_uid=v_user and a.provider='paypal_platform'
      and a.status='ready' and a.payouts_enabled is true
      and a.details_submitted is true and a.last_verified_at is not null
  ) then
    raise exception 'Verified PayPal payout destination required' using errcode='42501';
  end if;
  if p_gross_cents is null or p_gross_cents<1000 or p_gross_cents>100000000
     or p_request_key is null or p_request_key !~ '^[A-Za-z0-9_-]{16,100}$' then
    raise exception 'Invalid withdrawal request' using errcode='22023';
  end if;

  select c.owner_id into v_owner from public.ifund_campaigns c
    where c.id=p_campaign_id for update;
  if v_owner is null or v_owner<>v_user then
    raise exception 'Campaign owner authorization required' using errcode='42501';
  end if;

  select * into v_existing from ifund_finance.withdrawal w
    where w.owner_auth_uid=v_user and w.canonical_operation_key=p_request_key;
  if found then
    if v_existing.campaign_id<>p_campaign_id::text
       or (v_existing.gross_amount*100)::bigint<>p_gross_cents then
      raise exception 'Withdrawal request key conflict' using errcode='23505';
    end if;
    if v_existing.canonical_reservation_id is null then
      raise exception 'Existing withdrawal lacks canonical reservation journal' using errcode='P0001';
    end if;
    return v_existing.id;
  end if;

  select coalesce(sum(greatest(0,pcc.cleared_campaign_cents-coalesce(d.campaign_refunded_cents,0))),0)::bigint
    into v_cleared
  from ifund_finance.paypal_cleared_captures pcc
  join public.ifund_donations d on d.id=pcc.donation_id
  join public.ifund_payment_intents pi on pi.paypal_order_id=d.paypal_order_id
  where d.campaign_id=p_campaign_id and d.status in ('captured','refunded')
    and d.paypal_capture_id=pcc.paypal_capture_id and d.paypal_capture_verified_at is not null
    and pi.environment='live' and pi.status in ('captured','refunded')
    and pcc.currency='USD' and pcc.environment='live';

  select
    coalesce(sum((w.gross_amount*100)::bigint) filter(where w.status='paid'),0)::bigint,
    coalesce(sum((w.gross_amount*100)::bigint) filter(where w.status in
      ('pending','reserving','under_review','processing','provider_status_unknown',
       'reconciliation_pending','reservation_release_pending')),0)::bigint
  into v_paid,v_reserved
  from ifund_finance.withdrawal w where w.campaign_id=p_campaign_id::text;

  if v_cleared-v_paid-v_reserved < p_gross_cents then
    raise exception 'Provider-cleared available funds are insufficient' using errcode='P0001';
  end if;

  v_rate_bps:=public.ifund_withdrawal_fee_rate_bps(v_user);
  v_fee:=round(p_gross_cents::numeric*v_rate_bps/10000)::bigint;
  insert into ifund_finance.withdrawal(
    owner_auth_uid,owner_user_id,campaign_id,gross_amount,platform_fee,net_amount,
    platform_fee_rate_bps,platform_fee_tier,status,canonical_operation_key,description
  ) values (
    v_user,v_user::text,p_campaign_id::text,p_gross_cents::numeric/100,
    v_fee::numeric/100,(p_gross_cents-v_fee)::numeric/100,
    v_rate_bps,case when v_rate_bps=300 then 'premium' else 'free' end,
    'under_review',p_request_key,
    'Reserved from refund-adjusted provider-cleared campaign funds; payout not yet sent'
  ) returning id into v_id;

  insert into ifund_finance.holding_ledger_entry(
    owner_auth_uid,operation_key,direction,state,source_type,source_provider,
    campaign_id,beneficiary_user_id,amount,currency,platform_contribution,
    processing_fee,payment_channel,withdrawal_id,canonical_operation_id,reconciliation_note
  ) values (
    v_user,p_request_key||':reserve','reserve','reserved','withdrawal','paypal',
    p_campaign_id::text,v_user::text,p_gross_cents::numeric/100,'USD',
    v_fee::numeric/100,0,'paypal',v_id::text,p_request_key||':reserve',
    'Atomic owner withdrawal reservation; no provider payout sent'
  ) returning id into v_hold_id;

  update ifund_finance.withdrawal
    set canonical_reservation_id=v_hold_id::text,
        canonical_ledger_entry_id=v_hold_id::text,
        covered_holding_entry_ids=jsonb_build_array(v_hold_id::text)
    where id=v_id;
  return v_id;
end
$fn$;

create or replace function public.ifund_internal_prepare_paypal_payout(
  p_withdrawal_id uuid,
  p_admin_user_id uuid
)
returns table(
  withdrawal_id uuid,
  receiver_email text,
  net_cents bigint,
  gross_cents bigint,
  fee_cents bigint,
  sender_batch_id text,
  sender_item_id text,
  payout_batch_id text,
  current_status text
)
language plpgsql security definer
set search_path='' set row_security='off'
as $fn$
declare
  w ifund_finance.withdrawal%rowtype;
  a ifund_finance.connected_payout_account%rowtype;
  v_admin_ok boolean:=false;
  v_cleared bigint:=0;
  v_paid bigint:=0;
  v_reserved bigint:=0;
  v_sender text;
begin
  select exists(
    select 1 from auth.users u
    join public.ifund_profiles p on p.id=u.id
    where u.id=p_admin_user_id
      and u.email_confirmed_at is not null
      and coalesce(u.raw_app_meta_data->>'role','')='super_admin'
      and p.account_status='active'
      and p.account_deletion_pending is false
      and p.lifecycle_provenance in ('verified_source_owner_mapping','supabase_auth_signup')
  ) into v_admin_ok;
  if not v_admin_ok then
    raise exception 'Verified super administrator required' using errcode='42501';
  end if;

  select * into w from ifund_finance.withdrawal where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal not found' using errcode='22023'; end if;
  if w.status='paid' then
    return query select w.id,null::text,(w.net_amount*100)::bigint,(w.gross_amount*100)::bigint,
      (w.platform_fee*100)::bigint,w.provider_sender_batch_id,w.id::text,w.payout_batch_id,w.status;
    return;
  end if;
  if w.status not in ('under_review','processing','provider_status_unknown') then
    raise exception 'Withdrawal is not payout eligible' using errcode='P0001';
  end if;
  if w.canonical_reservation_id is null then
    raise exception 'Canonical reservation journal missing' using errcode='P0001';
  end if;
  if w.platform_fee is null or w.platform_fee<>round(w.gross_amount*coalesce(w.platform_fee_rate_bps,700)/10000,2)
     or w.net_amount<>w.gross_amount-w.platform_fee then
    raise exception 'Withdrawal fee invariant failed' using errcode='23514';
  end if;

  select * into a from ifund_finance.connected_payout_account
  where owner_auth_uid=w.owner_auth_uid
    and provider='paypal_platform'
    and status='ready'
    and payouts_enabled is true
    and details_submitted is true
    and last_verified_at is not null;
  if not found or a.provider_account_id is null then
    raise exception 'Verified PayPal payout destination required' using errcode='42501';
  end if;

  select coalesce(sum(greatest(0,pcc.cleared_campaign_cents-coalesce(d.campaign_refunded_cents,0))),0)::bigint
    into v_cleared
  from ifund_finance.paypal_cleared_captures pcc
  join public.ifund_donations d on d.id=pcc.donation_id
  join public.ifund_payment_intents pi on pi.paypal_order_id=d.paypal_order_id
  where d.campaign_id=w.campaign_id::uuid
    and d.status in ('captured','refunded')
    and d.paypal_capture_id=pcc.paypal_capture_id
    and d.paypal_capture_verified_at is not null
    and pi.environment='live' and pi.status in ('captured','refunded')
    and pcc.currency='USD' and pcc.environment='live';

  select
    coalesce(sum((x.gross_amount*100)::bigint) filter(where x.status='paid'),0)::bigint,
    coalesce(sum((x.gross_amount*100)::bigint) filter(where x.status in
      ('pending','reserving','under_review','processing','provider_status_unknown',
       'reconciliation_pending','reservation_release_pending')),0)::bigint
  into v_paid,v_reserved
  from ifund_finance.withdrawal x where x.campaign_id=w.campaign_id;

  if v_cleared < v_paid+v_reserved then
    update ifund_finance.withdrawal
      set status='reconciliation_pending',provider_error_code='REFUND_OR_SETTLEMENT_RECONCILIATION_REQUIRED'
      where id=w.id;
    raise exception 'Refund-adjusted settled funds no longer cover reservations' using errcode='P0001';
  end if;

  v_sender:=coalesce(w.provider_sender_batch_id,'ifund-'||replace(w.id::text,'-',''));
  update ifund_finance.withdrawal
    set status='processing',
        approved_by_auth_uid=coalesce(approved_by_auth_uid,p_admin_user_id),
        approved_at=coalesce(approved_at,now()),
        provider_sender_batch_id=v_sender,
        provider_error_code=null
    where id=w.id
    returning * into w;

  return query select w.id,a.provider_account_id,(w.net_amount*100)::bigint,
    (w.gross_amount*100)::bigint,(w.platform_fee*100)::bigint,
    v_sender,w.id::text,w.payout_batch_id,w.status;
end
$fn$;

create or replace function public.ifund_internal_record_payout_state(
  p_withdrawal_id uuid,
  p_payout_batch_id text,
  p_payout_item_id text,
  p_transaction_status text,
  p_provider_fee_cents bigint default null,
  p_paypal_event_id text default null
)
returns boolean
language plpgsql security definer
set search_path='' set row_security='off'
as $fn$
declare
  w ifund_finance.withdrawal%rowtype;
  v_event ifund_finance.paypal_payout_events%rowtype;
  v_release_id uuid;
begin
  if p_transaction_status not in ('SUCCESS','FAILED','PENDING','UNCLAIMED','RETURNED','ONHOLD','BLOCKED','REFUNDED','CANCELED','DENIED') then
    raise exception 'Unsupported payout status' using errcode='22023';
  end if;
  if p_payout_batch_id is null or p_payout_batch_id !~ '^[A-Za-z0-9_-]{8,64}$'
     or p_payout_item_id is null or p_payout_item_id !~ '^[A-Za-z0-9_-]{8,128}$'
     or p_provider_fee_cents is not null and p_provider_fee_cents<0 then
    raise exception 'Malformed provider payout evidence' using errcode='22023';
  end if;
  select * into w from ifund_finance.withdrawal where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal not found' using errcode='22023'; end if;
  if w.provider_sender_batch_id is null then
    raise exception 'Payout sender identity missing' using errcode='P0001';
  end if;
  if w.payout_batch_id is not null and w.payout_batch_id<>p_payout_batch_id then
    raise exception 'Payout batch identity conflict' using errcode='23505';
  end if;
  if w.provider_payout_item_id is not null and w.provider_payout_item_id<>p_payout_item_id then
    raise exception 'Payout item identity conflict' using errcode='23505';
  end if;

  if p_paypal_event_id is not null then
    select * into v_event from ifund_finance.paypal_payout_events
      where paypal_event_id=p_paypal_event_id;
    if found then
      if v_event.withdrawal_id<>p_withdrawal_id
        or coalesce(v_event.payout_batch_id,'')<>coalesce(p_payout_batch_id,'')
        or coalesce(v_event.payout_item_id,'')<>coalesce(p_payout_item_id,'')
        or v_event.transaction_status<>p_transaction_status then
        raise exception 'Payout event identity conflict' using errcode='23505';
      end if;
      return true;
    end if;
    insert into ifund_finance.paypal_payout_events(
      paypal_event_id,withdrawal_id,payout_batch_id,payout_item_id,transaction_status
    ) values (
      p_paypal_event_id,p_withdrawal_id,p_payout_batch_id,p_payout_item_id,p_transaction_status
    );
  end if;

  update ifund_finance.withdrawal
    set payout_batch_id=p_payout_batch_id,
        provider_payout_item_id=p_payout_item_id,
        provider_transaction_status=p_transaction_status,
        provider_fee=case when p_provider_fee_cents is null then provider_fee else p_provider_fee_cents::numeric/100 end,
        provider_last_verified_at=now(),
        provider_event_id=coalesce(p_paypal_event_id,provider_event_id)
  where id=p_withdrawal_id
  returning * into w;

  if p_transaction_status='SUCCESS' then
    insert into ifund_finance.holding_ledger_entry(
      owner_auth_uid,operation_key,direction,state,source_type,source_provider,
      provider_transaction_id,campaign_id,beneficiary_user_id,amount,currency,
      platform_contribution,processing_fee,payment_channel,withdrawal_id,
      canonical_operation_id,reconciliation_note,settled_at
    ) values (
      w.owner_auth_uid,w.canonical_operation_key||':payout','out','paid','withdrawal','paypal',
      p_payout_item_id,w.campaign_id,w.owner_user_id,w.net_amount,'USD',
      0,coalesce(p_provider_fee_cents,0)::numeric/100,'paypal',w.id::text,
      w.canonical_operation_key||':payout','Provider-confirmed PayPal payout',now()::text
    )
    on conflict (operation_key) do nothing;

    insert into ifund_finance.holding_ledger_entry(
      owner_auth_uid,operation_key,direction,state,source_type,source_provider,
      campaign_id,beneficiary_user_id,amount,currency,platform_contribution,
      processing_fee,payment_channel,withdrawal_id,canonical_operation_id,
      reconciliation_note,settled_at
    ) values (
      w.owner_auth_uid,w.canonical_operation_key||':fee','fee','paid','withdrawal','paypal',
      w.campaign_id,w.owner_user_id,w.platform_fee,'USD',w.platform_fee,
      0,'paypal',w.id::text,w.canonical_operation_key||':fee',
      'Realized IFund withdrawal fee at '||coalesce(w.platform_fee_rate_bps,700)::text||' bps ('||coalesce(w.platform_fee_tier,'free')||')',now()::text
    )
    on conflict (operation_key) do nothing;

    update ifund_finance.holding_ledger_entry
      set state='paid',settled_at=coalesce(settled_at,now()::text)
      where id::text=w.canonical_reservation_id;

    update ifund_finance.withdrawal
      set status='paid',processed_at=coalesce(processed_at,now()),
          provider_completed_at=coalesce(provider_completed_at,now()),provider_error_code=null
      where id=w.id;
    return true;
  end if;

  if p_transaction_status in ('FAILED','RETURNED','BLOCKED','REFUNDED','CANCELED','DENIED') then
    insert into ifund_finance.holding_ledger_entry(
      owner_auth_uid,operation_key,direction,state,source_type,source_provider,
      provider_transaction_id,campaign_id,beneficiary_user_id,amount,currency,
      platform_contribution,processing_fee,payment_channel,withdrawal_id,
      canonical_operation_id,reconciliation_note,settled_at
    ) values (
      w.owner_auth_uid,w.canonical_operation_key||':release','release','released','withdrawal','paypal',
      p_payout_item_id,w.campaign_id,w.owner_user_id,w.gross_amount,'USD',
      w.platform_fee,0,'paypal',w.id::text,w.canonical_operation_key||':release',
      'Provider payout did not settle; reservation released',now()::text
    )
    on conflict (operation_key) do nothing;

    update ifund_finance.holding_ledger_entry
      set state='released',settled_at=coalesce(settled_at,now()::text)
      where id::text=w.canonical_reservation_id;
    update ifund_finance.holding_ledger_entry
      set state='reversed'
      where withdrawal_id=w.id::text and direction in ('out','fee') and state='paid';

    update ifund_finance.withdrawal
      set status=case when p_transaction_status='CANCELED' then 'cancelled' else 'failed' end,
          provider_completed_at=now(),
          processed_at=null,
          provider_error_code=p_transaction_status
      where id=w.id;
    return true;
  end if;

  update ifund_finance.withdrawal
    set status=case when p_transaction_status='PENDING' then 'processing' else 'reconciliation_pending' end,
        provider_error_code=case when p_transaction_status in ('UNCLAIMED','ONHOLD') then p_transaction_status else null end
    where id=w.id;
  return true;
end
$fn$;

revoke all on function public.ifund_internal_prepare_paypal_payout(uuid,uuid) from public,anon,authenticated;
revoke all on function public.ifund_internal_record_payout_state(uuid,text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.ifund_internal_prepare_paypal_payout(uuid,uuid) to service_role;
grant execute on function public.ifund_internal_record_payout_state(uuid,text,text,text,bigint,text) to service_role;

drop function if exists public.ifund_my_withdrawal_requests();
create or replace function public.ifund_my_withdrawal_requests()
returns table (
  withdrawal_id uuid, campaign_id uuid, gross_cents bigint,
  fee_cents bigint, net_cents bigint, request_status text, requested_at timestamptz,
  fee_rate_bps integer, fee_tier text
)
language plpgsql stable security definer
set search_path = '' set row_security = 'off'
as $body$
begin
  if auth.uid() is null or not public.ifund_current_account_is_active() then
    raise exception 'Verified member session required' using errcode='42501';
  end if;
  return query select w.id,w.campaign_id::uuid,
    (w.gross_amount*100)::bigint,(w.platform_fee*100)::bigint,
    (w.net_amount*100)::bigint,w.status,w.migration_recorded_at,
    coalesce(w.platform_fee_rate_bps,700),coalesce(w.platform_fee_tier,'free')
    from ifund_finance.withdrawal w
    join public.ifund_campaigns c on c.id=w.campaign_id::uuid
    where w.owner_auth_uid=auth.uid() and c.owner_id=auth.uid()
    order by w.migration_recorded_at desc limit 100;
end;
$body$;
revoke all on function public.ifund_my_withdrawal_requests() from public,anon,authenticated;
grant execute on function public.ifund_my_withdrawal_requests() to authenticated;

revoke all on function public.ifund_request_withdrawal(uuid,bigint,text) from public,anon;
grant execute on function public.ifund_request_withdrawal(uuid,bigint,text) to authenticated;

-- ------------------------------------------------------------- auto-post
-- Auto-post is a paid Premium feature (trial excluded, plan section 6).
-- Same function as 20261213120000 with the eligibility check routed
-- through resolve_access so every gate reads one resolver.
create or replace function public.ifund_set_share_choice(p_provider text,p_choice text)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $$
declare v_access jsonb;
begin
 if not public.ifund_member_connection_allowed() then
   raise exception 'Verified active account required' using errcode='42501';
 end if;
 if p_provider is null or p_provider not in ('justgiving','gofundme','kickstarter','indiegogo','fundrazr','fundly','givesendgo','kofi','buymeacoffee','patreon','spotfund','eventbrite','gumroad','custom','givebutter','donorbox','wordpress_com','bluesky','mastodon','facebook','facebook_pages','instagram','threads','x','linkedin','tiktok','pinterest','reddit','youtube','discord','gmail','googledrive','googlecalendar','google_contacts','google_photos','googlesheets','googledocs','googleforms','googletasks','slack','notion','outlook','microsoft_teams','one_drive','dropbox','github','gitlab','google')
   or p_choice not in ('manual','draft','review','off','auto') then
   raise exception 'Invalid sharing preference' using errcode='22023';
 end if;
 if p_choice = 'auto' then
   if p_provider not in ('facebook','facebook_pages') then
     raise exception 'Auto-posting is not available for this platform yet. Choose review-first drafting instead.' using errcode='22023';
   end if;
   begin
     v_access := public.ifund_resolve_access();
   exception when others then
     v_access := null;
   end;
   if not coalesce((v_access->'features'->>'auto_post')::boolean,false) then
     raise exception 'Auto-posting is a Premium feature for paid subscribers. Review each post first, or subscribe to turn on auto-posting.' using errcode='42501';
   end if;
 end if;
 insert into public.ifund_member_share_choices(owner_id,provider,choice)
 values(auth.uid(),p_provider,p_choice)
 on conflict(owner_id,provider) do update set choice=excluded.choice,updated_at=now();
 return true;
end $$;
revoke all on function public.ifund_set_share_choice(text,text) from public,anon;
grant execute on function public.ifund_set_share_choice(text,text) to authenticated;

-- ---------------------------------------------------- editorial featuring
-- Premium editorial promotion (owner decision 2026-12-14): paid Premium
-- campaigns are eligible for IFund editorial picks. The owner submits a
-- campaign; an editor (verified admin) picks it for featured placement on
-- IFund Discover. This is distinct from planet featuring (points spend,
-- unchanged) and never guarantees donations or reach. External publishing
-- still needs its own human authorization. Grandfathered rows (existing
-- featured placement, e.g. the Hera campaign) keep placement without a
-- Premium check until an editor ends them.
create table if not exists public.ifund_editorial_features (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique references public.ifund_campaigns(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'submitted'
    check (status in ('submitted','featured','declined','ended')),
  source text not null default 'premium'
    check (source in ('premium','grandfathered')),
  submitted_at timestamptz not null default now(),
  featured_at timestamptz,
  featured_until timestamptz,
  picked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status<>'featured' or (featured_at is not null and featured_until>featured_at))
);
create index if not exists ifund_editorial_features_active_idx
  on public.ifund_editorial_features(status,featured_until desc);
alter table public.ifund_editorial_features enable row level security;
revoke all on public.ifund_editorial_features from public,anon,authenticated;

create or replace function public.ifund_editorial_feature_submit(p_campaign_id uuid)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid:=auth.uid();
  v_access jsonb;
  v_row public.ifund_editorial_features%rowtype;
begin
  if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
     or not coalesce(public.ifund_current_account_is_active(),false) then
    raise exception 'Verified member required' using errcode='42501';
  end if;
  if not exists (select 1 from public.ifund_campaigns c
                 where c.id=p_campaign_id and c.owner_id=v_uid and c.status='active') then
    raise exception 'Choose your own active campaign' using errcode='42501';
  end if;
  v_access:=public.ifund_resolve_access();
  if not coalesce((v_access->'features'->>'editorial_featuring')::boolean,false) then
    raise exception 'Editorial featuring is a Premium feature for paid subscribers.' using errcode='42501';
  end if;
  insert into public.ifund_editorial_features(campaign_id,owner_id,status,source,submitted_at)
  values(p_campaign_id,v_uid,'submitted','premium',now())
  on conflict(campaign_id) do update set
    status=case when public.ifund_editorial_features.status='featured'
                then 'featured' else 'submitted' end,
    submitted_at=now(), updated_at=now()
  returning * into v_row;
  return jsonb_build_object('ok',true,'campaign_id',v_row.campaign_id,
    'status',v_row.status,'featured_until',v_row.featured_until);
end $fn$;
revoke all on function public.ifund_editorial_feature_submit(uuid) from public,anon,authenticated;
grant execute on function public.ifund_editorial_feature_submit(uuid) to authenticated;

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
      and e.tier in ('basic','outreach','professional','enterprise','nonprofit')
      and e.verified_at<=now() and e.valid_until>now()
  ) then
    raise exception 'Editorial picks require a paid Premium campaign owner.' using errcode='42501';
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

create or replace function public.ifund_editorial_feature_end(p_campaign_id uuid)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_row public.ifund_editorial_features%rowtype;
begin
  if auth.uid() is null then raise exception 'Verified member required' using errcode='42501'; end if;
  update public.ifund_editorial_features
  set status='ended', updated_at=now()
  where campaign_id=p_campaign_id
    and (owner_id=auth.uid()
         or coalesce(public.ifund_current_user_is_verified_admin(),false))
  returning * into v_row;
  if not found then raise exception 'Editorial feature not found' using errcode='42501'; end if;
  return jsonb_build_object('ok',true,'campaign_id',v_row.campaign_id,'status',v_row.status);
end $fn$;
revoke all on function public.ifund_editorial_feature_end(uuid) from public,anon,authenticated;
grant execute on function public.ifund_editorial_feature_end(uuid) to authenticated;

-- Public placement read: a pick shows only while featured, unexpired, the
-- campaign is active, and the owner is still paid Premium (grandfathered
-- picks excepted). Premium ending ends placement immediately; no grace.
create or replace function public.ifund_editorial_featured_active()
returns table(campaign_id uuid, featured_until timestamptz, label text)
language sql stable security definer set search_path='' set row_security='off' as $$
  select f.campaign_id, f.featured_until, 'Editorial pick'::text
  from public.ifund_editorial_features f
  join public.ifund_campaigns c on c.id=f.campaign_id and c.status='active'
  where f.status='featured' and f.featured_until>now()
    and (f.source='grandfathered' or exists (
      select 1 from ifund_access.member_entitlements e
      where e.owner_id=f.owner_id and e.status='active'
        and e.tier in ('basic','outreach','professional','enterprise','nonprofit')
        and e.verified_at<=now() and e.valid_until>now()))
  order by f.featured_until desc limit 25
$$;
revoke all on function public.ifund_editorial_featured_active() from public,anon,authenticated;
grant execute on function public.ifund_editorial_featured_active() to anon,authenticated;

create or replace function public.ifund_my_editorial_features()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null or not coalesce(public.ifund_current_account_is_active(),false) then
    raise exception 'Verified member required' using errcode='42501';
  end if;
  return jsonb_build_object('ok',true,
    'eligible',coalesce((public.ifund_resolve_access()->'features'->>'editorial_featuring')::boolean,false),
    'features',coalesce((
      select jsonb_agg(jsonb_build_object(
        'campaign_id',f.campaign_id,'status',f.status,'source',f.source,
        'featured_until',f.featured_until) order by f.updated_at desc)
      from public.ifund_editorial_features f where f.owner_id=v_uid
    ),'[]'::jsonb));
end $fn$;
revoke all on function public.ifund_my_editorial_features() from public,anon,authenticated;
grant execute on function public.ifund_my_editorial_features() to authenticated;

COMMIT;
