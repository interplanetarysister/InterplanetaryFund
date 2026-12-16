-- Executive agents are IFund admins, credentials do not expire
-- (owner directive 2026-12-15): "Her credentials should be super admin
-- for executive agent repo and just admin for ifund. All executive
-- agents get admin access without expiration for all."
--
-- IFund side: every executive-agent credential carries role 'admin'
-- (never super_admin) and may have expires_at null (no expiration).
-- The admin:access scope joins the allowlist. Payout, payment, and
-- financial scopes still do not exist and cannot be represented;
-- admin access does not enable payout execution
-- (IFUND_PAYOUT_EXECUTION_ENABLED is untouched). Revocation, audit,
-- and rate limits are unchanged. Additive/idempotent; apply before
-- deploying the Worker code that sends admin:access, or executive
-- requests fail closed until it lands.

alter table public.ifund_executive_credentials
  add column if not exists role text not null default 'admin'
  check (role = 'admin');

alter table public.ifund_executive_credentials
  alter column expires_at drop not null;

-- Drop the original inline expiry/scopes CHECKs whatever Postgres named
-- them, then re-add the widened versions below.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.ifund_executive_credentials'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) like '%expires_at%'
           or pg_get_constraintdef(oid) like '%scopes%')
  loop
    execute format('alter table public.ifund_executive_credentials drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.ifund_executive_credentials
  add constraint ifund_executive_credentials_expiry_check
  check (expires_at is null or expires_at > created_at);

alter table public.ifund_executive_credentials
  add constraint ifund_executive_credentials_scopes_check check (
    cardinality(scopes) between 1 and 10
    and scopes <@ array[
      'campaign:draft', 'campaign:create', 'story:generate',
      'media:generate', 'social:draft', 'social:post',
      'profile:avatar', 'agent:chat', 'agent:executor', 'admin:access'
    ]::text[]
  );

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
    'role', v_cred.role,
    'scopes', to_jsonb(v_cred.scopes)
  );
end $$;
revoke all on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  to service_role;
