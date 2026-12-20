-- Campaign transmissions (updates) backend + campaign:update scope
-- (owner directive 2026-12-20). CampaignDetail already renders
-- campaign.updates, but no table/route existed, so no one -- owner,
-- executive agent, or admin -- could publish a transmission.
--
-- Writes happen only through the Worker route
-- POST /api/campaigns/:id/updates (owner member JWT, executive
-- credential with campaign:update bound to the campaign owner, or
-- audited super_admin delegated route). Clients get no write grants.
-- Public read is RLS-limited to updates on active campaigns.
-- Additive/idempotent. Apply before deploying the Worker/Pages code.

create table if not exists public.ifund_campaign_updates (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  image_url text null check (
    image_url is null
    or (char_length(image_url) <= 2048 and image_url ~ '^https://[^[:space:]]+$')
  ),
  source text not null check (source in ('owner', 'executive', 'delegated_admin')),
  delegated_by uuid null references auth.users(id) on delete restrict,
  audit_id text null check (audit_id is null or char_length(audit_id) between 1 and 200),
  client_request_id uuid null,
  created_at timestamptz not null default now(),
  check (
    (source = 'delegated_admin' and delegated_by is not null and audit_id is not null)
    or (source <> 'delegated_admin' and delegated_by is null)
  )
);
create index if not exists ifund_campaign_updates_campaign_idx
  on public.ifund_campaign_updates(campaign_id, created_at desc);
create unique index if not exists ifund_campaign_updates_request_idx
  on public.ifund_campaign_updates(client_request_id)
  where client_request_id is not null;

alter table public.ifund_campaign_updates enable row level security;
alter table public.ifund_campaign_updates force row level security;
revoke all privileges on table public.ifund_campaign_updates
  from public, anon, authenticated;
grant select on table public.ifund_campaign_updates to anon, authenticated;
grant all privileges on table public.ifund_campaign_updates to service_role;

drop policy if exists ifund_campaign_updates_public_read
  on public.ifund_campaign_updates;
create policy ifund_campaign_updates_public_read
  on public.ifund_campaign_updates for select to anon, authenticated
  using (exists (
    select 1 from public.ifund_campaigns c
    where c.id = campaign_id and c.status = 'active'
  ));

-- campaign:update executive scope (cardinality 10 -> 11). The user_agent
-- kind CHECK still restricts those credentials to social scopes, so a
-- user-issued credential can never carry campaign:update.
alter table public.ifund_executive_credentials
  drop constraint if exists ifund_executive_credentials_scopes_check;
alter table public.ifund_executive_credentials
  add constraint ifund_executive_credentials_scopes_check check (
    cardinality(scopes) between 1 and 11
    and scopes <@ array[
      'campaign:draft', 'campaign:create', 'campaign:update',
      'story:generate', 'media:generate', 'social:draft', 'social:post',
      'profile:avatar', 'agent:chat', 'agent:executor', 'admin:access'
    ]::text[]
  );

-- Authorize RPC: identical atomic contract, campaign:update added to the
-- accepted scope list.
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
       'campaign:draft', 'campaign:create', 'campaign:update',
       'story:generate', 'media:generate', 'social:draft', 'social:post',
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
