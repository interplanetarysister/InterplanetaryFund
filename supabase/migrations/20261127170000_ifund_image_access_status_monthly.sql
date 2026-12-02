-- Image access status: report the verified 50-unit monthly AI-creations
-- allowance instead of the dead rolling-week fields. Migration
-- 20261122151000 removed the 50-image rolling-week cap from the consume
-- path (the weekly count was computed and discarded, and
-- ai_image_paid_attempts is no longer written), so paid_weekly_remaining
-- drained to a permanent 50 and no UI read it. The monthly ledger
-- (20261122150000) is the paid allowance; the studio's TrialCreationBalance
-- already shows it, and this status RPC now reports the same paid-cycle
-- numbers for paid members.
-- Read-only contract preserved: this function must never call the mutating
-- referral-status RPC, so it reads the paid ledger directly instead of
-- calling ifund_ai_content_status() (which activates/extends trials).
-- Trial members get null monthly fields here; their 15-unit trial balance
-- is shown by TrialCreationBalance via ifund_ai_content_status().
create or replace function public.ifund_ai_image_access_status()
returns jsonb language plpgsql stable security definer
set search_path to '' set row_security to 'off'
as $fn$
declare
 v_owner uuid:=auth.uid();
 v_sub jsonb;
 v_is_paid boolean;
 v_payment uuid;
 v_paid_used integer:=0;
 v_control_enabled boolean:=false;
 v_trial_expires_at timestamptz;
 v_pending_hours bigint:=0;
begin
 if v_owner is null
   or not coalesce(public.ifund_member_connection_allowed(),false)
   or not coalesce(public.ifund_current_user_has_current_terms(),false)
 then raise exception 'Verified account required' using errcode='42501'; end if;
 v_sub:=ifund_story_runtime.subscription();
 v_is_paid:=v_sub->>'status'='active'
   and coalesce((v_sub->>'admin_granted')::boolean,false) is false
   and coalesce(v_sub->>'tier','free')<>'free';
 if v_is_paid then
   -- The 50-unit allowance is defined only for a verified $4.99 monthly
   -- billing receipt; other paid tiers have no ledger row to count.
   v_payment:=public.ifund_premium_ai_paid_payment_id();
   if v_payment is not null then
     select count(*)::integer into v_paid_used
     from public.ifund_paid_ai_generations
     where owner_id=v_owner and payment_id=v_payment
       and (state='completed' or (state='reserved' and reserved_until>statement_timestamp()));
   end if;
 end if;
 select c.enabled,t.trial_expires_at,t.pending_hours
   into v_control_enabled,v_trial_expires_at,v_pending_hours
 from public.ifund_agent_trial_control c
 left join public.ifund_referral_trial_accounts t on t.owner_id=v_owner
 where c.singleton is true;
 return jsonb_build_object(
   'entitled',coalesce((v_sub->>'active')::boolean,false),
   'trial_enabled',coalesce(v_control_enabled,false),
   'trial_expires_at',case
     when coalesce(v_control_enabled,false) and v_trial_expires_at>statement_timestamp()
     then v_trial_expires_at else null end,
   'pending_hours',coalesce(v_pending_hours,0),
   'tier',v_sub->>'tier',
   'status',v_sub->>'status',
   'ai_creations_limit',case when v_is_paid and v_payment is not null then 50 else null end,
   'ai_creations_used',case when v_is_paid and v_payment is not null then v_paid_used else null end,
   'ai_creations_remaining',case when v_is_paid and v_payment is not null then greatest(0,50-v_paid_used) else null end,
   'shared_daily_capacity',50,
   'per_user_daily_limit',null,
   'minimum_seconds_between_attempts',10
 );
end $fn$;
revoke all on function public.ifund_ai_image_access_status()
 from public,anon,authenticated;
grant execute on function public.ifund_ai_image_access_status()
 to authenticated;
comment on function public.ifund_ai_image_access_status() is
 'Read-only account-scoped paid image use (50 AI creations per verified monthly billing receipt) and verified trial status; it neither starts nor extends a trial and does not guarantee global provider capacity.';
