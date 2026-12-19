-- Agent checklist execution persistence + grounded analysis reports.
-- Owner directive 2026-12-18: shared checklist infrastructure with
-- resumable state, idempotency, verification evidence and private
-- analysis reports. Additive/idempotent; no money tables touched.
-- RLS on, no direct table grants: members reach rows only through
-- security-definer RPCs scoped to auth.uid().

create table if not exists public.ifund_agent_checklist_workflows (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workflow_ref text not null check (workflow_ref ~ '^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$'),
  tool text not null check (tool ~ '^[a-z][a-z0-9_]{2,63}$'),
  version text not null check (char_length(version) between 1 and 64),
  agent_handle text check (agent_handle is null or agent_handle ~ '^[a-z]{3,20}$'),
  campaign_id uuid,
  state text not null default 'running' check (state in (
    'pending','ready','running','completed','blocked',
    'awaiting_user_information','awaiting_authorization','failed',
    'retrying','verification_required')),
  checkpoint jsonb not null default '{}'::jsonb
    check (pg_column_size(checkpoint) <= 65536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, workflow_ref)
);
alter table public.ifund_agent_checklist_workflows enable row level security;
revoke all on public.ifund_agent_checklist_workflows from public, anon, authenticated;
create index if not exists ifund_agent_checklist_workflows_owner_idx
  on public.ifund_agent_checklist_workflows(owner_id, updated_at desc);

create table if not exists public.ifund_agent_analysis_reports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid,
  tool text not null default 'ifund_grounded_analysis'
    check (tool ~ '^[a-z][a-z0-9_]{2,63}$'),
  version text not null check (char_length(version) between 1 and 64),
  report jsonb not null check (pg_column_size(report) <= 131072),
  created_at timestamptz not null default now()
);
alter table public.ifund_agent_analysis_reports enable row level security;
revoke all on public.ifund_agent_analysis_reports from public, anon, authenticated;
create index if not exists ifund_agent_analysis_reports_owner_idx
  on public.ifund_agent_analysis_reports(owner_id, created_at desc);

-- Save/resume one workflow checkpoint (idempotent on workflow_ref).
create or replace function public.ifund_save_checklist_workflow(
  p_workflow_ref text, p_tool text, p_version text, p_agent_handle text,
  p_campaign_id uuid, p_state text, p_checkpoint jsonb
) returns uuid
language plpgsql volatile security definer set search_path = '' set row_security = 'off' as $$
declare v_id uuid;
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  if p_state not in ('pending','ready','running','completed','blocked',
      'awaiting_user_information','awaiting_authorization','failed',
      'retrying','verification_required') then
    raise exception 'Invalid checklist state' using errcode = '22023';
  end if;
  insert into public.ifund_agent_checklist_workflows
    (owner_id, workflow_ref, tool, version, agent_handle, campaign_id, state, checkpoint)
  values (auth.uid(), p_workflow_ref, p_tool, p_version, p_agent_handle,
          p_campaign_id, p_state, coalesce(p_checkpoint, '{}'::jsonb))
  on conflict (owner_id, workflow_ref) do update
    set state = excluded.state, checkpoint = excluded.checkpoint,
        campaign_id = coalesce(excluded.campaign_id,
          public.ifund_agent_checklist_workflows.campaign_id),
        updated_at = now()
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ifund_save_checklist_workflow(text,text,text,text,uuid,text,jsonb) from public, anon;
grant execute on function public.ifund_save_checklist_workflow(text,text,text,text,uuid,text,jsonb) to authenticated;

create or replace function public.ifund_my_checklist_workflows(p_limit integer default 20)
returns table(id uuid, workflow_ref text, tool text, version text,
              agent_handle text, campaign_id uuid, state text,
              checkpoint jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' set row_security = 'off' as $$
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  return query
    select w.id, w.workflow_ref, w.tool, w.version, w.agent_handle,
           w.campaign_id, w.state, w.checkpoint, w.updated_at
      from public.ifund_agent_checklist_workflows w
     where w.owner_id = auth.uid()
     order by w.updated_at desc
     limit least(greatest(coalesce(p_limit, 20), 1), 100);
end $$;
revoke all on function public.ifund_my_checklist_workflows(integer) from public, anon;
grant execute on function public.ifund_my_checklist_workflows(integer) to authenticated;

create or replace function public.ifund_save_analysis_report(
  p_campaign_id uuid, p_version text, p_report jsonb
) returns uuid
language plpgsql volatile security definer set search_path = '' set row_security = 'off' as $$
declare v_id uuid;
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  insert into public.ifund_agent_analysis_reports
    (owner_id, campaign_id, version, report)
  values (auth.uid(), p_campaign_id, p_version, p_report)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ifund_save_analysis_report(uuid,text,jsonb) from public, anon;
grant execute on function public.ifund_save_analysis_report(uuid,text,jsonb) to authenticated;

create or replace function public.ifund_my_analysis_reports(p_limit integer default 20)
returns table(id uuid, campaign_id uuid, version text, report jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' set row_security = 'off' as $$
begin
  if not public.ifund_member_connection_allowed() then
    raise exception 'Verified active account required' using errcode = '42501';
  end if;
  return query
    select r.id, r.campaign_id, r.version, r.report, r.created_at
      from public.ifund_agent_analysis_reports r
     where r.owner_id = auth.uid()
     order by r.created_at desc
     limit least(greatest(coalesce(p_limit, 20), 1), 100);
end $$;
revoke all on function public.ifund_my_analysis_reports(integer) from public, anon;
grant execute on function public.ifund_my_analysis_reports(integer) to authenticated;
