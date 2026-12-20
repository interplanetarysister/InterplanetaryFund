-- Mail/notifications repair (2026-12-19, owner directive): admin
-- notifications, mail-arrival notices, and an issue lifecycle with
-- repair confirmations. Additive only. Every notice links to the proof
-- item or the page where it can be repaired. Confirmations are inserted
-- ONLY on the verified transition, which requires an internal proof
-- link and a verification note -- no "fixed" claim without evidence.
-- Outbound dispatch/provider is deliberately untouched (owner decision
-- pending); queued mail copy stays honest.

-- Internal fan-out helper: verified super_admins by app_metadata role
-- (never email matching). Not callable by any client role.
create or replace function public.ifund_notify_super_admins(
  p_title text, p_body text, p_link text, p_key text)
returns integer language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
  insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
  select u.id, left(p_title,200), left(p_body,4000), 'system', p_link,
         p_key || ':' || u.id::text
  from auth.users u
  where u.raw_app_meta_data->>'role' = 'super_admin'
    and u.email_confirmed_at is not null
    and u.is_anonymous is false
  on conflict (canonical_operation_id)
    where canonical_operation_id is not null do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $fn$;
revoke all on function public.ifund_notify_super_admins(text,text,text,text)
  from public, anon, authenticated;

-- 1. New business mail -> approved business-mail readers + super_admins,
--    linking to the business-mail section (the proof).
create or replace function public.ifund_admin_mail_arrival_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
  select r.user_id, 'New business mail received',
         'Business mail arrived for ' || coalesce(new.recipient_address,'IFund') ||
         coalesce(' — subject: ' || left(new.subject,120), '') ||
         '. Open Mail to read it.',
         'system', '/mail#business-mail',
         'admin-mail-arrival:' || new.id::text || ':' || r.user_id::text
  from (
    select user_id from public.ifund_admin_mail_access
    union
    select id from auth.users
     where raw_app_meta_data->>'role' = 'super_admin'
       and email_confirmed_at is not null and is_anonymous is false
  ) r
  on conflict (canonical_operation_id)
    where canonical_operation_id is not null do nothing;
  return new;
end $fn$;
revoke all on function public.ifund_admin_mail_arrival_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_admin_mail_arrival_notice on public.admin_inbound_email;
create trigger ifund_admin_mail_arrival_notice
  after insert on public.admin_inbound_email
  for each row execute function public.ifund_admin_mail_arrival_notice();

-- 2. New member/imported inbox item -> owner notice (badge), link /mail.
create or replace function public.ifund_inbox_arrival_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  if new.owner_id is not null then
    insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
    values (new.owner_id, 'New mail in your inbox',
            'A new ' || coalesce(new.platform,'IFund') ||
            ' message arrived. Open Mail to read it.',
            'system', '/mail',
            'inbox-arrival:' || new.id::text)
    on conflict (canonical_operation_id)
      where canonical_operation_id is not null do nothing;
  end if;
  return new;
end $fn$;
revoke all on function public.ifund_inbox_arrival_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_inbox_arrival_notice on public.ifund_inbox_items;
create trigger ifund_inbox_arrival_notice
  after insert on public.ifund_inbox_items
  for each row execute function public.ifund_inbox_arrival_notice();

-- 3. Moderation report opened -> super_admins, link to the repair queue.
create or replace function public.ifund_moderation_report_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  perform public.ifund_notify_super_admins(
    'Community post reported',
    'A community post was reported and is waiting in the moderation queue.',
    '/admin?tab=social-moderation',
    'moderation-report:' || new.id::text);
  return new;
end $fn$;
revoke all on function public.ifund_moderation_report_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_moderation_report_notice on public.ifund_social_reports;
create trigger ifund_moderation_report_notice
  after insert on public.ifund_social_reports
  for each row execute function public.ifund_moderation_report_notice();

-- 4. Support request opened -> super_admins, link to the tickets page.
create or replace function public.ifund_support_request_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  perform public.ifund_notify_super_admins(
    'New support request',
    'A member opened a support request' ||
      coalesce(': ' || left(new.subject,120), '') ||
      '. Open Help tickets to respond.',
    '/help?tab=tickets',
    'support-request:' || new.id::text);
  return new;
end $fn$;
revoke all on function public.ifund_support_request_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_support_request_notice on public.ifund_support_ticket;
create trigger ifund_support_request_notice
  after insert on public.ifund_support_ticket
  for each row execute function public.ifund_support_request_notice();

-- 5. Member support reply -> super_admins (admin replies already notify
--    the member via ifund_add_support_reply, link /support).
create or replace function public.ifund_support_member_reply_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  if new.author_role = 'member' then
    perform public.ifund_notify_super_admins(
      'Support reply from a member',
      'A member replied on their support request. Open Help tickets to respond.',
      '/help?tab=tickets',
      'support-member-reply:' || new.id::text);
  end if;
  return new;
end $fn$;
revoke all on function public.ifund_support_member_reply_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_support_member_reply_notice on public.ifund_support_replies;
create trigger ifund_support_member_reply_notice
  after insert on public.ifund_support_replies
  for each row execute function public.ifund_support_member_reply_notice();

-- 6. Outbox terminal states -> owner notice linking to the outbox.
--    (Dispatcher/provider still pending owner decision; this only fires
--    if a future dispatcher records sent/failed -- never fakes a send.)
create or replace function public.ifund_outbox_terminal_notice()
returns trigger language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
begin
  if new.status in ('sent','failed') and old.status is distinct from new.status then
    insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
    values (new.owner_id,
            case when new.status='sent' then 'Your queued mail was sent'
                 else 'Your queued mail could not be sent' end,
            case when new.status='sent'
                 then 'The message to ' || new.to_address || ' was sent. See your outbox in Mail.'
                 else 'The message to ' || new.to_address ||
                      ' was not sent. Open your outbox in Mail to review it.' end,
            'system', '/mail#outbox',
            'outbox-' || new.status || ':' || new.id::text)
    on conflict (canonical_operation_id)
      where canonical_operation_id is not null do nothing;
  end if;
  return new;
end $fn$;
revoke all on function public.ifund_outbox_terminal_notice()
  from public, anon, authenticated;
drop trigger if exists ifund_outbox_terminal_notice on public.ifund_member_mail_outbox;
create trigger ifund_outbox_terminal_notice
  after update of status on public.ifund_member_mail_outbox
  for each row execute function public.ifund_outbox_terminal_notice();

-- 7. Issue lifecycle: found -> repairing -> repaired -> verified.
create table if not exists public.ifund_issue_events (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  detail text check (detail is null or char_length(detail) <= 4000),
  status text not null default 'found'
    check (status in ('found','repairing','repaired','verified')),
  proof_url text check (proof_url is null or proof_url ~ '^/[a-z0-9][a-z0-9/_?=&#-]{0,255}$'),
  verification_note text check (verification_note is null
    or char_length(btrim(verification_note)) between 10 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_at timestamptz,
  check (status <> 'verified'
    or (proof_url is not null and verification_note is not null
        and verified_at is not null))
);
alter table public.ifund_issue_events enable row level security;
revoke all on public.ifund_issue_events from public, anon, authenticated;

create or replace function public.ifund_issue_report(
  p_title text, p_detail text default null, p_proof_url text default null)
returns uuid language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null or not exists (
    select 1 from auth.users u where u.id = v_uid
      and u.is_anonymous is false and u.email_confirmed_at is not null)
  then raise exception 'Confirmed account required' using errcode='42501'; end if;
  if p_title is null or char_length(btrim(p_title)) not between 3 and 200
     or (p_detail is not null and char_length(p_detail) > 4000)
     or (p_proof_url is not null
         and p_proof_url !~ '^/[a-z0-9][a-z0-9/_?=&#-]{0,255}$')
  then raise exception 'Invalid issue report' using errcode='22023'; end if;
  if (select count(*) from public.ifund_issue_events e
      where e.reporter_id = v_uid and e.created_at > now() - interval '1 hour') >= 10
  then raise exception 'Too many reports; please try later' using errcode='22023'; end if;
  insert into public.ifund_issue_events(reporter_id,title,detail,proof_url)
  values (v_uid, btrim(p_title), p_detail, p_proof_url)
  returning id into v_id;
  perform public.ifund_notify_super_admins(
    'Issue reported: ' || left(btrim(p_title),120),
    'A member reported an issue. Open the admin audit tab to track its repair.',
    '/admin?tab=audit', 'issue-found:' || v_id::text);
  return v_id;
end $fn$;
revoke all on function public.ifund_issue_report(text,text,text) from public, anon;
grant execute on function public.ifund_issue_report(text,text,text) to authenticated;

-- Transitions are super_admin / service-role only. The verified
-- transition is the ONLY path that sends repair confirmations, and it
-- refuses without an internal proof link + verification note.
create or replace function public.ifund_issue_transition(
  p_issue uuid, p_status text,
  p_proof_url text default null, p_verification_note text default null)
returns text language plpgsql volatile security definer
set search_path='' set row_security='off' as $fn$
declare v_row public.ifund_issue_events%rowtype;
begin
  if not (coalesce(auth.role(),' ') = 'service_role'
          or coalesce(public.ifund_current_user_is_verified_super_admin(),false))
  then raise exception 'Super-administrator access required' using errcode='42501'; end if;
  if p_status not in ('repairing','repaired','verified')
  then raise exception 'Invalid issue status' using errcode='22023'; end if;
  select * into v_row from public.ifund_issue_events where id = p_issue for update;
  if not found then raise exception 'Issue unavailable' using errcode='42501'; end if;
  if v_row.status = 'verified' and p_status <> 'verified'
  then raise exception 'Verified issues cannot move backwards' using errcode='22023'; end if;
  if p_status = 'verified' then
    if coalesce(p_proof_url, v_row.proof_url) is null
       or coalesce(p_proof_url, v_row.proof_url) !~ '^/[a-z0-9][a-z0-9/_?=&#-]{0,255}$'
       or p_verification_note is null
       or char_length(btrim(p_verification_note)) not between 10 and 2000
    then raise exception 'Verified requires an internal proof link and verification note'
      using errcode='22023'; end if;
  end if;
  update public.ifund_issue_events set
    status = p_status,
    proof_url = coalesce(p_proof_url, proof_url),
    verification_note = coalesce(p_verification_note, verification_note),
    verified_at = case when p_status='verified'
                       then coalesce(verified_at, now()) else verified_at end,
    updated_at = now()
  where id = p_issue
  returning * into v_row;
  if p_status = 'verified' then
    if v_row.reporter_id is not null then
      insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
      values (v_row.reporter_id,
              'Repair confirmed: ' || left(v_row.title,120),
              'The issue you reported has been repaired and verified: ' ||
                left(v_row.verification_note,500) ||
                ' Open the linked page to see the proof.',
              'system', v_row.proof_url,
              'issue-verified:' || v_row.id::text || ':' || v_row.reporter_id::text)
      on conflict (canonical_operation_id)
        where canonical_operation_id is not null do nothing;
    end if;
    perform public.ifund_notify_super_admins(
      'Repair confirmed: ' || left(v_row.title,120),
      'Verified repair: ' || left(v_row.verification_note,500),
      v_row.proof_url, 'issue-verified:' || v_row.id::text);
  end if;
  return v_row.status;
end $fn$;
revoke all on function public.ifund_issue_transition(uuid,text,text,text)
  from public, anon;
grant execute on function public.ifund_issue_transition(uuid,text,text,text)
  to authenticated;

create or replace function public.ifund_issue_list()
returns table(id uuid,title text,status text,proof_url text,
              verification_note text,created_at timestamptz,verified_at timestamptz)
language plpgsql stable security definer
set search_path='' set row_security='off' as $fn$
declare v_uid uuid := auth.uid(); v_admin boolean;
begin
  if v_uid is null then raise exception 'Sign in required' using errcode='42501'; end if;
  v_admin := coalesce(public.ifund_current_user_is_verified_super_admin(),false);
  return query
    select e.id,e.title,e.status,e.proof_url,e.verification_note,
           e.created_at,e.verified_at
    from public.ifund_issue_events e
    where v_admin or e.reporter_id = v_uid
    order by e.created_at desc limit 100;
end $fn$;
revoke all on function public.ifund_issue_list() from public, anon;
grant execute on function public.ifund_issue_list() to authenticated;
