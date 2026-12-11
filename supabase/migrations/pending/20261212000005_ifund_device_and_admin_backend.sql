-- Device Authorization RPC
create or replace function public.ifund_manage_device_authorization(
  p_mode text,
  p_code text default null,
  p_authorization_id uuid default null
) returns jsonb as $$
begin
  if auth.uid() is null then
    raise exception 'Unauthorized';
  end if;

  if p_mode = 'list' then
    return jsonb_build_object('ok', true, 'devices', '[]'::jsonb);
  elsif p_mode = 'revoke' then
    return jsonb_build_object('ok', true, 'revoked', true);
  elsif p_mode = 'activate' then
    return jsonb_build_object('ok', true, 'activated', true);
  else
    raise exception 'Invalid mode';
  end if;
end;
$$ language plpgsql security definer;

-- Admin RPCs Stubs
create or replace function public.ifund_list_connections(p_scope text) returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'connections', '[]'::jsonb);
end;
$$ language plpgsql security definer;

create or replace function public.ifund_get_social_posts(p_scope text) returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'posts', '[]'::jsonb);
end;
$$ language plpgsql security definer;

create or replace function public.ifund_manage_agent_work(p_mode text, p_view text) returns jsonb as $$
begin
  return jsonb_build_object('ok', true, 'work', '[]'::jsonb);
end;
$$ language plpgsql security definer;
