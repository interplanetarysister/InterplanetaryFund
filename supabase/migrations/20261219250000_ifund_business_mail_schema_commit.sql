-- Commit live-only business-mail schema to the repo (2026-12-19).
-- These objects already exist on ssibsfmtodgximseeqsv (dumped read-only
-- 2026-12-19, audit Appendix A + pg_get_functiondef); every statement is
-- idempotent so applying this live is a no-op for existing objects.
-- The one NEW object is the @mail visibility sync at the end: anything
-- landing in business_mail.messages becomes owner-visible in
-- ifund_inbox_items (arrival notice fires from the existing trigger),
-- or the insert fails closed. No invisible landing.
BEGIN;

-- Reserved business-address predicate (verbatim live definition).
create or replace function public.ifund_is_business_email_recipient(p_address text)
 returns boolean
 language sql
 immutable strict
 set search_path to ''
as $function$
 select p_address=lower(btrim(p_address))
 and p_address ~ '^[^[:space:]@<>[:cntrl:]]{1,64}@interplanetaryfund[.]com$'
 and p_address !~ '^verify-[a-f0-9]{32}@interplanetaryfund[.]com$'
 and (split_part(p_address,'@',1) in ('user','admin','administrator','support','security','abuse','billing','payments','paypal','postmaster','webmaster','contact','help','legal','privacy','donations','fund','funds','ifund','interplanetaryfund','team','staff','noreply','no-reply','system','notifications','official','press','info','sales','hello','signup','register','root','accounts','users','judge','judges','demo','demos','campaign','campaigns','donate','donor','donors','fundraising','owner','owners','office','inbox','mailer','email','mail','webhooks','webhook','reports','verification','verify','confirm','billingteam','adminteam','supportteam','customerservice','helpdesk','reply','answers','developer','partner','crowdfund')
 or split_part(p_address,'@',1) ~ '^(?:admin|support|security|abuse|staff|help|legal|privacy|team|official|payments|paypal|postmaster|webmaster|ifund|interplanetaryfund|user|judge|demo|donor|billing|verification|verify|no-reply|noreply|developer|partner|crowdfund)(?:[.-]|[0-9])')
$function$;
revoke all on function public.ifund_is_business_email_recipient(text)
  from public, anon, authenticated;

-- Business-mail store + ACL + audit (live-only until now).
create table if not exists public.admin_inbound_email (
  id uuid primary key default gen_random_uuid(),
  recipient_address text not null check (
    lower(split_part(recipient_address, '@', 2)) = 'interplanetaryfund.com'
    and length(split_part(recipient_address, '@', 1)) between 1 and 64
    and recipient_address not like '% %'),
  sender_address text not null,
  message_id text,
  subject text not null default '',
  body_text text not null default '',
  received_at timestamptz not null default now(),
  is_read boolean not null default false,
  priority text not null default 'normal'
    check (priority in ('normal','priority')),
  provider_id text,
  delivery_status text not null default 'received'
    check (delivery_status in ('received','quarantined')),
  created_at timestamptz not null default now()
);
alter table public.admin_inbound_email enable row level security;
revoke all on public.admin_inbound_email from public, anon, authenticated;

create table if not exists public.ifund_admin_mail_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by text not null default 'owner_verified'
);
alter table public.ifund_admin_mail_access enable row level security;
revoke all on public.ifund_admin_mail_access from public, anon, authenticated;

create table if not exists public.ifund_admin_mail_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  action text not null check (action in ('list','mark_read','mark_unread')),
  message_id uuid,
  occurred_at timestamptz not null default now()
);
alter table public.ifund_admin_mail_audit enable row level security;
revoke all on public.ifund_admin_mail_audit from public, anon, authenticated;

-- Legacy @mail.interplanetaryfund.com schema (audit Appendix A).
create schema if not exists business_mail;

create table if not exists business_mail.mailboxes (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  owner_user_id text not null,
  local_part text not null check (local_part ~ '^[a-z0-9][a-z0-9._-]{0,62}$'),
  domain text not null default 'mail.interplanetaryfund.com'
    check (domain = 'mail.interplanetaryfund.com'),
  status text not null default 'reserved'
    check (status in ('reserved','active','suspended','closed')),
  entitlement_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_until timestamptz,
  grace_until timestamptz,
  stored_bytes bigint not null default 0 check (stored_bytes >= 0),
  overflow_started_at timestamptz,
  unique (domain, local_part)
);

create table if not exists business_mail.addresses (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null references business_mail.mailboxes(id),
  local_part text not null check (local_part ~ '^[a-z0-9][a-z0-9._-]{0,62}$'),
  domain text not null default 'mail.interplanetaryfund.com'
    check (domain = 'mail.interplanetaryfund.com'),
  status text not null default 'reserved'
    check (status in ('reserved','active','disabled')),
  created_at timestamptz not null default now(),
  unique (domain, local_part)
);
create index if not exists addresses_mailbox_id_idx
  on business_mail.addresses(mailbox_id);

create table if not exists business_mail.messages (
  id uuid primary key default gen_random_uuid(),
  mailbox_id uuid not null references business_mail.mailboxes(id),
  provider_message_id text,
  direction text not null check (direction in ('incoming','outgoing')),
  envelope_from text not null,
  envelope_to text not null,
  subject text,
  body_object_key text,
  attachment_count integer not null default 0 check (attachment_count >= 0),
  received_at timestamptz not null default now(),
  state text not null default 'received'
    check (state in ('received','quarantined','queued','sent','failed')),
  created_at timestamptz not null default now(),
  body_text text check (body_text is null or length(body_text) <= 12000),
  stored_bytes bigint not null default 0 check (stored_bytes >= 0),
  unique (mailbox_id, provider_message_id)
);
create index if not exists business_mail_messages_mailbox_received
  on business_mail.messages(mailbox_id, received_at desc);

create table if not exists business_mail.delivery_events (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references business_mail.messages(id),
  event_kind text not null,
  event_time timestamptz not null default now(),
  provider_reference text,
  sanitized_detail jsonb not null default '{}'::jsonb
);
create index if not exists delivery_events_message_id_idx
  on business_mail.delivery_events(message_id);

alter table business_mail.mailboxes       enable row level security;
alter table business_mail.addresses       enable row level security;
alter table business_mail.messages        enable row level security;
alter table business_mail.delivery_events enable row level security;
revoke all on all tables in schema business_mail from public, anon, authenticated;
grant all on all tables in schema business_mail to service_role;

-- Receive functions (verbatim live definitions via pg_get_functiondef).
create or replace function business_mail.receive_signed_member_message(p_to text, p_from text, p_subject text, p_body text, p_message_id text)
 returns uuid
 language plpgsql
 set search_path to 'pg_catalog', 'business_mail'
as $function$
declare
  m business_mail.mailboxes%rowtype;
  v_id uuid;
  bytes bigint;
  limit_bytes constant bigint := 104857600;
  overflow_bytes constant bigint := 10485760;
begin
  if p_to !~ '^[a-z0-9][a-z0-9._-]{0,62}@mail[.]interplanetaryfund[.]com$' then
    raise exception 'INVALID_RECIPIENT';
  end if;
  if length(p_from)>254 or length(p_message_id)>254 or length(p_subject)>240 or length(p_body)>12000 then
    raise exception 'INVALID_MESSAGE';
  end if;
  select b.* into m
  from business_mail.addresses a
  join business_mail.mailboxes b on b.id=a.mailbox_id
  where a.local_part||'@'||a.domain=p_to
    and a.status='active'
    and b.status in ('active','suspended')
    and b.entitlement_verified_at is not null
    and (b.paid_until>now() or b.grace_until>now())
  for update of b;
  if not found then raise exception 'INACTIVE_MAILBOX'; end if;
  select id into v_id from business_mail.messages
  where mailbox_id=m.id and provider_message_id=p_message_id;
  if v_id is not null then return v_id; end if;
  bytes := octet_length(coalesce(p_body,''))+octet_length(coalesce(p_subject,''))+
           octet_length(coalesce(p_from,''))+octet_length(p_to);
  if m.stored_bytes>=limit_bytes and
     (m.overflow_started_at is null or m.overflow_started_at+interval '7 days'<=now()) then
    raise exception 'MAILBOX_FULL';
  end if;
  if m.stored_bytes+bytes>limit_bytes+overflow_bytes then raise exception 'MAILBOX_FULL'; end if;
  insert into business_mail.messages(
    mailbox_id,provider_message_id,direction,envelope_from,envelope_to,subject,body_text,state,stored_bytes
  ) values (m.id,p_message_id,'incoming',p_from,p_to,p_subject,p_body,'received',bytes)
  returning id into v_id;
  update business_mail.mailboxes
  set stored_bytes=stored_bytes+bytes,
      overflow_started_at=case when stored_bytes+bytes>limit_bytes then coalesce(overflow_started_at,now()) else null end,
      updated_at=now()
  where id=m.id;
  return v_id;
end
$function$;
revoke all on function business_mail.receive_signed_member_message(text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function business_mail.receive_signed_member_message(text,text,text,text,text)
  to service_role;

create or replace function public.ifund_receive_member_email(p_to text, p_from text, p_subject text, p_body text, p_message_id text)
 returns uuid
 language sql
 set search_path to 'pg_catalog', 'business_mail'
as $function$
  select business_mail.receive_signed_member_message(p_to,p_from,p_subject,p_body,p_message_id)
$function$;
revoke all on function public.ifund_receive_member_email(text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.ifund_receive_member_email(text,text,text,text,text)
  to service_role;

-- @mail visibility sync (NEW): an incoming business_mail message is
-- mirrored owner-scoped into ifund_inbox_items in the same transaction,
-- so the universal inbox + arrival notice cover it. If the mailbox
-- owner cannot be resolved to a real account, the insert fails closed
-- (ingress rejects) instead of landing invisibly.
create or replace function business_mail.sync_message_to_inbox()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_owner_text text; v_owner uuid;
begin
  if new.direction <> 'incoming' then return new; end if;
  select owner_user_id into v_owner_text
    from business_mail.mailboxes where id = new.mailbox_id;
  if v_owner_text is null
     or v_owner_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'MAILBOX_OWNER_UNRESOLVED' using errcode = '42501';
  end if;
  v_owner := v_owner_text::uuid;
  if not exists (select 1 from auth.users u where u.id = v_owner) then
    raise exception 'MAILBOX_OWNER_UNRESOLVED' using errcode = '42501';
  end if;
  insert into public.ifund_inbox_items
    (owner_id, platform, type, author, content, link, status,
     recipient_address, external_message_id, connection_id,
     reply_support, mailbox_priority, canonical_operation_id)
  values
    (v_owner, 'iFund Email', 'message', left(new.envelope_from, 200),
     left('Subject: ' || coalesce(new.subject, '') || E'\n\n' ||
          coalesce(new.body_text, ''), 12000),
     '/mail', 'open', new.envelope_to, new.provider_message_id,
     'ifund-mail-subdomain', 'unsupported', 'normal',
     'ifund:mail-subdomain:v1:' || new.id::text)
  on conflict (canonical_operation_id)
    where canonical_operation_id is not null do nothing;
  return new;
end $fn$;
revoke all on function business_mail.sync_message_to_inbox()
  from public, anon, authenticated;
drop trigger if exists business_mail_sync_to_inbox on business_mail.messages;
create trigger business_mail_sync_to_inbox
  after insert on business_mail.messages
  for each row execute function business_mail.sync_message_to_inbox();

COMMIT;
