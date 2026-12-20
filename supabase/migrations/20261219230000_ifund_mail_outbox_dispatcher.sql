-- Member-mail outbox dispatcher support (Phase 3, 2026-12-19).
-- Additive only. Platform-wide: any entitled member's queued mail is
-- claimable; no account or address is special-cased. Rate limits are
-- generic and enforced atomically at claim time (<=90/day global, under
-- Resend's free 100/day; <=20/day per member); excess stays 'queued'.
-- can_send_email is deliberately NOT flipped here: it flips only after
-- a proven live send. Queued copy stays honest until then.
BEGIN;

alter table public.ifund_member_mail_outbox
  add column if not exists kind text not null default 'member'
    check (kind in ('member','business')),
  add column if not exists attempts integer not null default 0,
  add column if not exists failure_reason text,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists claimed_at timestamptz,
  add column if not exists sent_at timestamptz;

create index if not exists ifund_member_mail_outbox_dispatch_idx
  on public.ifund_member_mail_outbox(status, next_attempt_at, created_at);
create index if not exists ifund_member_mail_outbox_sent_idx
  on public.ifund_member_mail_outbox(sent_at) where status = 'sent';
create index if not exists ifund_member_mail_outbox_owner_sent_idx
  on public.ifund_member_mail_outbox(owner_id, sent_at) where status = 'sent';

-- Claim queued rows for dispatch (service_role only). Atomically:
--  1. Recovers stale 'sending' claims. Recovery is only safe inside
--     the provider idempotency window (24h, key derived from row id):
--     stale claims older than that fail honestly as
--     'stale_claim_outcome_unknown' instead of risking a duplicate.
--  2. Enforces the daily caps counting today's sends plus in-flight
--     'sending' reservations, globally and per member. Rows beyond a
--     cap are simply not claimed and remain 'queued'.
--  3. Reports routing_verified per row using the same gate as inbound
--     paid campaign mail (entitlement + opt-in + routing attestation
--     for the exact from_address, owned by the row's owner). The
--     dispatcher must not send when this is false.
create or replace function public.ifund_member_mail_claim(p_limit integer default 10)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  v_day_start timestamptz :=
    date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_global_remaining integer;
  v_result jsonb;
begin
  -- Serialize dispatchers so daily-cap counting (today's sends plus
  -- in-flight reservations) cannot race a concurrent claim.
  if not pg_try_advisory_xact_lock(hashtext('ifund_member_mail_claim')) then
    return '[]'::jsonb;
  end if;

  -- 1. Stale-claim recovery / honest terminal failure.
  update public.ifund_member_mail_outbox
     set status = 'failed',
         failure_reason = 'stale_claim_outcome_unknown',
         claimed_at = null, next_attempt_at = null, updated_at = now()
   where status = 'sending'
     and coalesce(claimed_at, updated_at) < now() - interval '24 hours';
  update public.ifund_member_mail_outbox
     set status = 'failed',
         failure_reason = 'attempts_exhausted',
         claimed_at = null, next_attempt_at = null, updated_at = now()
   where status = 'sending'
     and coalesce(claimed_at, updated_at) < now() - interval '15 minutes'
     and attempts >= 5;
  update public.ifund_member_mail_outbox
     set status = 'queued',
         failure_reason = 'stale_claim_recovered',
         claimed_at = null, next_attempt_at = now(), updated_at = now()
   where status = 'sending'
     and coalesce(claimed_at, updated_at) < now() - interval '15 minutes';

  -- 2. Global daily cap: 90 sends/day (Resend free tier is 100/day).
  select 90 - count(*) into v_global_remaining
    from public.ifund_member_mail_outbox
   where status = 'sending'
      or (status = 'sent' and sent_at >= v_day_start);
  if v_global_remaining <= 0 then
    return '[]'::jsonb;
  end if;

  -- Data-modifying CTE must be top-level (not nested in coalesce()).
  with locked as (
      select id from public.ifund_member_mail_outbox
       where status = 'queued'
         and (next_attempt_at is null or next_attempt_at <= now())
       order by created_at
       limit 200
       for update skip locked
    ),
    due as (
      select o.id, o.owner_id, o.created_at,
             row_number() over (partition by o.owner_id
                                order by o.created_at) as owner_rn,
             20 - (
               select count(*) from public.ifund_member_mail_outbox s
                where s.owner_id = o.owner_id
                  and (s.status = 'sending'
                       or (s.status = 'sent' and s.sent_at >= v_day_start))
             ) as owner_remaining
        from public.ifund_member_mail_outbox o
        join locked l on l.id = o.id
    ),
    eligible as (
      select id, row_number() over (order by created_at) as global_rn
        from due
       where owner_rn <= owner_remaining
    ),
    claimed as (
      update public.ifund_member_mail_outbox o
         set status = 'sending', attempts = o.attempts + 1,
             claimed_at = now(), updated_at = now()
        from eligible e
       where o.id = e.id
         and e.global_rn <= least(
               greatest(coalesce(p_limit, 10), 1), 25, v_global_remaining)
       returning o.id, o.owner_id, o.from_address, o.to_address,
                 o.subject, o.body_text, o.in_reply_to, o.attempts, o.kind,
                 case when o.kind = 'business' then
                   -- Business mail: from must be a reserved business
                   -- address and the acting admin must STILL hold
                   -- business-mail access (ACL row or super_admin) at
                   -- dispatch time, not only when the reply queued.
                   coalesce(public.ifund_is_business_email_recipient(
                              o.from_address), false)
                   and (
                     exists (select 1 from public.ifund_admin_mail_access a
                              where a.user_id = o.owner_id)
                     or exists (select 1 from auth.users u
                                 where u.id = o.owner_id
                                   and u.raw_app_meta_data->>'role'
                                       = 'super_admin'
                                   and u.email_confirmed_at is not null
                                   and u.is_anonymous is false))
                 else exists (
                   select 1
                     from public.ifund_paid_campaign_email_inbound_recipient(
                            o.from_address) r
                    where r.owner_id = o.owner_id
                 ) end as routing_verified
    )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_result
    from claimed c;
  return v_result;
end $fn$;
revoke all on function public.ifund_member_mail_claim(integer)
  from public, anon, authenticated;
grant execute on function public.ifund_member_mail_claim(integer)
  to service_role;

-- Complete a claimed row (service_role only). Replaces the 3-arg form
-- with defaulted extra parameters so existing named-argument callers
-- keep resolving. 'sent' requires a provider message id; failure
-- reasons are short machine-readable codes (bounded, no provider body).
drop function if exists public.ifund_member_mail_complete(uuid, text, text);
create or replace function public.ifund_member_mail_complete(
  p_id uuid, p_status text,
  p_provider_message_id text default null,
  p_failure_reason text default null,
  p_next_attempt_at timestamptz default null)
returns boolean language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
  if p_status not in ('sent', 'failed', 'queued') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  if p_status = 'sent' and nullif(btrim(coalesce(p_provider_message_id, '')), '') is null then
    raise exception 'Provider message id required for sent' using errcode = '22023';
  end if;
  update public.ifund_member_mail_outbox
     set status = p_status,
         provider_message_id = case when p_status = 'sent'
                                    then left(p_provider_message_id, 200)
                                    else provider_message_id end,
         failure_reason = case when p_status = 'sent' then null
                               else left(nullif(btrim(coalesce(p_failure_reason, '')), ''), 120) end,
         next_attempt_at = case when p_status = 'queued'
                                then greatest(coalesce(p_next_attempt_at, now() + interval '5 minutes'),
                                              now() + interval '1 minute')
                                else null end,
         sent_at = case when p_status = 'sent' then now() else sent_at end,
         claimed_at = null,
         updated_at = now()
   where id = p_id and status = 'sending';
  get diagnostics v_count = row_count;
  return v_count = 1;
end $fn$;
revoke all on function public.ifund_member_mail_complete(uuid, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.ifund_member_mail_complete(uuid, text, text, text, timestamptz)
  to service_role;

-- Surface dispatch state honestly in the member's own outbox list
-- (attempts/failure reason/next retry). Same access gate as before.
create or replace function public.ifund_member_mail_list()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare
  v_uid uuid := auth.uid();
  v_access jsonb := public.ifund_member_mail_access();
begin
  if not coalesce((v_access->>'allowed')::boolean, false) then
    raise exception 'An active Premium email add-on or Unlimited inbox is required'
      using errcode = '42501';
  end if;
  return jsonb_build_object('ok', true, 'address', v_access->>'address',
    'messages', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.received_at desc)
      from (
        select i.id, i.author as sender_address, i.recipient_address,
               i.content, i.status, i.campaign_id, i.campaign_title,
               i.created_at as received_at,
               (i.status = 'done') as is_read
        from public.ifund_inbox_items i
        where i.owner_id = v_uid and i.platform = 'iFund Email'
        order by i.created_at desc limit 100
      ) m), '[]'::jsonb),
    'outbox', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from (
        select id, from_address, to_address, subject, body_text, in_reply_to,
               status, attempts, failure_reason, next_attempt_at,
               created_at
        from public.ifund_member_mail_outbox
        where owner_id = v_uid and kind = 'member'
        order by created_at desc limit 50
      ) o), '[]'::jsonb));
end $fn$;
revoke all on function public.ifund_member_mail_list()
  from public, anon, authenticated;
grant execute on function public.ifund_member_mail_list() to authenticated;

COMMIT;
