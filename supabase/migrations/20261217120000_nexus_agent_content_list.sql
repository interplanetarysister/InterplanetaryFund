-- NEXUS M7: owner-scoped, read-only content inventory.
-- Legacy draft rows are never represented as externally posted without a verified receipt.
create or replace function public.ifund_agent_content_list(
  p_goal_case_id uuid default null,
  p_status text default null,
  p_kind text default null,
  p_limit integer default 50
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_items jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.ifund_profiles p
    where p.id = v_uid and p.account_status = 'active'
      and p.account_deletion_pending is false
  ) then
    raise exception 'Active member required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100
     or (p_status is not null and p_status not in ('draft','approved','scheduled','posted','failed','archived'))
     or (p_kind is not null and length(p_kind) > 64) then
    raise exception 'Invalid content filters' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'kind', coalesce(d.kind, 'unknown'),
    'status', case
      when d.status = 'draft' then 'draft'
      when d.status = 'failed' then 'failed'
      when d.status = 'cancelled' then 'archived'
      when d.status = 'applied' and d.payload->>'approval_status' = 'approved' then 'approved'
      when d.status = 'applied' and d.payload->>'publication_status' = 'posted'
           and nullif(d.payload->>'external_url','') is not null then 'posted'
      when d.status = 'applied' and d.payload->>'publication_status' = 'scheduled'
           and nullif(d.payload->>'scheduled_at','') is not null then 'scheduled'
      else null
    end,
    'title', coalesce(nullif(d.payload->>'title',''), nullif(d.payload->>'subject',''), 'Untitled content'),
    'provider', nullif(d.payload->>'provider',''),
    'external_url', case when d.payload->>'publication_status' = 'posted' then nullif(d.payload->>'external_url','') else null end,
    'scheduled_at', case when d.payload->>'publication_status' = 'scheduled' then nullif(d.payload->>'scheduled_at','') else null end,
    'posted_at', case when d.payload->>'publication_status' = 'posted' then nullif(d.payload->>'posted_at','') else null end,
    'receipt_url', case when d.payload->>'publication_status' = 'posted' then nullif(d.payload->>'receipt_url','') else null end
  ) order by coalesce(d.updated_at,d.created_at) desc)
  into v_items
  from public.ifund_agent_content_draft d
  where d.owner_user_id = v_uid::text
    and (p_kind is null or d.kind = p_kind)
    and (p_goal_case_id is null or d.payload->>'goal_case_id' = p_goal_case_id::text)
    and (
      p_status is null
      or (p_status = 'draft' and d.status = 'draft')
      or (p_status = 'failed' and d.status = 'failed')
      or (p_status = 'archived' and d.status = 'cancelled')
      or (p_status = 'approved' and d.status = 'applied' and d.payload->>'approval_status' = 'approved')
      or (p_status = 'posted' and d.status = 'applied' and d.payload->>'publication_status' = 'posted' and nullif(d.payload->>'external_url','') is not null)
      or (p_status = 'scheduled' and d.status = 'applied' and d.payload->>'publication_status' = 'scheduled' and nullif(d.payload->>'scheduled_at','') is not null)
    )
  order by coalesce(d.updated_at,d.created_at) desc
  limit p_limit;

  -- Exclude legacy applying/incomplete rows whose state cannot be mapped truthfully.
  select coalesce(jsonb_agg(x.item), '[]'::jsonb) into v_items
  from jsonb_array_elements(coalesce(v_items,'[]'::jsonb)) x(item)
  where x.item->>'status' is not null;
  return coalesce(v_items, '[]'::jsonb);
end;
$$;

revoke all on function public.ifund_agent_content_list(uuid,text,text,integer) from public, anon;
grant execute on function public.ifund_agent_content_list(uuid,text,text,integer) to authenticated;
