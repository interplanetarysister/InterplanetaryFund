-- Publish receipts + agent post drafts for connected platforms.
--
-- SOURCE ONLY — do not apply blindly. Apply order matters: apply
-- 20261113080000_ifund_member_connections_hub.sql FIRST, because
-- ifund_submit_post_draft reads the member's share choice from
-- public.ifund_member_share_choices. The OAuth vault (20261109131024) and
-- connection lifecycle (20261111090000) migrations must also be applied
-- before any live publish round-trip.
--
-- Design:
-- - Every publish attempt claims a receipt row by (owner_id, operation_id)
--   BEFORE the provider is called. A retry with the same operation_id
--   returns the stored receipt instead of posting twice.
-- - Receipts are service-role only (like the OAuth token vault). Members
--   read their own receipts through ifund_my_publish_receipts().
-- - Agent drafts go into the existing ifund_editorial_agent_reviews queue
--   (finding_id 'post_draft_<provider>_<hash>'). No second queue. The
--   member's share choice is enforced server-side: only 'draft' and
--   'review' let an agent prepare a draft. No auto-post, no scheduling.

create table if not exists public.ifund_publish_receipts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider = 'facebook_pages'),
  operation_id uuid not null,
  campaign_id uuid null references public.ifund_campaigns(id) on delete set null,
  target_id text not null check (char_length(target_id) between 1 and 128),
  post_text text not null check (char_length(post_text) between 1 and 2000),
  post_link text null check (post_link is null or post_link ~ '^https://'),
  draft_id uuid null,
  status text not null default 'pending' check (status in ('pending', 'posted', 'failed')),
  provider_post_id text null,
  provider_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, operation_id)
);
create index if not exists ifund_publish_receipts_owner_created_idx
  on public.ifund_publish_receipts(owner_id, created_at desc);
alter table public.ifund_publish_receipts enable row level security;
revoke all privileges on table public.ifund_publish_receipts from public, anon, authenticated;
grant all privileges on table public.ifund_publish_receipts to service_role;

-- Claim (or return) the receipt for one publish attempt. Called by the
-- publish worker with the service-role key before the provider is called.
create or replace function public.ifund_publish_claim(
  p_owner_id uuid, p_operation_id uuid, p_provider text, p_campaign_id uuid,
  p_target_id text, p_text text, p_link text, p_draft_id uuid
)
returns table(id uuid, owner_id uuid, provider text, operation_id uuid,
  campaign_id uuid, target_id text, post_text text, post_link text,
  draft_id uuid, status text, provider_post_id text, provider_error text,
  created_at timestamptz)
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare v_row public.ifund_publish_receipts;
begin
  if p_owner_id is null or p_operation_id is null or p_provider <> 'facebook_pages'
     or p_target_id is null or char_length(p_target_id) = 0 or char_length(p_target_id) > 128
     or p_text is null or char_length(btrim(p_text)) = 0 or char_length(p_text) > 2000
     or (p_link is not null and p_link !~ '^https://') then
    raise exception 'Invalid publish receipt payload' using errcode = '22023';
  end if;
  if p_campaign_id is not null and not exists (
      select 1 from public.ifund_campaigns c
      where c.id = p_campaign_id and c.owner_id = p_owner_id) then
    raise exception 'Campaign not found' using errcode = '22023';
  end if;
  insert into public.ifund_publish_receipts
    (owner_id, provider, operation_id, campaign_id, target_id, post_text, post_link, draft_id, status)
  values
    (p_owner_id, p_provider, p_operation_id, p_campaign_id, p_target_id, btrim(p_text), p_link, p_draft_id, 'pending')
  on conflict (owner_id, operation_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.ifund_publish_receipts
     where owner_id = p_owner_id and operation_id = p_operation_id;
  end if;
  if v_row.id is null then
    raise exception 'Publish receipt could not be recorded' using errcode = '55000';
  end if;
  return query select v_row.id, v_row.owner_id, v_row.provider, v_row.operation_id,
    v_row.campaign_id, v_row.target_id, v_row.post_text, v_row.post_link,
    v_row.draft_id, v_row.status, v_row.provider_post_id, v_row.provider_error,
    v_row.created_at;
end $$;
revoke all on function public.ifund_publish_claim(uuid, uuid, text, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.ifund_publish_claim(uuid, uuid, text, uuid, text, text, text, uuid) to service_role;

-- Complete a claimed receipt after the provider call. Only a pending row
-- moves; a posted publish also acknowledges the queued draft it came from.
create or replace function public.ifund_publish_complete(
  p_owner_id uuid, p_operation_id uuid, p_status text,
  p_provider_post_id text, p_provider_error text, p_draft_id uuid
)
returns boolean
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare v_id uuid;
begin
  if p_status not in ('posted', 'failed') then
    raise exception 'Invalid receipt status' using errcode = '22023';
  end if;
  update public.ifund_publish_receipts
     set status = p_status,
         provider_post_id = case when p_status = 'posted' then p_provider_post_id else provider_post_id end,
         provider_error = case when p_status = 'failed'
           then left(coalesce(p_provider_error, 'The provider did not accept this post.'), 200)
           else null end,
         updated_at = now()
   where owner_id = p_owner_id and operation_id = p_operation_id and status = 'pending'
   returning id into v_id;
  if v_id is null then return false; end if;
  if p_status = 'posted' and p_draft_id is not null then
    update public.ifund_editorial_agent_reviews
       set review_status = 'acknowledged', updated_at = now()
     where id = p_draft_id and owner_id = p_owner_id and review_status = 'queued'
       and left(finding_id, 11) = 'post_draft_';
  end if;
  return true;
end $$;
revoke all on function public.ifund_publish_complete(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.ifund_publish_complete(uuid, uuid, text, text, text, uuid) to service_role;

-- Member-safe read of the caller's own publish receipts (newest first).
create or replace function public.ifund_my_publish_receipts()
returns table(provider text, operation_id uuid, status text, target_id text,
  campaign_id uuid, provider_post_id text, provider_error text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare v_owner uuid := auth.uid();
begin
  if v_owner is null or not coalesce(public.ifund_current_account_is_active(), false)
    then raise exception 'Active account required' using errcode = '42501'; end if;
  return query select r.provider, r.operation_id, r.status, r.target_id,
    r.campaign_id, r.provider_post_id, r.provider_error, r.created_at
    from public.ifund_publish_receipts r
    where r.owner_id = v_owner order by r.created_at desc limit 20;
end $$;
revoke all on function public.ifund_my_publish_receipts() from public, anon;
grant execute on function public.ifund_my_publish_receipts() to authenticated;

-- Agent post draft into the existing editorial review queue. The member's
-- share choice is the gate: only 'draft' and 'review' let an agent prepare
-- a draft; 'manual', 'off', or no saved choice means the member shares it
-- themselves. The draft is a proposal only — posting it still needs the
-- member to press Post in the review queue or the composer.
create or replace function public.ifund_submit_post_draft(
  p_campaign_id uuid, p_provider text, p_text text, p_link text, p_lead_agent text
)
returns table(review_id uuid, finding_id text, lead_agent text, review_status text)
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare
  v_owner uuid := auth.uid();
  v_choice text;
  v_finding text;
  v_agent text := coalesce(nullif(p_lead_agent, ''), 'echo');
  v_row public.ifund_editorial_agent_reviews;
  v_provider_name text := case p_provider when 'facebook_pages' then 'Facebook Pages' else p_provider end;
begin
  if v_owner is null or not coalesce(public.ifund_current_account_is_active(), false)
    then raise exception 'Active account required' using errcode = '42501'; end if;
  if p_provider <> 'facebook_pages' then
    raise exception 'Choose a supported provider' using errcode = '22023';
  end if;
  if v_agent not in ('story', 'echo', 'polaris', 'nexus', 'orbit') then
    raise exception 'Choose a valid agent' using errcode = '22023';
  end if;
  if p_campaign_id is null or not exists (
      select 1 from public.ifund_campaigns c
      where c.id = p_campaign_id and c.owner_id = v_owner) then
    raise exception 'Choose an owned campaign for this draft' using errcode = '22023';
  end if;
  if p_text is null or char_length(btrim(p_text)) = 0 or char_length(p_text) > 2000 then
    raise exception 'Draft text must be between 1 and 2000 characters' using errcode = '22023';
  end if;
  if p_link is not null and p_link !~ '^https://' then
    raise exception 'A shared link must be a valid https address' using errcode = '22023';
  end if;
  select choice into v_choice from public.ifund_member_share_choices
   where owner_id = v_owner and provider = p_provider;
  if v_choice is null or v_choice not in ('draft', 'review') then
    raise exception 'Agent drafting is off for this provider. Change the sharing preference to let an agent prepare drafts.' using errcode = '22023';
  end if;
  v_finding := 'post_draft_' || p_provider || '_' ||
    substr(md5(p_provider || '|' || p_text || '|' || coalesce(p_link, '') || '|' || p_campaign_id::text), 1, 16);
  insert into public.ifund_editorial_agent_reviews
    (owner_id, campaign_id, finding_id, lead_agent, review_agents, task_title, suggested_action, discussion, review_status)
  values
    (v_owner, p_campaign_id, v_finding, v_agent, array['nexus', 'story', 'polaris']::text[],
     'Post draft for ' || v_provider_name,
     'Review this draft, then post it from the review queue or the Connections composer. Nothing is posted until you approve it.',
     jsonb_build_array(jsonb_build_object(
       'agent', v_agent, 'kind', 'post_draft', 'text', btrim(p_text),
       'provider', p_provider, 'link', p_link, 'campaign_id', p_campaign_id::text)),
     'queued')
  on conflict (owner_id, campaign_id, finding_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.ifund_editorial_agent_reviews
     where owner_id = v_owner and campaign_id = p_campaign_id and finding_id = v_finding;
  end if;
  return query select v_row.id, v_row.finding_id, v_row.lead_agent, v_row.review_status;
end $$;
revoke all on function public.ifund_submit_post_draft(uuid, text, text, text, text) from public, anon;
grant execute on function public.ifund_submit_post_draft(uuid, text, text, text, text) to authenticated;
