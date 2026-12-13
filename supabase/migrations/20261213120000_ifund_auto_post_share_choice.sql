-- Premium agent auto-posting opt-in (owner decision 2026-12-13):
-- "Agent auto posting needs to be for subscribed users, and manual posting
-- automation from iFund for regular users."
--
-- SOURCE ONLY — do not apply blindly. Apply after
-- 20261113080000_ifund_member_connections_hub.sql (share choices) and
-- 20261128180300_ifund_publish_receipts.sql (draft RPC + receipts), and
-- deploy the matching worker/publish.js in the same release window:
-- - Migration first, old worker: 'auto' becomes settable and drafts queue
--   for review; nothing auto-posts until the new worker is live. Safe.
-- - Worker first, old schema: 'auto' can never be saved (check constraint),
--   so drafts keep queueing exactly as today. Safe.
--
-- Design:
-- - New share choice 'auto': the member's explicit, revocable standing
--   authorization for agent drafts to publish on submit. Default stays
--   'manual'; 'draft'/'review' (free, per-post approval) are unchanged.
-- - Only a paid subscriber may set 'auto'. Eligibility is the authoritative
--   ifund_story_subscription() entitlement (active level>=1, or verified
--   admin/super-admin admin_granted) — the same premium gating the worker
--   re-checks at publish time, so a lapsed subscription degrades to
--   review-queue drafting instead of posting.
-- - 'auto' is only valid for providers with a publish adapter
--   (facebook_pages, saved from the Connections catalog as 'facebook').
--   Other platforms keep manual/draft/review/off until an adapter and
--   provider approval exist; the choice must never imply posting iFund
--   cannot actually perform.
-- - Repair: share choices are saved under the catalog id 'facebook' while
--   the draft RPC looked up 'facebook_pages', so agent drafting could never
--   match a saved choice. Both functions now accept either key, and
--   ifund_set_share_choice accepts 'facebook_pages' as a provider.

alter table public.ifund_member_share_choices
  drop constraint if exists ifund_member_share_choices_choice_check;
alter table public.ifund_member_share_choices
  add constraint ifund_member_share_choices_choice_check
  check (choice in ('manual', 'draft', 'review', 'off', 'auto'));

create or replace function public.ifund_set_share_choice(p_provider text,p_choice text)
returns boolean language plpgsql volatile security definer set search_path='' set row_security='off' as $$
declare v_sub jsonb;
begin
 if not public.ifund_member_connection_allowed() then
   raise exception 'Verified active account required' using errcode='42501';
 end if;
 if p_provider is null or p_provider not in ('justgiving','gofundme','kickstarter','indiegogo','fundrazr','fundly','givesendgo','kofi','buymeacoffee','patreon','spotfund','eventbrite','gumroad','custom','givebutter','donorbox','wordpress_com','bluesky','mastodon','facebook','facebook_pages','instagram','threads','x','linkedin','tiktok','pinterest','reddit','youtube','discord','gmail','googledrive','googlecalendar','google_contacts','google_photos','googlesheets','googledocs','googleforms','googletasks','slack','notion','outlook','microsoft_teams','one_drive','dropbox','github','gitlab','google')
   or p_choice not in ('manual','draft','review','off','auto') then
   raise exception 'Invalid sharing preference' using errcode='22023';
 end if;
 if p_choice = 'auto' then
   if p_provider not in ('facebook','facebook_pages') then
     raise exception 'Auto-posting is not available for this platform yet. Choose review-first drafting instead.' using errcode='22023';
   end if;
   begin
     v_sub := public.ifund_story_subscription();
   exception when others then
     v_sub := null;
   end;
   if not (coalesce((v_sub->>'admin_granted')::boolean, false)
       or (coalesce((v_sub->>'active')::boolean, false)
           and coalesce((v_sub->>'level')::integer, 0) >= 1)) then
     raise exception 'Auto-posting is a Premium feature for paid subscribers. Review each post first, or subscribe to turn on auto-posting.' using errcode='42501';
   end if;
 end if;
 insert into public.ifund_member_share_choices(owner_id,provider,choice)
 values(auth.uid(),p_provider,p_choice)
 on conflict(owner_id,provider) do update set choice=excluded.choice,updated_at=now();
 return true;
end $$;
revoke all on function public.ifund_set_share_choice(text,text) from public,anon;
grant execute on function public.ifund_set_share_choice(text,text) to authenticated;

-- Agent post draft into the existing editorial review queue. 'draft',
-- 'review', and 'auto' let an agent prepare a draft; the worker publishes
-- on submit only for 'auto' with a currently-eligible paid subscription
-- and a verified connected provider, otherwise the draft queues for the
-- member's per-post approval. The choice lookup accepts the catalog alias
-- ('facebook') as well as the publish provider id ('facebook_pages'),
-- preferring an exact provider match.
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
