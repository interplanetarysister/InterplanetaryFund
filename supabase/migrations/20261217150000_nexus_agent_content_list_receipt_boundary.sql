-- M7 repair: reconcile the read-only inventory with the canonical publishing
-- queue and durable provider receipts. Never interpret AI draft payload URLs
-- or an internal result_id as proof of external publication. Preserve the
-- earlier applied migration history and existing RPC signature.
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
  if v_uid is null or coalesce(auth.jwt()->>'is_anonymous', 'false') = 'true' then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not coalesce(public.ifund_current_account_is_active(), false) then
    raise exception 'Active member required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100
     or (p_status is not null and p_status not in ('draft','approved','scheduled','posted','failed','archived'))
     or (p_kind is not null and (length(p_kind) > 64 or p_kind !~ '^[a-zA-Z0-9_-]+$')) then
    raise exception 'Invalid content filters' using errcode = '22023';
  end if;

  with inventory as (
    select
      d.id,
      coalesce(d.kind, 'unknown') as kind,
      case
        -- No legacy producer has a verified independent approval record.
        when d.status = 'draft' then 'draft'
        when d.status = 'failed' then 'failed'
        when d.status = 'cancelled' then 'archived'
        -- Applying/applied are internal operations, not publication states.
        else null
      end as status,
      left(coalesce(nullif(btrim(d.payload->>'title'),''), nullif(btrim(d.payload->>'subject'),''), 'Untitled content'), 300) as title,
      null::text as provider,
      null::text as external_url,
      null::timestamptz as scheduled_at,
      null::timestamptz as posted_at,
      null::text as receipt_url,
      coalesce(d.updated_at,d.created_at) as updated_at,
      'legacy'::text as source
    from public.ifund_agent_content_draft d
    where d.owner_user_id = v_uid::text
      and (p_goal_case_id is null or d.payload->>'goal_case_id' = p_goal_case_id::text)

    union all

    select
      'editorial:' || q.id::text,
      'social_post'::text,
      case
        when receipt.status = 'posted' then 'posted'
        when receipt.status = 'failed' then 'failed'
        -- Acknowledgement alone is neither approval nor publication.
        else 'draft'
      end,
      left(coalesce(nullif(btrim(q.task_title),''), 'Social post draft'), 300),
      'facebook_pages'::text,
      case when receipt.status = 'posted' then
        'https://www.facebook.com/' || split_part(receipt.provider_post_id, '_', 1) || '/posts/' ||
          split_part(receipt.provider_post_id, '_', 2)
        else null end,
      null::timestamptz,
      case when receipt.status = 'posted' then receipt.updated_at else null end,
      -- The current receipt table has no external receipt URL. Do not invent one.
      null::text,
      greatest(q.updated_at, receipt.updated_at),
      'editorial'::text
    from public.ifund_editorial_agent_reviews q
    left join lateral (
      select r.status, r.provider_post_id, r.updated_at
      from public.ifund_publish_receipts r
      where r.owner_id = v_uid
        and r.draft_id = q.id
        and r.campaign_id = q.campaign_id
        and r.provider = 'facebook_pages'
        and (r.status = 'failed' or (r.status = 'posted' and r.updated_at is not null
             and r.provider_post_id ~ '^[0-9]+_[0-9]+$'))
      -- Keep a confirmed publication even if a later attempt failed.
      order by (r.status = 'posted') desc, r.updated_at desc nulls last, r.id desc
      limit 1
    ) receipt on true
    where q.owner_id = v_uid
      and left(q.finding_id, length('post_draft_facebook_pages_')) = 'post_draft_facebook_pages_'
      -- Editorial reviews have no verified GoalCase association.
      and p_goal_case_id is null

    union all

    -- The current main has a durable member scheduling queue. Its mutable
    -- completion fields are not provider receipts; join the exact operation
    -- and content to the service-written publication receipt instead.
    select
      'scheduled:' || s.id::text,
      'social_post'::text,
      case
        when sr.status = 'posted' then 'posted'
        when s.status in ('queued', 'posting') then 'scheduled'
        when s.status = 'failed' then 'failed'
        when s.status = 'cancelled' then 'archived'
        else null
      end,
      left(coalesce(nullif(btrim(s.text), ''), 'Scheduled social post'), 300),
      s.provider,
      case when sr.status = 'posted' then
        'https://www.facebook.com/' || split_part(sr.provider_post_id, '_', 1) || '/posts/' ||
          split_part(sr.provider_post_id, '_', 2)
        else null end,
      s.scheduled_at,
      case when sr.status = 'posted' then sr.updated_at else null end,
      null::text,
      greatest(s.updated_at, sr.updated_at),
      'scheduled'::text
    from public.ifund_scheduled_posts s
    left join lateral (
      select r.status, r.provider_post_id, r.updated_at
      from public.ifund_publish_receipts r
      where r.owner_id = v_uid
        and r.operation_id::text = s.operation_id
        and r.provider = s.provider
        and r.campaign_id is not distinct from s.campaign_id
        and r.post_text = s.text
        and r.post_link is not distinct from s.link
        and (s.target_id is null or s.target_id = r.target_id)
        and r.status = 'posted'
        and r.updated_at is not null
        and r.provider_post_id ~ '^[0-9]+_[0-9]+$'
      order by r.updated_at desc, r.id desc
      limit 1
    ) sr on true
    where s.owner_id = v_uid
      and s.provider = 'facebook_pages'
      and p_goal_case_id is null
  ), page as (
    select *
    from inventory
    where status is not null
      and (p_status is null or status = p_status)
      and (p_kind is null or kind = p_kind)
    order by updated_at desc nulls last, id, source
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'kind', kind, 'status', status, 'title', title,
      'provider', provider, 'external_url', external_url,
      'scheduled_at', scheduled_at, 'posted_at', posted_at, 'receipt_url', receipt_url
    ) order by updated_at desc nulls last, id, source), '[]'::jsonb)
    into v_items
  from page;
  return v_items;
end;
$$;

revoke all on function public.ifund_agent_content_list(uuid,text,text,integer) from public, anon;
grant execute on function public.ifund_agent_content_list(uuid,text,text,integer) to authenticated;
