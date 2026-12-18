-- Pending coordinated release: apply only after catalog/role acceptance.
-- Existing v1 remains unchanged for rollback, and all provider-writing callers
-- must switch to v2 together; v1 cannot prove that a pending claim is new.
-- No data mutation at migration time. Existing receipt table is authoritative.
create or replace function public.ifund_publish_claim_v2(
  p_owner_id uuid, p_operation_id uuid, p_provider text, p_campaign_id uuid,
  p_target_id text, p_text text, p_link text, p_draft_id uuid
)
returns table(id uuid, owner_id uuid, provider text, operation_id uuid,
  campaign_id uuid, target_id text, post_text text, post_link text,
  draft_id uuid, status text, provider_post_id text, provider_error text,
  created_at timestamptz, claimed_new boolean)
language plpgsql volatile security invoker set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row public.ifund_publish_receipts;
  v_draft public.ifund_editorial_agent_reviews;
  v_new boolean := false;
begin
  if p_owner_id is null or p_operation_id is null or p_provider is distinct from 'facebook_pages'
     or p_target_id is null or char_length(btrim(p_target_id)) not between 1 and 128
     or p_text is null or char_length(btrim(p_text)) not between 1 and 2000
     or (p_link is not null and p_link !~ '^https://') then
    raise exception 'Invalid publish receipt payload' using errcode = '22023';
  end if;
  if p_campaign_id is not null and not exists (
    select 1 from public.ifund_campaigns c where c.id=p_campaign_id and c.owner_id=p_owner_id
  ) then raise exception 'Campaign not found' using errcode='22023'; end if;

  -- Serialize approvals of the same draft even when a browser generates a
  -- different operation UUID (e.g. after a timeout or a second tab).
  if p_draft_id is not null then
    select * into v_draft from public.ifund_editorial_agent_reviews d
    where d.id=p_draft_id and d.owner_id=p_owner_id for update;
    if v_draft.id is null or v_draft.campaign_id is distinct from p_campaign_id
       or left(v_draft.finding_id,11) is distinct from 'post_draft_'
       or not exists (
          select 1 from pg_catalog.jsonb_array_elements(
            case when pg_catalog.jsonb_typeof(v_draft.discussion)='array' then v_draft.discussion else '[]'::jsonb end
          ) note
          where note->>'kind'='post_draft' and note->>'provider'=p_provider
            and note->>'campaign_id'=p_campaign_id::text
            and note->>'text'=btrim(p_text)
            and nullif(note->>'link','') is not distinct from p_link
       ) then raise exception 'Draft payload does not match review' using errcode='22023'; end if;
  end if;

  select * into v_row from public.ifund_publish_receipts r
    where r.owner_id=p_owner_id and r.operation_id=p_operation_id;
  if v_row.id is null and p_draft_id is not null then
    select * into v_row from public.ifund_publish_receipts r
      where r.owner_id=p_owner_id and r.draft_id=p_draft_id and r.status in ('pending','posted')
      order by (r.status='posted') desc,r.created_at asc limit 1;
  end if;
  if v_row.id is null then
    if p_draft_id is not null and v_draft.review_status is distinct from 'queued' then
      raise exception 'Draft was already handled' using errcode='22023';
    end if;
    insert into public.ifund_publish_receipts
      (owner_id,provider,operation_id,campaign_id,target_id,post_text,post_link,draft_id,status)
    values (p_owner_id,p_provider,p_operation_id,p_campaign_id,p_target_id,btrim(p_text),p_link,p_draft_id,'pending')
    on conflict (owner_id,operation_id) do nothing returning * into v_row;
    v_new := v_row.id is not null;
    if not v_new then
      select * into v_row from public.ifund_publish_receipts r
        where r.owner_id=p_owner_id and r.operation_id=p_operation_id;
    end if;
  end if;
  if v_row.id is null then raise exception 'Receipt unavailable' using errcode='55000'; end if;
  -- Do not allow an operation reference to authorize a different payload.
  -- For duplicate draft attempts, return the original receipt: the worker
  -- recognizes its prior operation ID and will never call the provider.
  if v_row.provider is distinct from p_provider or v_row.campaign_id is distinct from p_campaign_id
     or v_row.target_id is distinct from p_target_id or v_row.post_text is distinct from btrim(p_text)
     or v_row.post_link is distinct from p_link or v_row.draft_id is distinct from p_draft_id then
    raise exception 'Publish payload does not match existing receipt' using errcode='22023';
  end if;

  return query select v_row.id,v_row.owner_id,v_row.provider,v_row.operation_id,
    v_row.campaign_id,v_row.target_id,v_row.post_text,v_row.post_link,v_row.draft_id,
    v_row.status,v_row.provider_post_id,v_row.provider_error,v_row.created_at,v_new;
end $$;
revoke all on function public.ifund_publish_claim_v2(uuid,uuid,text,uuid,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.ifund_publish_claim_v2(uuid,uuid,text,uuid,text,text,text,uuid) to service_role;
