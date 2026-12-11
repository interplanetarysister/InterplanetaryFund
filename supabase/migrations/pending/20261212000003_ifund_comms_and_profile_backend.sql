-- Table: ifund_message
create table if not exists public.ifund_message (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid references public.ifund_campaigns(id) on delete cascade,
  subject text not null,
  content text not null,
  status text not null default 'draft',
  created_date timestamptz not null default now()
);

alter table public.ifund_message enable row level security;

create policy "Users can manage their own messages"
  on public.ifund_message
  for all
  using (created_by_id = auth.uid());

-- RPC: ifund_send_communication
create or replace function public.ifund_send_communication(
  p_campaign_id uuid,
  p_subject text,
  p_content text
) returns jsonb as $$
declare
  v_message_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Unauthorized';
  end if;

  insert into public.ifund_message (created_by_id, campaign_id, subject, content, status)
  values (auth.uid(), p_campaign_id, p_subject, p_content, 'sent')
  returning id into v_message_id;

  return jsonb_build_object('ok', true, 'message_id', v_message_id);
end;
$$ language plpgsql security definer;

-- RPC: ifund_manage_public_profile
create or replace function public.ifund_manage_public_profile(
  p_mode text,
  p_user_id uuid default null,
  p_profile_data jsonb default null
) returns jsonb as $$
declare
  v_profile record;
begin
  if p_mode = 'read' then
    select * into v_profile from public.ifund_public_profile where id = p_user_id;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'Profile not found');
    end if;
    return jsonb_build_object('ok', true, 'profile', row_to_json(v_profile));
  elsif p_mode = 'update' then
    if auth.uid() is null or auth.uid() != p_user_id then
      raise exception 'Unauthorized';
    end if;
    
    update public.ifund_public_profile
    set 
      display_name = coalesce(p_profile_data->>'display_name', display_name),
      bio = coalesce(p_profile_data->>'bio', bio),
      avatar_url = coalesce(p_profile_data->>'avatar_url', avatar_url)
    where id = p_user_id;
    
    return jsonb_build_object('ok', true);
  else
    raise exception 'Invalid mode';
  end if;
end;
$$ language plpgsql security definer;
