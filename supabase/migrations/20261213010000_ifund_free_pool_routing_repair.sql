-- Repair: restore free-tier routing into the shared 15-per-rolling-7-day
-- AI generation pool (owner directive 2026-12-13: activate all features;
-- the UI promises free accounts 15 creations per week).
--
-- Regression being repaired: 20261128120000 routed non-subscribers
-- (status='trialing' OR tier='free') into the weekly pool, but
-- 20261128180200 (Basic annual 50 credits) redefined
-- ifund_ai_content_reserve / ifund_ai_content_status from the pre-pool
-- shape and dropped the tier='free' branch, so free accounts fell through
-- to membership_required again.
--
-- Function bodies below are the LATEST source definitions merged, not
-- rewrites:
--   * ifund_ai_content_reserve / ifund_ai_content_status: the
--     20261128180200 bodies verbatim (annual monthly-cycle anchoring via
--     ifund_premium_ai_paid_cycle_start, admin exemption, verified-payment
--     50-credit path, idempotency), with only the tier='free' pool routing
--     restored and an explicit free_pool=false on the paid/admin status
--     branches so clients never guess.
--   * ifund_trial_ai_generation_reserve: the 20261128120000 body verbatim
--     (rolling 7-day window, 30-minute reservations, paid_or_admin_exempt
--     on the direct path).
--   * ifund_trial_ai_generation_status: the 20261212130000 admin-unlimited
--     body (admin branch returns limit/remaining null), reformatted only.
-- Day passes still fall through to membership_required (unchanged owner
-- decision). Referral bookkeeping still runs first in every reserve.
-- No charges, no plan IDs, no ledger or payout changes.
-- Idempotent: create-or-replace plus restated grants; safe to re-run.

create or replace function public.ifund_trial_ai_generation_reserve(p_request_id uuid,p_kind text)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' set lock_timeout='4s'
as $body$
declare
 v_uid uuid:=auth.uid();
 v_ent jsonb;
 v_count integer;
 v_existing public.ifund_trial_ai_generations%rowtype;
begin
 if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
    or p_request_id is null or p_kind is null
    or p_kind not in ('campaign_story','image','image_edit','video','audio','marketing')
    or not coalesce(public.ifund_current_user_has_current_terms(),false)
    or not coalesce(public.ifund_current_account_is_active(),false) then
    raise exception 'Verified and authorized account required' using errcode='42501';
 end if;
 -- Referral bookkeeping still runs first: it issues the member's code,
 -- starts any referral trial and banks referral hours exactly as before.
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 -- Verified paid, day-pass and admin accounts keep the prior untracked
 -- exemption on this direct path. ifund_ai_content_reserve routes paid
 -- members to their monthly credits and day passes to membership_required
 -- before reaching here, unchanged. Everyone else — a basic trial or a
 -- free account with no subscription — draws from the weekly pool.
 if coalesce((v_ent->>'active')::boolean,false)
    and v_ent->>'status'<>'trialing' then
    return jsonb_build_object('allowed',true,'state','paid_or_admin_exempt','limit',null);
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ifund-trial-ai:'||v_uid::text,0));
 select * into v_existing from public.ifund_trial_ai_generations
 where owner_id=v_uid and request_id=p_request_id for update;
 if found then
   if v_existing.kind<>p_kind then
     raise exception 'Trial generation idempotency conflict' using errcode='23505';
   end if;
   if v_existing.state='completed' then
     return jsonb_build_object('allowed',false,'state','already_completed','limit',15);
   end if;
   if v_existing.reserved_until>statement_timestamp() then
     return jsonb_build_object('allowed',false,'state','already_reserved','limit',15);
   end if;
 end if;
 -- Rolling 7-day window: completions count for 7 days from completion;
 -- live reservations count until they expire (30 minutes, unchanged).
 select count(*)::integer into v_count from public.ifund_trial_ai_generations
  where owner_id=v_uid
    and ((state='completed' and completed_at>statement_timestamp()-interval '7 days')
      or (state='reserved' and reserved_until>statement_timestamp()));
 if v_count>=15 then
   return jsonb_build_object('allowed',false,'state','trial_limit','limit',15,'remaining',0,
     'window','rolling_7_day');
 end if;
 insert into public.ifund_trial_ai_generations
   (owner_id,request_id,kind,state,reserved_until,completed_at)
 values(v_uid,p_request_id,p_kind,'reserved',statement_timestamp()+interval '30 minutes',null)
 on conflict(owner_id,request_id) do update
  set state='reserved',reserved_until=statement_timestamp()+interval '30 minutes',completed_at=null
  where public.ifund_trial_ai_generations.state='reserved'
   and public.ifund_trial_ai_generations.reserved_until<=statement_timestamp();
 if not found then
  return jsonb_build_object('allowed',false,'state','already_reserved','limit',15);
 end if;
 return jsonb_build_object('allowed',true,'state','reserved','limit',15,
   'remaining',15-v_count-1,'window','rolling_7_day');
end $body$;

create or replace function public.ifund_trial_ai_generation_status()
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off'
as $body$
declare
 v_uid uuid:=auth.uid();v_ent jsonb;v_used integer;
begin
 if v_uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
   or not coalesce(public.ifund_current_account_is_active(),false) then
   raise exception 'Verified member required' using errcode='42501';
 end if;
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 if coalesce((v_ent->>'admin_granted')::boolean,false) then
  return jsonb_build_object('limit',null,'used',0,'remaining',null,'trial',false,'free_pool',false,'admin',true,'entitled',true);
 end if;
 select count(*)::integer into v_used from public.ifund_trial_ai_generations
  where owner_id=v_uid
    and ((state='completed' and completed_at>statement_timestamp()-interval '7 days')
      or (state='reserved' and reserved_until>statement_timestamp()));
 return jsonb_build_object('limit',15,'used',v_used,'remaining',greatest(0,15-v_used),
   'trial',v_ent->>'status'='trialing',
   'free_pool',v_ent->>'status'='trialing' or v_ent->>'tier'='free',
   'window','rolling_7_day','window_days',7,
   'entitled',coalesce((v_ent->>'active')::boolean,false) or v_ent->>'tier'='free');
end $body$;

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
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
  or p_request_id is null or p_kind is null
  or p_kind not in ('campaign_story','image','image_edit','video','audio','marketing')
  or not coalesce(public.ifund_current_user_has_current_terms(),false)
  or not coalesce(public.ifund_current_account_is_active(),false)
 then raise exception 'Active verified member and valid request required' using errcode='42501'; end if;
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 if v_ent->>'status'='trialing' or v_ent->>'tier'='free' then
   return public.ifund_trial_ai_generation_reserve(p_request_id,p_kind);
 end if;
 if coalesce((v_ent->>'admin_granted')::boolean,false) then
   return jsonb_build_object('allowed',true,'state','admin_exempt','limit',null);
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
begin
 if v_owner is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
   or not coalesce(public.ifund_current_account_is_active(),false) then
  raise exception 'Verified member required' using errcode='42501';
 end if;
 perform public.ifund_agent_referral_status();
 v_ent:=ifund_story_runtime.subscription();
 if v_ent->>'status'='trialing' or v_ent->>'tier'='free' then
   return public.ifund_trial_ai_generation_status();
 end if;
 if coalesce((v_ent->>'admin_granted')::boolean,false) then
   return jsonb_build_object('limit',null,'remaining',null,'used',0,'trial',false,'paid',false,'admin',true,'free_pool',false);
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

revoke all on function public.ifund_trial_ai_generation_reserve(uuid,text) from public,anon,authenticated;
revoke all on function public.ifund_trial_ai_generation_status() from public,anon,authenticated;
revoke all on function public.ifund_ai_content_reserve(uuid,text) from public,anon,authenticated;
revoke all on function public.ifund_ai_content_status() from public,anon,authenticated;
grant execute on function public.ifund_trial_ai_generation_reserve(uuid,text) to authenticated;
grant execute on function public.ifund_trial_ai_generation_status() to authenticated;
grant execute on function public.ifund_ai_content_reserve(uuid,text) to authenticated;
grant execute on function public.ifund_ai_content_status() to authenticated;
