-- HelpAdmin Tables
create table if not exists public.ifund_help_draft (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  question text not null,
  category text not null,
  description text,
  answer text,
  keywords jsonb default '[]'::jsonb,
  stage text not null default 'draft',
  created_by_id uuid not null references auth.users(id),
  created_date timestamptz not null default now(),
  updated_date timestamptz not null default now()
);
alter table public.ifund_help_draft enable row level security;
create policy "Admins can manage help drafts" on public.ifund_help_draft for all using (true); -- TODO: check admin role

create table if not exists public.ifund_help_article (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  question text not null,
  category text not null,
  description text,
  answer text,
  keywords jsonb default '[]'::jsonb,
  published_by_id uuid not null references auth.users(id),
  created_date timestamptz not null default now(),
  updated_date timestamptz not null default now()
);
alter table public.ifund_help_article enable row level security;
create policy "Public read access for help articles" on public.ifund_help_article for select using (true);
create policy "Admins can manage help articles" on public.ifund_help_article for all using (true);

-- Globe RPC
create or replace function public.ifund_get_live_campaigns() returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'campaigns', '[]'::jsonb);
end;
$$ language plpgsql security definer;
