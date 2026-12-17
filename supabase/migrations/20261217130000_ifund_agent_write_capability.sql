-- Write-capability parity (2026-12-17): no agent is read-only.
-- 1) Builder queue idempotency enforced in the database: one task per
--    client request ref (concurrent retries lose the insert and the
--    worker returns the winner's receipt).
-- 2) Every specialist may lead an external-publish review draft; the
--    member's per-post approval in the review queue is unchanged.
create unique index if not exists ifund_builder_request_ref_uidx
  on public.ifund_platform_incident (builder_request_ref)
  where source = 'admin_builder_intake' and builder_request_ref is not null;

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
  if v_agent not in ('story', 'echo', 'polaris', 'nexus', 'orbit', 'forge', 'pulse', 'link', 'discover', 'reach') then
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
   where owner_id = v_owner and provider in (p_provider, 'facebook')
   order by (provider = p_provider) desc limit 1;
  if v_choice is null or v_choice not in ('draft', 'review', 'auto') then
    raise exception 'Agent drafting is off for this provider. Change the sharing preference to let an agent prepare drafts.' using errcode = '22023';
  end if;
  v_finding := 'post_draft_' || p_provider || '_' ||
    substr(md5(p_provider || '|' || p_text || '|' || coalesce(p_link, '') || '|' || p_campaign_id::text), 1, 16);
  insert into public.ifund_editorial_agent_reviews
    (owner_id, campaign_id, finding_id, lead_agent, review_agents, task_title, suggested_action, discussion, review_status)
  values
    (v_owner, p_campaign_id, v_finding, v_agent, array['nexus', 'story', 'polaris']::text[],
     'Post draft for ' || v_provider_name,
     case when v_choice = 'auto'
       then 'Auto-posting is on for this provider (Premium). If the auto-post did not complete, review this draft and post it here. Nothing else is posted without your subscription and opt-in staying active.'
       else 'Review this draft, then post it from the review queue or the Connections composer. Nothing is posted until you approve it.' end,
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
