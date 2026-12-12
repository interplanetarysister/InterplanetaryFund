-- Admin/super_admin unlimited access (owner-approved 2026-12-12).
--
-- Verified admin and super_admin accounts (public.ifund_current_user_is_verified_admin():
-- JWT app_metadata role admin/super_admin matching auth.users, active confirmed
-- profile with verified provenance, or the verified legacy owner mapping) are
-- exempt from per-account quotas, shared daily generation caps, and pacing.
--
-- Already exempt before this migration (unchanged): the 15/week trial creation
-- pool (ifund_ai_content_reserve / ifund_trial_ai_generation_reserve return
-- admin_exempt / paid_or_admin_exempt), agent question usage
-- (ifund_reserve_agent_question returns unlimited=true, remaining=null), and
-- premium entitlement (ifund_story_runtime.subscription() returns enterprise
-- level 4 with admin_granted=true). Worker-side bypasses cover the image
-- quota, Studio AI quota, media/document storage caps and daily upload rate
-- limits, and the per-owner geocode limit.
--
-- This migration covers the caps that live inside database functions and
-- cannot be bypassed from the Worker: the global 2/day begin_request caps
-- for Story/Strategy/Growth/Communications, the image free-quota RPC, the
-- Studio AI quota RPC, and the direct trial-status read.
--
-- NOT bypassed, deliberately: paid campaign-email eligibility
-- (ifund_campaign_email_addon_status requires a provider-verified paid
-- subscription plus the $1 add-on; admin role never substitutes), payment /
-- payout / ledger safeguards, per-file size and type rules, terms and
-- account-active checks, idempotency, and provider-policy pacing enforced
-- in the Worker (global Nominatim geocode pacing).
--
-- Function bodies below are the live definitions verified 2026-12-12 with
-- only the admin guard added; all other logic is preserved verbatim.

CREATE OR REPLACE FUNCTION ifund_story_runtime.begin_request(p_request_id uuid, p_input_hash text, p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid := ifund_story_runtime.require_member(); v_job ifund_ops.workflow_jobs%rowtype; v_draft jsonb; v_day timestamptz := date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
  if p_request_id is null or p_input_hash is null or p_input_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid request'; end if;
  perform ifund_story_runtime.context(p_campaign_id);
  -- Serializes the global free-tier allowance and duplicate claims together.
  perform pg_advisory_xact_lock(741600301);
  select * into v_job from ifund_ops.workflow_jobs where workflow_key='story_agent_v1' and source_event_id=v_uid::text||':'||p_request_id::text for update;
  if found then
    if v_job.payload->>'input_hash' <> p_input_hash or (v_job.payload->>'campaign_id') is distinct from p_campaign_id::text then return jsonb_build_object('state','conflict'); end if;
    if v_job.status='succeeded' then
      select jsonb_build_object('id',d.id,'status',d.status,'payload',d.payload,'campaign_id',d.campaign_id,'updated_at',d.updated_at,'source_system',d.source_system) into v_draft
      from public.ifund_agent_content_draft d where d.id=v_job.payload->>'draft_id' and d.owner_user_id=v_uid::text and d.source_system='ifund_story_v1';
      if v_draft is not null then return jsonb_build_object('state','completed','draft',v_draft); end if;
    end if;
    if v_job.status in ('failed','cancelled') or (v_job.status='running' and v_job.lease_until<now()) then return jsonb_build_object('state','failed'); end if;
    return jsonb_build_object('state','in_progress');
  end if;
  if not coalesce(public.ifund_current_user_is_verified_admin(),false) and (select count(*) from ifund_ops.workflow_jobs j where j.workflow_key='story_agent_v1' and ((j.payload->>'queue_owner' is distinct from 'workforce_v1' and j.created_at>=v_day) or exists(select 1 from ifund_ops.workforce_assignments a where a.job_id=j.id and a.assigned_at>=v_day))) >= 2 then return jsonb_build_object('state','limited'); end if;
  insert into ifund_ops.workflow_jobs(workflow_key,source_event_id,owner_id,payload,status,attempt_count,max_attempts,lease_until,lease_token)
  values ('story_agent_v1',v_uid::text||':'||p_request_id::text,v_uid,
    jsonb_build_object('input_hash',p_input_hash,'campaign_id',p_campaign_id,'draft_id',gen_random_uuid()),
    'running',1,1,now()+interval '2 minutes',gen_random_uuid()) returning * into v_job;
  return jsonb_build_object('state','claimed','lease',v_job.lease_token);
end $function$
;

CREATE OR REPLACE FUNCTION ifund_strategy_runtime.begin_request(p_request_id uuid, p_input_hash text, p_campaign_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=ifund_strategy_runtime.require_member();v_job ifund_ops.workflow_jobs%rowtype;v_context jsonb;
begin
  if p_request_id is null or p_input_hash is null or p_input_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid request' using errcode='22023'; end if;
  if not exists(select 1 from public.ifund_campaigns where owner_id=v_uid) then raise exception 'Owned campaign required' using errcode='22023'; end if;
  v_context:=ifund_strategy_runtime.context(p_campaign_ids);
  perform pg_advisory_xact_lock(741600301);
  select * into v_job from ifund_ops.workflow_jobs where workflow_key='strategy_agent_v1' and source_event_id=v_uid::text||':'||p_request_id::text for update;
  if found then
    if v_job.payload->>'input_hash'<>p_input_hash then return jsonb_build_object('state','conflict'); end if;
    if v_job.status='succeeded' then return jsonb_build_object('state','completed','result',v_job.payload->'result'); end if;
    if v_job.status in ('failed','cancelled') or v_job.lease_until<now() then return jsonb_build_object('state','failed'); end if;
    return jsonb_build_object('state','in_progress');
  end if;
  if exists(select 1 from ifund_ops.workflow_jobs where workflow_key='strategy_agent_v1' and owner_id=v_uid and status='running' and lease_until>=now()) then return jsonb_build_object('state','in_progress'); end if;
  if not coalesce(public.ifund_current_user_is_verified_admin(),false) and (select count(*) from ifund_ops.workflow_jobs where workflow_key='strategy_agent_v1' and created_at >= (date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'))>=2 then return jsonb_build_object('state','limited'); end if;
  insert into ifund_ops.workflow_jobs(workflow_key,source_event_id,owner_id,payload,status,attempt_count,max_attempts,lease_until,lease_token)
    values('strategy_agent_v1',v_uid::text||':'||p_request_id::text,v_uid,jsonb_build_object('input_hash',p_input_hash,'campaign_ids',(select jsonb_agg(x->'id') from jsonb_array_elements(v_context->'campaigns')x)),'running',1,1,now()+interval '3 minutes',gen_random_uuid()) returning * into v_job;
  return jsonb_build_object('state','claimed','lease',v_job.lease_token);
end $function$
;

CREATE OR REPLACE FUNCTION ifund_growth_runtime.begin_request(p_request_id uuid, p_input_hash text, p_campaign_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=ifund_growth_runtime.require_member();v_job ifund_ops.workflow_jobs%rowtype;v_context jsonb;
begin
  if p_request_id is null or p_input_hash is null or p_input_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid request' using errcode='22023'; end if;
  if not exists(select 1 from public.ifund_campaigns where owner_id=v_uid) then raise exception 'Owned campaign required' using errcode='22023'; end if;
  v_context:=ifund_growth_runtime.context(p_campaign_ids);
  perform pg_advisory_xact_lock(741600301);
  select * into v_job from ifund_ops.workflow_jobs where workflow_key='growth_agent_v1' and source_event_id=v_uid::text||':'||p_request_id::text for update;
  if found then
    if v_job.payload->>'input_hash'<>p_input_hash then return jsonb_build_object('state','conflict'); end if;
    if v_job.status='succeeded' then return jsonb_build_object('state','completed','result',v_job.payload->'result'); end if;
    if v_job.status in ('failed','cancelled') or v_job.lease_until<now() then return jsonb_build_object('state','failed'); end if;
    return jsonb_build_object('state','in_progress');
  end if;
  if exists(select 1 from ifund_ops.workflow_jobs where workflow_key='growth_agent_v1' and owner_id=v_uid and status='running' and lease_until>=now()) then return jsonb_build_object('state','in_progress'); end if;
  if not coalesce(public.ifund_current_user_is_verified_admin(),false) and (select count(*) from ifund_ops.workflow_jobs where workflow_key='growth_agent_v1' and created_at >= (date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'))>=2 then return jsonb_build_object('state','limited'); end if;
  insert into ifund_ops.workflow_jobs(workflow_key,source_event_id,owner_id,payload,status,attempt_count,max_attempts,lease_until,lease_token)
    values('growth_agent_v1',v_uid::text||':'||p_request_id::text,v_uid,jsonb_build_object('input_hash',p_input_hash,'campaign_ids',(select jsonb_agg(x->'id') from jsonb_array_elements(v_context->'campaigns')x)),'running',1,1,now()+interval '3 minutes',gen_random_uuid()) returning * into v_job;
  return jsonb_build_object('state','claimed','lease',v_job.lease_token);
end $function$
;

CREATE OR REPLACE FUNCTION ifund_communications_runtime.begin_request(p_request_id uuid, p_input_hash text, p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=ifund_communications_runtime.require_member(false,true);v_job ifund_ops.workflow_jobs%rowtype;
begin
 if p_request_id is null or p_input_hash is null or p_input_hash!~'^[0-9a-f]{64}$' then raise exception 'Invalid request' using errcode='22023';end if;
 perform ifund_communications_runtime.context(p_campaign_id);
 if not public.ifund_campaign_mandate_scope_access(p_campaign_id,'donor_messaging') then raise exception 'Creator mandate does not authorize donor messaging' using errcode='42501';end if;
 perform pg_advisory_xact_lock(741600301);
 select * into v_job from ifund_ops.workflow_jobs where workflow_key='communications_agent_v1' and source_event_id=v_uid::text||':'||p_request_id::text for update;
 if found then
  if v_job.payload->>'input_hash'<>p_input_hash or v_job.payload->>'campaign_id' is distinct from p_campaign_id::text then return jsonb_build_object('state','conflict');end if;
  if v_job.status='succeeded' then return jsonb_build_object('state','completed','message',v_job.payload->'result');end if;
  if v_job.status in('failed','cancelled') or v_job.lease_until<now() then return jsonb_build_object('state','failed');end if;
  return jsonb_build_object('state','in_progress');
 end if;
 if exists(select 1 from ifund_ops.workflow_jobs where workflow_key='communications_agent_v1' and owner_id=v_uid and status='running' and lease_until>=now()) then return jsonb_build_object('state','in_progress');end if;
 perform pg_advisory_xact_lock(hashtextextended(v_uid::text,304));
 if not coalesce(public.ifund_current_user_is_verified_admin(),false) and ((select count(*) from public.ifund_message m join ifund_communications_runtime.draft_meta d on d.message_id=m.id and d.owner_id=v_uid where m.created_by_id=v_uid::text and m.source_system='ifund_communications_v1' and m.status='draft' and d.cancelled_at is null)+(select count(*) from ifund_ops.workflow_jobs where workflow_key='communications_agent_v1' and owner_id=v_uid and status='running' and lease_until>=now()))>=100 then raise exception 'Draft limit reached' using errcode='P1001';end if;
 if not coalesce(public.ifund_current_user_is_verified_admin(),false) and (select count(*) from ifund_ops.workflow_jobs where workflow_key='communications_agent_v1' and created_at>=(date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'))>=2 then return jsonb_build_object('state','limited');end if;
 insert into ifund_ops.workflow_jobs(workflow_key,source_event_id,owner_id,payload,status,attempt_count,max_attempts,lease_until,lease_token) values('communications_agent_v1',v_uid::text||':'||p_request_id::text,v_uid,jsonb_build_object('campaign_id',p_campaign_id,'input_hash',p_input_hash),'running',1,1,now()+interval '3 minutes',gen_random_uuid()) returning * into v_job;
 return jsonb_build_object('state','claimed','lease',v_job.lease_token);
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_ai_image_consume_free_quota()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
 SET lock_timeout TO '3s'
AS $function$
declare
 v_owner uuid:=auth.uid();
 v_now timestamptz;
 v_date date;
 v_total integer;
 v_attempts integer;
 v_paid_used integer;
 v_sub jsonb;
 v_is_paid boolean;
begin
 if v_owner is null
   or not coalesce(public.ifund_member_connection_allowed(),false)
   or not coalesce(public.ifund_current_user_has_current_terms(),false)
 then raise exception 'Active, verified member and accepted terms required'
   using errcode='42501';
 end if;
 -- Activate first signup trial / apply earned 24h referral credits.
 perform public.ifund_agent_referral_status();
 v_sub:=ifund_story_runtime.subscription();
 if coalesce((v_sub->>'active')::boolean,false) is not true
 then return false; end if;

 -- Verified admin/super_admin: unlimited, no shared-budget or pacing use.
 if coalesce((v_sub->>'admin_granted')::boolean,false) then return true; end if;
 v_is_paid:=v_sub->>'status'='active'
   and coalesce((v_sub->>'admin_granted')::boolean,false) is false
   and coalesce(v_sub->>'tier','free')<>'free';
 -- This global transaction lock serializes paid-window, pacing and
 -- shared-budget changes under concurrent members/invocations.
 perform pg_catalog.pg_advisory_xact_lock(20261113,50);
 v_now:=clock_timestamp();
 v_date:=(v_now at time zone 'UTC')::date;
 delete from ifund_ops.ai_image_daily as expired where expired.quota_date<v_date-7;
 -- Only records required to enforce a seven-day rolling window survive.
 delete from ifund_ops.ai_image_paid_attempts where attempted_at<=v_now-interval '7 days';
 if v_is_paid then
   select count(*)::integer into v_paid_used
   from ifund_ops.ai_image_paid_attempts
   where owner_id=v_owner and attempted_at>v_now-interval '7 days';
   -- Paid media consumption is now governed by the single verified 50-item
   -- billing-receipt allowance; retain global per-day free-tier resource caps.
 end if;
 -- Actual Workers AI free-tier capacity remains a strict platform cap.
 select coalesce(sum(q.attempts),0)::integer into v_total
 from ifund_ops.ai_image_daily q where q.quota_date=v_date;
 if v_total>=50 then return false; end if;

 -- A generation or enhancement attempt counts after admission, even if
 -- inference later fails; this prevents free retries from causing spending.
 insert into ifund_ops.ai_image_daily as q
  (quota_date,owner_id,attempts,last_attempt_at)
 values(v_date,v_owner,1,v_now)
 on conflict(quota_date,owner_id)
 do update set attempts=q.attempts+1,last_attempt_at=v_now
 where q.last_attempt_at is null or q.last_attempt_at<=v_now-interval '10 seconds'
 returning attempts into v_attempts;
 if v_attempts is null then return false; end if;
 -- No separate seven-day paid-user accounting: the monthly paid content
 -- ledger already charges a successful generated image exactly once.
 return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.ifund_studio_consume_ai_quota()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_total integer := 0;
  v_user_count integer := 0;
  v_usage_date date := (now() at time zone 'UTC')::date;
begin
  if v_user is null or not public.ifund_is_studio_admin() then
    return false;
  end if;
  -- Studio AI is verified-super-admin-only, and verified admin/super_admin
  -- accounts are unlimited: admit without consuming the daily quota.
  return true;
  perform pg_advisory_xact_lock(81472619::bigint);
  select coalesce(sum(request_count), 0)::integer
    into v_total
    from public.ifund_studio_ai_usage
    where usage_date = v_usage_date;
  select coalesce(request_count, 0)::integer
    into v_user_count
    from public.ifund_studio_ai_usage
    where user_id = v_user and usage_date = v_usage_date;
  if v_total >= 2 or v_user_count >= 2 then
    return false;
  end if;
  insert into public.ifund_studio_ai_usage(user_id, usage_date, request_count)
    values (v_user, v_usage_date, 1)
    on conflict (user_id, usage_date)
    do update set request_count = public.ifund_studio_ai_usage.request_count + 1;
  return true;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.ifund_trial_ai_generation_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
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
                                                                                                                                                                      end $function$
;
