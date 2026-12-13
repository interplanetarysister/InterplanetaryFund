-- 24-hour trial for every verified member (owner directive 2026-12-13:
-- trial offered to any user, no setup fee, no upfront charge, no card).
--
-- Before this migration, ifund_agent_referral_status (20261120194050, the
-- only definition) auto-started the 24-hour trial only for members whose
-- account was created on/after ifund_agent_trial_control.launch_at
-- (2026-11-21 live), or who already held referral pending_hours. Every
-- pre-launch member was silently excluded forever.
--
-- After this migration, any active, email-verified member who has never
-- started the trial starts it exactly once (24 hours plus any banked
-- referral pending_hours) on their next referral-status call, regardless
-- of account creation date. Once-only is structural: trial_started_at is
-- set in the same update that starts the clock and is never reset, so an
-- expired trial cannot restart. The only way back to trial access after
-- expiry remains earned referral hours (+24h per qualifying referral,
-- preserved verbatim in the pending_hours branch below and in the
-- unchanged ifund_credit_published_referral trigger).
--
-- Deferral while already entitled: a member with a currently active
-- non-trial entitlement (verified paid plan, day pass) or a verified
-- admin grant does not burn their one trial while they do not need it;
-- it starts on the first status call after that entitlement lapses.
-- Members who already started a trial under the launch-date rule are
-- untouched. (Live inventory 2026-12-13: zero referral claims/rewards,
-- so no member holds a pending-hours-only trial start to reconcile.)
--
-- Unchanged: the enabled kill-switch in ifund_agent_trial_control still
-- gates everything; referral code issuance/retry; claim rules; the
-- subscription() mapping (trial = basic level 1 only while unexpired);
-- paid campaign-email eligibility, which requires a provider-verified
-- active paid subscription plus the $1 add-on and never accepts a trial
-- (ifund_campaign_email_addon_status is not touched here). No charge, no
-- card, no plan IDs, no ledger or payout changes.
-- Idempotent: create-or-replace plus restated grants; safe to re-run.

create or replace function public.ifund_agent_referral_status()
returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
 v_owner uuid:=auth.uid();
 v_created timestamptz;
 v_enabled boolean;
 v_attempt integer;
 v_row public.ifund_referral_trial_accounts%rowtype;
 v_ent jsonb;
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
 -- A 48-bit code can collide with another member's code. Retry a bounded
 -- number of times on the unique code constraint; the owner conflict is
 -- already an idempotent no-op, and an exhausted retry raises instead of
 -- silently leaving this member without a code.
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
 if v_enabled and v_row.trial_started_at is null then
   -- Any verified member may start the one 24-hour trial, whenever the
   -- account was created. Do not burn it while a paid/day-pass/admin
   -- entitlement already covers the member; subscription() reports the
   -- trial itself as status='trialing', which cannot occur before the
   -- first start, so every other active status defers the start.
   v_ent:=ifund_story_runtime.subscription();
   if not coalesce((v_ent->>'active')::boolean,false) then
     update public.ifund_referral_trial_accounts
     set trial_started_at=statement_timestamp(),
         trial_expires_at=statement_timestamp()
           + interval '24 hours'
           + (pending_hours * interval '1 hour'),
         pending_hours=0
     where owner_id=v_owner returning * into v_row;
   end if;
 elsif v_enabled and v_row.trial_started_at is not null and v_row.pending_hours>0 then
   update public.ifund_referral_trial_accounts
    set trial_expires_at=greatest(trial_expires_at,statement_timestamp())
       +(pending_hours * interval '1 hour'),pending_hours=0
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
  'trial_available',coalesce(v_enabled,false)
    and v_row.trial_started_at is null,
  'pending_hours',v_row.pending_hours,
  'successful_referrals',v_row.successful_referrals
 );
end $fn$;

revoke all on function public.ifund_agent_referral_status() from public,anon,authenticated;
grant execute on function public.ifund_agent_referral_status() to authenticated;
comment on function public.ifund_agent_referral_status() is
 'Owner-scoped referral code and one-time 24-hour verified-member trial state; any verified member who has not consumed the trial may start it once, referral hours extend it.';
