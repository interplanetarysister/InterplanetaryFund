-- User-issued agent social-post credentials (owner directive 2026-12-18):
-- platform agents (NEXUS + specialists) may automated-post on behalf of a
-- user who authorized them, authored as that user.
--
-- Reuses ifund_executive_credentials machinery (hash-only token, atomic
-- authorize, audit, rate limit) with a second credential kind:
--   executive  : super_admin-issued, subject = agent account, role admin
--                (unchanged, 2026-12-15 directive).
--   user_agent : self-issued by the user, subject = created_by = the
--                user, role member (never admin), mandatory expiry,
--                scopes restricted to social:post / social:draft /
--                agent:executor. No admin, payout, payment, financial,
--                campaign, profile, chat, or media scope can be
--                represented for this kind. media:generate is excluded
--                deliberately: credential principals bypass member AI
--                quota metering, so a user credential must not mint
--                unmetered generations.
-- Automated posting stays a subscriber feature: the Worker checks the
-- authoritative entitlement at issuance and only includes social:post
-- for eligible subscribers; free users get draft-only credentials.
-- Additive/idempotent. Apply before deploying the Worker code that
-- inserts credential_kind='user_agent' rows; executive paths are
-- unaffected either way (new column defaults to 'executive').

alter table public.ifund_executive_credentials
  add column if not exists credential_kind text not null default 'executive';

-- Replace the role CHECK (role='admin') and any prior kind constraint
-- with the two-kind contract below, whatever Postgres named them.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.ifund_executive_credentials'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) like '%role%'
           or pg_get_constraintdef(oid) like '%credential_kind%')
  loop
    execute format('alter table public.ifund_executive_credentials drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.ifund_executive_credentials
  add constraint ifund_executive_credentials_kind_check check (
    (credential_kind = 'executive' and role = 'admin')
    or (
      credential_kind = 'user_agent'
      and role = 'member'
      and created_by = subject_user_id
      and expires_at is not null
      and cardinality(scopes) between 1 and 3
      and scopes <@ array['social:post', 'social:draft', 'agent:executor']::text[]
      and agent_handle in ('nexus', 'story', 'echo', 'polaris', 'orbit',
                           'forge', 'pulse', 'link', 'reach', 'discover')
    )
  );

create index if not exists ifund_executive_credentials_user_agent_idx
  on public.ifund_executive_credentials(subject_user_id, credential_kind, created_at desc);

-- Authorize RPC: same atomic contract, now also returns credential_kind
-- and role so the Worker can keep user_agent principals non-admin.
create or replace function public.ifund_exec_credential_authorize(
  p_prefix text, p_token_hash text, p_scope text, p_route text, p_method text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare
  v_cred public.ifund_executive_credentials;
  v_status integer;
  v_recent integer;
begin
  if p_prefix is null or p_prefix !~ '^[A-Za-z0-9]{12}$'
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_scope is null or p_scope not in (
       'campaign:draft', 'campaign:create', 'story:generate',
       'media:generate', 'social:draft', 'social:post',
       'profile:avatar', 'agent:chat', 'agent:executor', 'admin:access')
     or p_route is null or char_length(p_route) > 200
     or p_method not in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE') then
    return jsonb_build_object('allowed', false, 'status', 401);
  end if;

  select * into v_cred
    from public.ifund_executive_credentials
   where token_prefix = p_prefix
   for update;

  if v_cred.id is null or v_cred.token_hash <> p_token_hash
     or v_cred.revoked_at is not null
     or (v_cred.expires_at is not null and v_cred.expires_at <= now()) then
    v_status := 401;
  elsif not (p_scope = any (v_cred.scopes)) then
    v_status := 403;
  else
    select count(*) into v_recent
      from public.ifund_executive_credential_audit
     where credential_id = v_cred.id
       and allowed
       and created_at > now() - interval '1 hour';
    if v_recent >= v_cred.rate_limit_per_hour then
      v_status := 429;
    else
      v_status := 200;
    end if;
  end if;

  insert into public.ifund_executive_credential_audit
    (credential_id, token_prefix, scope, route, method, allowed, status)
  values
    (v_cred.id, p_prefix, p_scope, left(p_route, 200), p_method,
     v_status = 200, v_status);

  if v_status <> 200 then
    return jsonb_build_object('allowed', false, 'status', v_status);
  end if;

  update public.ifund_executive_credentials
     set last_used_at = now()
   where id = v_cred.id;

  return jsonb_build_object(
    'allowed', true,
    'status', 200,
    'credential_id', v_cred.id,
    'subject_user_id', v_cred.subject_user_id,
    'agent_handle', v_cred.agent_handle,
    'credential_kind', v_cred.credential_kind,
    'role', v_cred.role,
    'scopes', to_jsonb(v_cred.scopes)
  );
end $$;
revoke all on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  to service_role;
