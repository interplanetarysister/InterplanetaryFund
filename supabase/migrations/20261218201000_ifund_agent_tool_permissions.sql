-- Agent tool permissions + audit. Prepared 2026-12-18 from the Macaly MCP
-- tools audit; owner go-ahead 2026-12-18 19:50/20:02 PT to update Supabase,
-- Cloudflare, and GitHub accordingly.
--
-- Agent tool permissions + audit (Macaly-style read/write/destructive toggles):
-- platform agents (NEXUS + specialists) may invoke external MCP/platform tools
-- only when the member has enabled that exact tool for that exact provider.
--   read        : own-data / provider reads. Default off. Audited.
--   write       : creates/updates/sends on a third-party platform. Default
--                 off. Approval queue or exact-input approval required.
--   destructive : deletes/edits/removes on a third-party platform. Default
--                 off. Exact-input approval every time; no standing mode
--                 is representable in this schema.
-- Money/payout/payment/billing/role/consent tools are never registered in
-- the Worker catalog and cannot be enabled here (no such effect exists).
-- Additive/idempotent. Apply before deploying Worker code that reads these
-- tables; existing paths are unaffected either way.

create table if not exists public.ifund_agent_tool_permissions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{0,47}$'),
  tool_name text not null check (tool_name ~ '^[a-z][a-z0-9_]{0,95}$'),
  effect text not null check (effect in ('read', 'write', 'destructive')),
  enabled boolean not null default false,
  approval_mode text not null default 'queue'
    check (approval_mode in ('queue', 'exact')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider, tool_name),
  -- Destructive tools can never be standing/queued-blanket approved:
  -- every invocation needs exact-input approval.
  check (effect <> 'destructive' or approval_mode = 'exact')
);
alter table public.ifund_agent_tool_permissions enable row level security;
revoke all on public.ifund_agent_tool_permissions from public, anon, authenticated;

create table if not exists public.ifund_agent_tool_audit (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  provider text not null,
  tool_name text not null,
  effect text not null check (effect in ('read', 'write', 'destructive')),
  agent_handle text,
  status text not null check (status in (
    'queued', 'running', 'awaiting_authorization', 'completed',
    'failed', 'blocked', 'cancelled', 'partially_completed')),
  input_hash text check (input_hash is null or input_hash ~ '^[a-f0-9]{64}$'),
  approval_ref uuid,
  receipt_ref text,
  request_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.ifund_agent_tool_audit enable row level security;
revoke all on public.ifund_agent_tool_audit from public, anon, authenticated;
create index if not exists ifund_agent_tool_audit_owner_idx
  on public.ifund_agent_tool_audit(owner_id, created_at desc);

-- Member reads own toggles (mirrors ifund_my_share_choices pattern).
create or replace function public.ifund_my_tool_permissions()
returns table(provider text, tool_name text, effect text, enabled boolean,
              approval_mode text, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' set row_security = 'off' as $$
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  return query
    select p.provider, p.tool_name, p.effect, p.enabled, p.approval_mode, p.updated_at
      from public.ifund_agent_tool_permissions p
     where p.owner_id = auth.uid()
     order by p.provider, p.effect, p.tool_name
     limit 500;
end $$;
revoke all on function public.ifund_my_tool_permissions() from public, anon;
grant execute on function public.ifund_my_tool_permissions() to authenticated;

-- Member sets one toggle. The Worker catalog remains the allowlist of which
-- (provider, tool_name, effect) triples exist; this RPC enforces shape and
-- the destructive rule so a forged client cannot widen scope.
create or replace function public.ifund_set_tool_permission(
  p_provider text, p_tool_name text, p_effect text,
  p_enabled boolean, p_approval_mode text default 'queue'
) returns boolean
language plpgsql volatile security definer set search_path = '' set row_security = 'off' as $$
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  if p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{0,47}$'
     or p_tool_name is null or p_tool_name !~ '^[a-z][a-z0-9_]{0,95}$'
     or p_effect not in ('read', 'write', 'destructive')
     or p_enabled is null
     or coalesce(p_approval_mode, 'queue') not in ('queue', 'exact')
     or (p_effect = 'destructive' and coalesce(p_approval_mode, 'queue') <> 'exact') then
    raise exception 'Invalid tool permission' using errcode = '22023';
  end if;
  insert into public.ifund_agent_tool_permissions
    (owner_id, provider, tool_name, effect, enabled, approval_mode)
  values
    (auth.uid(), p_provider, p_tool_name, p_effect, p_enabled,
     coalesce(p_approval_mode, 'queue'))
  on conflict (owner_id, provider, tool_name) do update
    set effect = excluded.effect,
        enabled = excluded.enabled,
        approval_mode = excluded.approval_mode,
        updated_at = now();
  return true;
end $$;
revoke all on function public.ifund_set_tool_permission(text, text, text, boolean, text)
  from public, anon;
grant execute on function public.ifund_set_tool_permission(text, text, text, boolean, text)
  to authenticated;

-- Worker-side authorize + audit-every-attempt (service_role only; mirrors
-- ifund_exec_credential_authorize). Returns allowed=false when the member
-- has not enabled the exact tool. Stores input hash only, never raw input.
create or replace function public.ifund_agent_tool_authorize(
  p_owner_id uuid, p_provider text, p_tool_name text, p_effect text,
  p_agent_handle text, p_input_hash text, p_request_id uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' set row_security = 'off' as $$
declare
  v_perm public.ifund_agent_tool_permissions;
  v_allowed boolean;
  v_audit_id uuid;
begin
  if p_owner_id is null
     or p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{0,47}$'
     or p_tool_name is null or p_tool_name !~ '^[a-z][a-z0-9_]{0,95}$'
     or p_effect not in ('read', 'write', 'destructive')
     or (p_input_hash is not null and p_input_hash !~ '^[a-f0-9]{64}$')
     or p_request_id is null then
    return jsonb_build_object('allowed', false, 'status', 400);
  end if;

  select * into v_perm
    from public.ifund_agent_tool_permissions
   where owner_id = p_owner_id
     and provider = p_provider
     and tool_name = p_tool_name;

  v_allowed := v_perm.owner_id is not null
               and v_perm.enabled
               and v_perm.effect = p_effect;

  insert into public.ifund_agent_tool_audit
    (owner_id, provider, tool_name, effect, agent_handle, status,
     input_hash, request_id)
  values
    (p_owner_id, p_provider, p_tool_name, p_effect,
     nullif(left(coalesce(p_agent_handle, ''), 48), ''),
     case when v_allowed then 'running' else 'blocked' end,
     p_input_hash, p_request_id)
  returning id into v_audit_id;

  return jsonb_build_object(
    'allowed', v_allowed,
    'status', case when v_allowed then 200 else 403 end,
    'approval_mode', v_perm.approval_mode,
    'audit_id', v_audit_id
  );
end $$;
revoke all on function public.ifund_agent_tool_authorize(uuid, text, text, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.ifund_agent_tool_authorize(uuid, text, text, text, text, text, uuid)
  to service_role;

-- Worker-side completion receipt (service_role only).
create or replace function public.ifund_agent_tool_complete(
  p_audit_id uuid, p_status text, p_receipt_ref text default null,
  p_approval_ref uuid default null
) returns boolean
language plpgsql volatile security definer set search_path = '' set row_security = 'off' as $$
begin
  if p_audit_id is null
     or p_status not in ('completed', 'failed', 'cancelled',
                         'partially_completed', 'awaiting_authorization') then
    return false;
  end if;
  update public.ifund_agent_tool_audit
     set status = p_status,
         receipt_ref = nullif(left(coalesce(p_receipt_ref, ''), 500), ''),
         approval_ref = coalesce(p_approval_ref, approval_ref)
   where id = p_audit_id;
  return found;
end $$;
revoke all on function public.ifund_agent_tool_complete(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.ifund_agent_tool_complete(uuid, text, text, uuid)
  to service_role;

-- Member reads own tool audit trail.
create or replace function public.ifund_my_tool_audit(p_limit integer default 100)
returns table(id uuid, provider text, tool_name text, effect text,
              agent_handle text, status text, receipt_ref text,
              created_at timestamptz)
language plpgsql stable security definer set search_path = '' set row_security = 'off' as $$
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  return query
    select a.id, a.provider, a.tool_name, a.effect, a.agent_handle,
           a.status, a.receipt_ref, a.created_at
      from public.ifund_agent_tool_audit a
     where a.owner_id = auth.uid()
     order by a.created_at desc
     limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;
revoke all on function public.ifund_my_tool_audit(integer) from public, anon;
grant execute on function public.ifund_my_tool_audit(integer) to authenticated;
