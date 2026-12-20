-- Internal mail completion (2026-12-19): business-mail reply on the
-- existing outbox, consistent business-mail ACL (readers union
-- super_admins everywhere), routing-verification writer, and terminal
-- notice fan-out. Platform-wide and role/owner based; no account is
-- special-cased. Dispatch stays disarmed and can_send_email stays
-- false until a proven live send -- replies queue honestly.
BEGIN;

alter table public.ifund_member_mail_outbox
  add column if not exists in_reply_to_admin_mail uuid
    references public.admin_inbound_email(id) on delete set null;

-- ---------------------------------------------------------- ACL alignment
-- One gate for read / mark-read / reply / outbox list: an
-- ifund_admin_mail_access row OR a verified super_admin. This matches
-- who already receives arrival notices, so nobody is notified about
-- mail the RPCs then deny them.
create or replace function public.ifund_business_mail_actor_ok(p_uid uuid)
returns boolean language sql stable security definer
set search_path='' set row_security='off' as $fn$
  select p_uid is not null and (
    exists (select 1 from public.ifund_admin_mail_access a
             where a.user_id = p_uid)
    or exists (select 1 from auth.users u
                where u.id = p_uid
                  and u.raw_app_meta_data->>'role' = 'super_admin'
                  and u.email_confirmed_at is not null
                  and u.is_anonymous is false))
$fn$;
revoke all on function public.ifund_business_mail_actor_ok(uuid)
  from public, anon, authenticated;

-- Audit actions gain the reply queue event.
alter table public.ifund_admin_mail_audit
  drop constraint if exists ifund_admin_mail_audit_action_check;
alter table public.ifund_admin_mail_audit
  add constraint ifund_admin_mail_audit_action_check
  check (action in ('list','mark_read','mark_unread','reply_queued'));

create or replace function public.ifund_admin_mail_list()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare actor uuid := auth.uid(); result jsonb;
begin
  if not public.ifund_business_mail_actor_ok(actor) then
    raise exception 'Not authorized for business mail' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.received_at desc),'[]'::jsonb)
    into result from (
      select id, recipient_address, sender_address, subject, body_text,
             received_at, is_read, delivery_status
        from public.admin_inbound_email
       order by received_at desc limit 50
    ) m;
  return result;
end $fn$;
revoke all on function public.ifund_admin_mail_list() from public, anon;
grant execute on function public.ifund_admin_mail_list() to authenticated;

create or replace function public.ifund_admin_mail_set_read(
  p_message uuid, p_read boolean default true)
returns boolean language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare actor uuid := auth.uid(); updated_count integer;
begin
  if not public.ifund_business_mail_actor_ok(actor) then
    raise exception 'Not authorized for business mail' using errcode='42501';
  end if;
  update public.admin_inbound_email
     set is_read = coalesce(p_read, true) where id = p_message;
  get diagnostics updated_count = row_count;
  if updated_count = 1 then
    insert into public.ifund_admin_mail_audit(actor_id, action, message_id)
    values (actor, case when coalesce(p_read,true)
                        then 'mark_read' else 'mark_unread' end, p_message);
  end if;
  return updated_count = 1;
end $fn$;
revoke all on function public.ifund_admin_mail_set_read(uuid,boolean)
  from public, anon;
grant execute on function public.ifund_admin_mail_set_read(uuid,boolean)
  to authenticated;

-- ------------------------------------------------------- business reply
-- Recipient and subject are derived server-side from the original
-- message; the client supplies only the body and an idempotency key.
-- The reply queues on the shared outbox as kind='business' with
-- from_address = the business address that received the original.
create or replace function public.ifund_admin_mail_reply(
  p_message uuid, p_body text, p_idempotency_key text)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  actor uuid := auth.uid();
  v_orig public.admin_inbound_email%rowtype;
  v_to text; v_subject text; v_body text := coalesce(p_body, '');
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_row public.ifund_member_mail_outbox%rowtype;
begin
  if not public.ifund_business_mail_actor_ok(actor) then
    raise exception 'Not authorized for business mail' using errcode='42501';
  end if;
  if char_length(btrim(v_body)) < 1 or char_length(v_body) > 12000
     or v_key !~ '^[A-Za-z0-9_-]{16,100}$' then
    raise exception 'Check the message and retry key' using errcode='22023';
  end if;
  select * into v_orig from public.admin_inbound_email
   where id = p_message for update;
  if not found then
    raise exception 'Business mail message not found' using errcode='42501';
  end if;
  if not coalesce(public.ifund_is_business_email_recipient(
                    lower(btrim(v_orig.recipient_address))), false) then
    raise exception 'Original recipient is not a business address'
      using errcode='22023';
  end if;
  -- Sender may be a plain address or "Name <address>".
  v_to := lower(btrim(coalesce(
    substring(v_orig.sender_address from '<([^<>@\s]+@[^<>@\s]+)>'),
    v_orig.sender_address)));
  if v_to !~ '^[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$'
     or char_length(v_to) > 254 then
    raise exception 'Original sender address cannot be replied to'
      using errcode='22023';
  end if;
  v_subject := left(case when v_orig.subject ~* '^re:' then v_orig.subject
                         else 'Re: ' || coalesce(nullif(btrim(v_orig.subject), ''),
                                                 '(No subject)') end, 240);
  insert into public.ifund_member_mail_outbox
    (owner_id, kind, in_reply_to_admin_mail, from_address, to_address,
     subject, body_text, idempotency_key)
  values (actor, 'business', v_orig.id,
          lower(btrim(v_orig.recipient_address)), v_to,
          v_subject, v_body, v_key)
  on conflict (owner_id, idempotency_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.ifund_member_mail_outbox
     where owner_id = actor and idempotency_key = v_key;
    if v_row.kind <> 'business'
       or v_row.in_reply_to_admin_mail is distinct from v_orig.id
       or v_row.body_text <> v_body then
      raise exception 'Reply idempotency conflict' using errcode='23505';
    end if;
  else
    update public.admin_inbound_email set is_read = true
     where id = v_orig.id;
    insert into public.ifund_admin_mail_audit(actor_id, action, message_id)
    values (actor, 'reply_queued', v_orig.id);
  end if;
  -- Honest state: queued, not sent, until dispatch is armed and proven.
  return jsonb_build_object('ok', true, 'id', v_row.id,
    'status', v_row.status, 'from_address', v_row.from_address,
    'to_address', v_row.to_address, 'created_at', v_row.created_at);
end $fn$;
revoke all on function public.ifund_admin_mail_reply(uuid,text,text)
  from public, anon;
grant execute on function public.ifund_admin_mail_reply(uuid,text,text)
  to authenticated;

create or replace function public.ifund_admin_mail_outbox_list()
returns jsonb language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare actor uuid := auth.uid(); result jsonb;
begin
  if not public.ifund_business_mail_actor_ok(actor) then
    raise exception 'Not authorized for business mail' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc),'[]'::jsonb)
    into result from (
      select id, from_address, to_address, subject, body_text,
             in_reply_to_admin_mail, status, attempts, failure_reason,
             next_attempt_at, created_at
        from public.ifund_member_mail_outbox
       where kind = 'business'
       order by created_at desc limit 50
    ) o;
  return result;
end $fn$;
revoke all on function public.ifund_admin_mail_outbox_list() from public, anon;
grant execute on function public.ifund_admin_mail_outbox_list() to authenticated;

-- ------------------------------------------- terminal notices: fan-out
-- Member mail notifies its owner (link /mail#outbox, unchanged).
-- Business mail notifies every business-mail reader + super_admin
-- (link /mail#business-mail), same audience as arrival notices.
create or replace function public.ifund_outbox_terminal_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  if new.status in ('sent','failed')
     and old.status is distinct from new.status then
    if coalesce(new.kind, 'member') = 'business' then
      insert into public.ifund_notifications
        (owner_id, title, body, type, link, canonical_operation_id)
      select r.user_id,
             case when new.status = 'sent'
                  then 'Business mail reply was sent'
                  else 'Business mail reply could not be sent' end,
             case when new.status = 'sent'
                  then 'The reply from ' || new.from_address || ' to ' ||
                       new.to_address || ' was sent. See business mail.'
                  else 'The reply from ' || new.from_address || ' to ' ||
                       new.to_address ||
                       ' was not sent. Open business mail to review it.' end,
             'system', '/mail#business-mail',
             'outbox-' || new.status || ':' || new.id::text || ':' ||
               r.user_id::text
        from (
          select user_id from public.ifund_admin_mail_access
          union
          select id from auth.users
           where raw_app_meta_data->>'role' = 'super_admin'
             and email_confirmed_at is not null and is_anonymous is false
        ) r
      on conflict (canonical_operation_id)
        where canonical_operation_id is not null do nothing;
    else
      insert into public.ifund_notifications
        (owner_id, title, body, type, link, canonical_operation_id)
      values (new.owner_id,
              case when new.status = 'sent'
                   then 'Your queued mail was sent'
                   else 'Your queued mail could not be sent' end,
              case when new.status = 'sent'
                   then 'The message to ' || new.to_address ||
                        ' was sent. See your outbox in Mail.'
                   else 'The message to ' || new.to_address ||
                        ' was not sent. Open your outbox in Mail to review it.'
              end,
              'system', '/mail#outbox',
              'outbox-' || new.status || ':' || new.id::text)
      on conflict (canonical_operation_id)
        where canonical_operation_id is not null do nothing;
    end if;
  end if;
  return new;
end $fn$;
revoke all on function public.ifund_outbox_terminal_notice()
  from public, anon, authenticated;

-- --------------------------------------------- routing-verification writer
-- Paid candidate gate (verbatim live definition): entitlement + opt-in
-- WITHOUT the routing check, so a first signed inbound delivery can be
-- the routing proof. Committed here so the repo matches live.
create or replace function public.ifund_paid_campaign_email_candidate(p_address text)
 returns table(owner_id uuid, campaign_id uuid, recipient_address text)
 language sql
 stable
 set search_path to ''
as $function$
  select o.owner_id,o.campaign_id,(o.local_part||'@interplanetaryfund.com')::text
  from public.ifund_campaign_email_options o
  join public.ifund_profiles p on p.id=o.owner_id
  join auth.users u on u.id=o.owner_id
  join ifund_access.member_entitlements e on e.owner_id=o.owner_id
  join ifund_ops.campaign_email_addon_billing b on b.owner_id=o.owner_id
  join ifund_ops.campaign_email_billing_plan plan on plan.singleton=true
  where p_address is not null
    and p_address=lower(btrim(p_address))
    and p_address=(o.local_part||'@interplanetaryfund.com')
    and not public.ifund_is_business_email_recipient(p_address)
    and o.opted_in=true
    and p.account_status='active'
    and p.account_deletion_pending=false
    and u.is_anonymous=false and u.email_confirmed_at is not null
    and e.status='active' and e.tier in ('basic','outreach','professional','enterprise','nonprofit') and e.provider='paypal'
    and e.verified_at is not null and e.verified_at<=now()
    and e.valid_until>now() and nullif(e.receipt_id,'') is not null
    and b.provider='paypal' and b.environment='live'
    and b.provider_plan_id=plan.provider_plan_id
    and b.amount_cents=100 and b.currency='USD'
    and b.state='active' and b.verified_at<=now()
    and b.paid_through>now()
    and nullif(b.last_provider_event_id,'') is not null
    and plan.enabled and plan.provider='paypal'
    and plan.environment='live'
    and plan.amount_cents=100 and plan.currency='USD'
    and plan.interval='monthly'
    and plan.provider_verified_at<=now()
    and plan.webhook_verified_at<=now()
    and (o.campaign_id is null or exists(
      select 1 from public.ifund_campaigns c
      where c.id=o.campaign_id and c.owner_id=o.owner_id
    ))
  limit 1
$function$;
revoke all on function public.ifund_paid_campaign_email_candidate(text)
  from public, anon, authenticated;
grant execute on function public.ifund_paid_campaign_email_candidate(text)
  to service_role;

-- Unlimited-included candidate: same shape, no add-on billing row and
-- no routing check (first signed delivery is the proof). Without this
-- branch an Unlimited mailbox could never activate: nothing set
-- options.routing_verified_at.
create or replace function public.ifund_unlimited_email_candidate(p_address text)
returns table(owner_id uuid, campaign_id uuid, recipient_address text)
language sql stable security invoker
set search_path='' as $fn$
  select o.owner_id, o.campaign_id,
         (o.local_part || '@interplanetaryfund.com')::text
  from public.ifund_campaign_email_options o
  join public.ifund_profiles p on p.id = o.owner_id
  join auth.users u on u.id = o.owner_id
  join ifund_access.member_entitlements e on e.owner_id = o.owner_id
  where p_address is not null
    and p_address = lower(btrim(p_address))
    and p_address = (o.local_part || '@interplanetaryfund.com')
    and not public.ifund_is_business_email_recipient(p_address)
    and o.opted_in = true
    and p.account_status = 'active'
    and p.account_deletion_pending = false
    and u.is_anonymous = false and u.email_confirmed_at is not null
    and e.status = 'active' and e.tier = 'unlimited'
    and e.provider = 'paypal'
    and e.verified_at is not null and e.verified_at <= now()
    and e.valid_until > now() and nullif(e.receipt_id, '') is not null
    and (o.campaign_id is null or exists (
      select 1 from public.ifund_campaigns c
       where c.id = o.campaign_id and c.owner_id = o.owner_id))
  limit 1
$fn$;
revoke all on function public.ifund_unlimited_email_candidate(text)
  from public, anon, authenticated;
grant execute on function public.ifund_unlimited_email_candidate(text)
  to service_role;

-- Ingress receipt = routing proof for the exact alias. Preserves the
-- live Basic behavior (candidate gate, immutable receipt, billing
-- routing stamp) and adds the Unlimited branch + options stamp.
create or replace function public.ifund_receive_paid_campaign_email(
  p_to text, p_from text, p_subject text, p_body text, p_message_id text)
returns uuid language plpgsql volatile security definer
set search_path='' set row_security='off' set lock_timeout='3s' as $fn$
declare
  v_to text := lower(btrim(coalesce(p_to, '')));
  v_owner uuid; v_campaign uuid; v_campaign_title text;
  v_id uuid; v_key text;
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text := coalesce(p_body, '');
  v_sender text := btrim(coalesce(p_from, ''));
  v_message_id text := btrim(coalesce(p_message_id, ''));
begin
  if v_to !~ '^[a-z][a-z0-9.-]{2,23}@interplanetaryfund[.]com$'
     or v_to like '%..%'
     or public.ifund_is_business_email_recipient(v_to)
     or v_sender = '' or char_length(v_sender) > 254
     or v_message_id = '' or char_length(v_message_id) > 254
     or char_length(v_subject) > 240 or char_length(v_body) > 11500
  then raise exception 'Mailbox unavailable' using errcode='22023'; end if;
  perform 1 from public.ifund_campaign_email_options o
   where o.local_part || '@interplanetaryfund.com' = v_to
   for update of o;
  perform 1 from ifund_ops.campaign_email_addon_billing b
   join public.ifund_campaign_email_options o on o.owner_id = b.owner_id
   where o.local_part || '@interplanetaryfund.com' = v_to
   for update of b;
  select gate.owner_id, gate.campaign_id, c.title
    into v_owner, v_campaign, v_campaign_title
    from (
      select * from public.ifund_paid_campaign_email_candidate(v_to)
      union all
      select * from public.ifund_unlimited_email_candidate(v_to)
      limit 1
    ) gate
    left join public.ifund_campaigns c
      on c.id = gate.campaign_id and c.owner_id = gate.owner_id
    limit 1;
  if v_owner is null then
    raise exception 'Mailbox unavailable' using errcode='42501';
  end if;
  v_key := 'ifund:paid-mail:v1:' ||
    encode(sha256(convert_to(v_to || E'\n' || v_message_id, 'UTF8')), 'hex');
  insert into public.ifund_inbox_items
    (owner_id, platform, type, author, content, link, status, campaign_id,
     campaign_title, recipient_address, external_message_id, connection_id,
     reply_support, mailbox_priority, canonical_operation_id)
  values
    (v_owner, 'iFund Email', 'message', left(v_sender, 200),
     left('Subject: ' || v_subject || E'\n\n' || v_body, 12000),
     '/mail', 'open', v_campaign, left(v_campaign_title, 240), v_to,
     v_message_id, 'ifund-paid-email', 'unsupported', 'normal', v_key)
  on conflict (canonical_operation_id)
    where canonical_operation_id is not null do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.ifund_inbox_items i
     where i.canonical_operation_id = v_key
       and i.owner_id = v_owner and i.recipient_address = v_to
       and i.external_message_id = v_message_id;
  end if;
  if v_id is null then
    raise exception 'Mailbox receipt unavailable' using errcode='23505';
  end if;
  -- Signed delivery to the exact alias is the routing proof; stamp
  -- whichever record the activation gate reads (never before proof).
  update public.ifund_campaign_email_options
     set routing_verified_at = coalesce(routing_verified_at, now())
   where owner_id = v_owner;
  update ifund_ops.campaign_email_addon_billing
     set routing_verified_at = coalesce(routing_verified_at, now())
   where owner_id = v_owner;
  return v_id;
end $fn$;
revoke all on function public.ifund_receive_paid_campaign_email(text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.ifund_receive_paid_campaign_email(text,text,text,text,text)
  to service_role;

-- Admin attestation path for the case where routing is proven out of
-- band (e.g. a Cloudflare Email Routing test delivery that cannot yet
-- land because entitlement was fixed afterwards). Requires a named
-- verified super_admin (or service_role) plus recorded evidence, and
-- the alias must already pass an entitlement candidate gate. Never
-- auto-verifies; every attestation is audited below.
create table if not exists public.ifund_email_routing_attestations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  address text not null,
  attested_by uuid references auth.users(id) on delete set null,
  evidence text not null check (char_length(btrim(evidence)) between 10 and 500),
  created_at timestamptz not null default now()
);
alter table public.ifund_email_routing_attestations enable row level security;
revoke all on public.ifund_email_routing_attestations
  from public, anon, authenticated;

create or replace function public.ifund_attest_email_routing(
  p_address text, p_evidence text)
returns jsonb language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare
  v_address text := lower(btrim(coalesce(p_address, '')));
  v_owner uuid; v_actor uuid := auth.uid();
begin
  if not (coalesce(auth.role(), ' ') = 'service_role'
          or coalesce(public.ifund_current_user_is_verified_super_admin(),
                      false)) then
    raise exception 'Super-administrator access required'
      using errcode='42501';
  end if;
  if p_evidence is null
     or char_length(btrim(p_evidence)) not between 10 and 500 then
    raise exception 'Routing evidence (10-500 characters) is required'
      using errcode='22023';
  end if;
  select gate.owner_id into v_owner from (
    select owner_id from public.ifund_paid_campaign_email_candidate(v_address)
    union all
    select owner_id from public.ifund_unlimited_email_candidate(v_address)
    limit 1
  ) gate;
  if v_owner is null then
    raise exception 'Address is not an entitled opted-in mailbox'
      using errcode='42501';
  end if;
  insert into public.ifund_email_routing_attestations
    (owner_id, address, attested_by, evidence)
  values (v_owner, v_address, v_actor, btrim(p_evidence));
  update public.ifund_campaign_email_options
     set routing_verified_at = coalesce(routing_verified_at, now())
   where owner_id = v_owner;
  update ifund_ops.campaign_email_addon_billing
     set routing_verified_at = coalesce(routing_verified_at, now())
   where owner_id = v_owner;
  return jsonb_build_object('ok', true, 'address', v_address,
                            'routing_verified', true);
end $fn$;
revoke all on function public.ifund_attest_email_routing(text,text)
  from public, anon;
grant execute on function public.ifund_attest_email_routing(text,text)
  to authenticated;

COMMIT;
