-- Inbox reply completion + post scheduling (owner directive 2026-12-17).
-- Additive only. Scheduling: owner-scoped queue; dispatch claims due rows
-- and publishes through the existing publish worker/receipts. Mail:
-- service-only outbox claim/complete for a verified outbound dispatcher;
-- rows stay 'queued' until a provider actually accepts them.
BEGIN;
create table if not exists public.ifund_scheduled_posts(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 campaign_id uuid references public.ifund_campaigns(id) on delete set null,
 provider text not null check(provider='facebook_pages'),
 target_id text,
 text text not null check(char_length(btrim(text)) between 1 and 2000),
 link text check(link is null or link ~ '^https://'),
 scheduled_at timestamptz not null,
 status text not null default 'queued' check(status in('queued','posting','posted','failed','cancelled')),
 operation_id text not null unique,
 attempts integer not null default 0,
 last_error text, provider_post_id text, post_url text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists ifund_scheduled_posts_due_idx on public.ifund_scheduled_posts(status,scheduled_at);
create index if not exists ifund_scheduled_posts_owner_idx on public.ifund_scheduled_posts(owner_id,scheduled_at);
alter table public.ifund_scheduled_posts enable row level security;
revoke all on public.ifund_scheduled_posts from public,anon,authenticated;

create or replace function public.ifund_schedule_post(p_campaign_id uuid,p_provider text,p_target_id text,p_text text,p_link text,p_scheduled_at timestamptz,p_operation_id text)
returns jsonb language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_uid uuid:=auth.uid(); v_sub jsonb; v_row public.ifund_scheduled_posts%rowtype;
begin
 if v_uid is null or not coalesce(public.ifund_current_account_is_active(),false) then raise exception 'Active account required' using errcode='42501'; end if;
 begin v_sub:=public.ifund_story_subscription(); exception when others then v_sub:=null; end;
 if not (coalesce((v_sub->>'admin_granted')::boolean,false) or (coalesce((v_sub->>'active')::boolean,false) and coalesce((v_sub->>'level')::integer,0)>=1)) then
  raise exception 'Scheduling is a Premium feature for paid subscribers.' using errcode='42501'; end if;
 if p_provider<>'facebook_pages' or p_scheduled_at is null or p_scheduled_at<now()+interval '1 minute' or p_scheduled_at>now()+interval '366 days'
  or char_length(btrim(coalesce(p_text,'')))<1 or char_length(p_text)>2000
  or (p_link is not null and p_link !~ '^https://') or coalesce(p_operation_id,'') !~ '^[A-Za-z0-9_-]{16,100}$' then
  raise exception 'Check the post, provider, and scheduled time' using errcode='22023'; end if;
 if p_campaign_id is not null and not exists(select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=v_uid) then
  raise exception 'Choose an owned campaign' using errcode='22023'; end if;
 insert into public.ifund_scheduled_posts(owner_id,campaign_id,provider,target_id,text,link,scheduled_at,operation_id)
 values(v_uid,p_campaign_id,p_provider,nullif(btrim(coalesce(p_target_id,'')),''),btrim(p_text),p_link,p_scheduled_at,p_operation_id)
 on conflict(operation_id) do nothing returning * into v_row;
 if v_row.id is null then select * into v_row from public.ifund_scheduled_posts where operation_id=p_operation_id and owner_id=v_uid; end if;
 if v_row.id is null then raise exception 'Scheduling conflict' using errcode='23505'; end if;
 return jsonb_build_object('ok',true,'id',v_row.id,'status',v_row.status,'scheduled_at',v_row.scheduled_at,'provider',v_row.provider);
end $fn$;
revoke all on function public.ifund_schedule_post(uuid,text,text,text,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.ifund_schedule_post(uuid,text,text,text,text,timestamptz,text) to authenticated;

create or replace function public.ifund_my_scheduled_posts()
returns jsonb language plpgsql stable security definer set search_path='' set row_security='off' as $fn$
begin
 if auth.uid() is null or not coalesce(public.ifund_current_account_is_active(),false) then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(s) order by s.scheduled_at) from(
  select id,campaign_id,provider,target_id,text,link,scheduled_at,status,attempts,last_error,provider_post_id,post_url,created_at
  from public.ifund_scheduled_posts where owner_id=auth.uid() order by scheduled_at desc limit 100)s),'[]'::jsonb);
end $fn$;
revoke all on function public.ifund_my_scheduled_posts() from public,anon,authenticated;
grant execute on function public.ifund_my_scheduled_posts() to authenticated;

create or replace function public.ifund_cancel_scheduled_post(p_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
 update public.ifund_scheduled_posts set status='cancelled',updated_at=now()
  where id=p_id and owner_id=auth.uid() and status='queued';
 get diagnostics v_count=row_count; return v_count=1;
end $fn$;
revoke all on function public.ifund_cancel_scheduled_post(uuid) from public,anon,authenticated;
grant execute on function public.ifund_cancel_scheduled_post(uuid) to authenticated;

-- Claim own due rows for dispatch (member session; publish uses member token).
create or replace function public.ifund_claim_due_scheduled_posts(p_limit integer default 5)
returns jsonb language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
begin
 if auth.uid() is null or not coalesce(public.ifund_current_account_is_active(),false) then raise exception 'Active account required' using errcode='42501'; end if;
 return coalesce((with due as(select id from public.ifund_scheduled_posts
     where owner_id=auth.uid() and status='queued' and scheduled_at<=now()
     order by scheduled_at limit least(greatest(coalesce(p_limit,5),1),10) for update skip locked),
  claimed as(update public.ifund_scheduled_posts sp set status='posting',attempts=sp.attempts+1,updated_at=now()
   from due where sp.id=due.id
   returning sp.id,sp.campaign_id,sp.provider,sp.target_id,sp.text,sp.link,sp.scheduled_at,sp.operation_id,sp.attempts)
  select jsonb_agg(to_jsonb(c)) from claimed c),'[]'::jsonb);
end $fn$;
revoke all on function public.ifund_claim_due_scheduled_posts(integer) from public,anon,authenticated;
grant execute on function public.ifund_claim_due_scheduled_posts(integer) to authenticated;

create or replace function public.ifund_complete_scheduled_post(p_id uuid,p_status text,p_provider_post_id text default null,p_post_url text default null,p_error text default null)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
 if p_status not in('posted','failed','queued') then raise exception 'Invalid status' using errcode='22023'; end if;
 update public.ifund_scheduled_posts set status=p_status,provider_post_id=p_provider_post_id,post_url=p_post_url,
  last_error=left(p_error,500),updated_at=now()
  where id=p_id and owner_id=auth.uid() and status='posting';
 get diagnostics v_count=row_count; return v_count=1;
end $fn$;
revoke all on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ifund_complete_scheduled_post(uuid,text,text,text,text) to authenticated;

-- Mail outbox: member cancel + service-only dispatcher claim/complete.
create or replace function public.ifund_member_mail_cancel(p_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
 update public.ifund_member_mail_outbox set status='cancelled',updated_at=now()
  where id=p_id and owner_id=auth.uid() and status='queued';
 get diagnostics v_count=row_count; return v_count=1;
end $fn$;
revoke all on function public.ifund_member_mail_cancel(uuid) from public,anon,authenticated;
grant execute on function public.ifund_member_mail_cancel(uuid) to authenticated;

create or replace function public.ifund_member_mail_claim(p_limit integer default 10)
returns jsonb language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
begin
 return coalesce((with due as(select id from public.ifund_member_mail_outbox where status='queued'
     order by created_at limit least(greatest(coalesce(p_limit,10),1),25) for update skip locked),
  claimed as(update public.ifund_member_mail_outbox o set status='sending',updated_at=now()
   from due where o.id=due.id
   returning o.id,o.owner_id,o.from_address,o.to_address,o.subject,o.body_text,o.in_reply_to)
  select jsonb_agg(to_jsonb(c)) from claimed c),'[]'::jsonb);
end $fn$;
revoke all on function public.ifund_member_mail_claim(integer) from public,anon,authenticated;
grant execute on function public.ifund_member_mail_claim(integer) to service_role;

create or replace function public.ifund_member_mail_complete(p_id uuid,p_status text,p_provider_message_id text default null)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $fn$
declare v_count integer;
begin
 if p_status not in('sent','failed','queued') then raise exception 'Invalid status' using errcode='22023'; end if;
 update public.ifund_member_mail_outbox set status=p_status,provider_message_id=p_provider_message_id,updated_at=now()
  where id=p_id and status='sending';
 get diagnostics v_count=row_count; return v_count=1;
end $fn$;
revoke all on function public.ifund_member_mail_complete(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ifund_member_mail_complete(uuid,text,text) to service_role;
COMMIT;
