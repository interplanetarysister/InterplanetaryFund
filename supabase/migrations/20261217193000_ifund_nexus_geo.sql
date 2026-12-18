-- Nexus geospatial: preferences/service areas/events/audit. Additive; RLS owner-only.
-- NOT applied by this migration file alone; apply via controlled Supabase process.
create table if not exists public.ifund_campaign_map_preferences (
  campaign_id uuid primary key references public.ifund_campaigns(id) on delete cascade,
  owner_id uuid not null,
  visibility text not null default 'approximate' check (visibility in ('public','approximate','private','hidden')),
  show_public_map boolean not null default false,
  public_latitude numeric(3,1), public_longitude numeric(4,1),
  idempotency_key text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);
create table if not exists public.ifund_campaign_service_areas (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
  owner_id uuid not null, center_latitude numeric(3,1) not null, center_longitude numeric(4,1) not null,
  radius_km numeric not null check (radius_km > 0 and radius_km <= 100),
  idempotency_key text not null, created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);
create table if not exists public.ifund_campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.ifund_campaigns(id) on delete cascade,
  owner_id uuid not null, title text not null check (char_length(title) between 1 and 200),
  description text not null default '', starts_at timestamptz not null, ends_at timestamptz not null,
  timezone text not null, visibility text not null default 'approximate' check (visibility in ('public','approximate','private','hidden')),
  status text not null default 'draft' check (status in ('draft','published','cancelled')),
  public_latitude numeric(3,1), public_longitude numeric(4,1), location_label text,
  idempotency_key text not null, created_at timestamptz not null default now(),
  check (ends_at > starts_at), unique (owner_id, idempotency_key)
);
create table if not exists public.ifund_map_tool_audit (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, campaign_id uuid,
  tool text not null, status text not null check (status in ('queued','running','awaiting_authorization','completed','failed','blocked','cancelled','partially_completed')),
  request_id uuid not null, created_at timestamptz not null default now()
);
alter table public.ifund_campaign_map_preferences enable row level security;
alter table public.ifund_campaign_service_areas enable row level security;
alter table public.ifund_campaign_events enable row level security;
alter table public.ifund_map_tool_audit enable row level security;
-- Owner policies (campaign ownership also enforced in gateway; owner_id = auth.uid()).
do $$ begin
  create policy nexus_geo_pref_owner on public.ifund_campaign_map_preferences for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy nexus_geo_area_owner on public.ifund_campaign_service_areas for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy nexus_geo_event_owner on public.ifund_campaign_events for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy nexus_geo_audit_owner on public.ifund_map_tool_audit for select to authenticated using (owner_id = auth.uid());
exception when duplicate_object then null; end $$;
-- No anon grants: public projections must go through existing Atlas columns.
revoke all on public.ifund_campaign_map_preferences, public.ifund_campaign_service_areas, public.ifund_campaign_events, public.ifund_map_tool_audit from anon;
