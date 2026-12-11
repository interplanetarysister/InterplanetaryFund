-- Community Tables
create table if not exists public.ifund_community (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_by_id uuid not null references auth.users(id),
  created_date timestamptz not null default now()
);
alter table public.ifund_community enable row level security;
create policy "Public read access for communities" on public.ifund_community for select using (true);
create policy "Users can create communities" on public.ifund_community for insert with check (auth.uid() = created_by_id);

create table if not exists public.ifund_community_member (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.ifund_community(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  created_date timestamptz not null default now()
);
alter table public.ifund_community_member enable row level security;
create policy "Public read access for community members" on public.ifund_community_member for select using (true);
create policy "Users can join communities" on public.ifund_community_member for insert with check (auth.uid() = user_id);
create policy "Users can leave communities" on public.ifund_community_member for delete using (auth.uid() = user_id);

-- Finance RPCs Stubs (to satisfy the frontend calls)
create or replace function public.ifund_get_owner_financial_ledger() returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'entries', '[]'::jsonb, 'summary', '{}'::jsonb);
end;
$$ language plpgsql security definer;

create or replace function public.ifund_export_donation_summary(p_start_date text, p_end_date text) returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'summary', '[]'::jsonb);
end;
$$ language plpgsql security definer;

create or replace function public.ifund_get_owner_donor_directory() returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'donors', '[]'::jsonb, 'summary', '{}'::jsonb);
end;
$$ language plpgsql security definer;
