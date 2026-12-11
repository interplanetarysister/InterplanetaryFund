-- Mission Brief Table
create table if not exists public.ifund_mission_brief (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  content jsonb not null default '{}'::jsonb,
  created_date timestamptz not null default now()
);
alter table public.ifund_mission_brief enable row level security;
create policy "Users can manage their own mission briefs" on public.ifund_mission_brief for all using (created_by_id = auth.uid());

-- RPCs for Mission, Blog, Giving
create or replace function public.ifund_generate_intelligence(p_mode text) returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'brief', '{}'::jsonb);
end;
$$ language plpgsql security definer;

create or replace function public.ifund_manage_blog(
  p_mode text,
  p_blog_id uuid default null,
  p_entry_id uuid default null,
  p_title text default null,
  p_summary text default null,
  p_body text default null
) returns jsonb as $$
begin
  if p_mode = 'mine' then
    return jsonb_build_object('ok', true, 'blog', null, 'entries', '[]'::jsonb);
  else
    return jsonb_build_object('ok', true, 'entry', jsonb_build_object('id', coalesce(p_entry_id, gen_random_uuid()), 'title', p_title));
  end if;
end;
$$ language plpgsql security definer;

create or replace function public.ifund_get_my_giving() returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'donations', '[]'::jsonb);
end;
$$ language plpgsql security definer;
