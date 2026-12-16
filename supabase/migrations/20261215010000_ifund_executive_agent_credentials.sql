-- Scoped executive-agent credentials (2026-12-15).
--
-- A disclosed AI executive agent (first holder: Hera, handle `hera`) acts
-- through a server-issued, least-privilege bearer credential bound to its
-- own member account, instead of a shared mailbox password or a human
-- session. Only the SHA-256 hash and a non-secret lookup prefix are
-- stored; the plaintext token is shown once to the issuing super_admin
-- and never persisted or logged.
--
-- Scopes are an allowlist enforced here by CHECK constraint and again in
-- worker/executiveCredentials.js. There is deliberately NO admin, payout,
-- payment, or financial scope: such a credential cannot be represented,
-- let alone issued.
--
-- Additive and idempotent. Apply order: this migration is independent of
-- other pending work; apply it before deploying the Worker/Pages code
-- that calls ifund_exec_credential_authorize, or executive-token requests
-- fail closed with 503 until it lands. Member JWT paths are unaffected
-- either way.

create table if not exists public.ifund_executive_credentials (
  id uuid primary key default gen_random_uuid(),
  agent_handle text not null check (agent_handle ~ '^[A-Za-z0-9_-]{3,32}$'),
  subject_user_id uuid not null references auth.users(id) on delete cascade,
  token_prefix text not null unique check (token_prefix ~ '^[A-Za-z0-9]{12}$'),
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] not null check (
    cardinality(scopes) between 1 and 9
    and scopes <@ array[
      'campaign:draft', 'campaign:create', 'story:generate',
      'media:generate', 'social:draft', 'social:post',
      'profile:avatar', 'agent:chat', 'agent:executor'
    ]::text[]
  ),
  rate_limit_per_hour integer not null default 120
    check (rate_limit_per_hour between 1 and 1000),
  expires_at timestamptz not null,
  revoked_at timestamptz null,
  revoke_reason text null check (revoke_reason is null or char_length(revoke_reason) <= 200),
  rotated_from_id uuid null references public.ifund_executive_credentials(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  last_used_at timestamptz null,
  check (expires_at > created_at)
);
create index if not exists ifund_executive_credentials_subject_idx
  on public.ifund_executive_credentials(subject_user_id, created_at desc);
alter table public.ifund_executive_credentials enable row level security;
alter table public.ifund_executive_credentials force row level security;
revoke all privileges on table public.ifund_executive_credentials
  from public, anon, authenticated;
grant all privileges on table public.ifund_executive_credentials to service_role;

create table if not exists public.ifund_executive_credential_audit (
  id bigint generated always as identity primary key,
  credential_id uuid null references public.ifund_executive_credentials(id) on delete set null,
  token_prefix text not null check (token_prefix ~ '^[A-Za-z0-9]{12}$'),
  scope text not null check (char_length(scope) between 1 and 64),
  route text not null check (char_length(route) between 1 and 200),
  method text not null check (method in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE')),
  allowed boolean not null,
  status integer not null check (status in (200, 401, 403, 429)),
  created_at timestamptz not null default now()
);
create index if not exists ifund_executive_credential_audit_cred_time_idx
  on public.ifund_executive_credential_audit(credential_id, created_at desc);
alter table public.ifund_executive_credential_audit enable row level security;
alter table public.ifund_executive_credential_audit force row level security;
revoke all privileges on table public.ifund_executive_credential_audit
  from public, anon, authenticated;
grant all privileges on table public.ifund_executive_credential_audit to service_role;

-- Atomic authorize: hash match, expiry, revocation, scope, and the
-- per-credential hourly rate limit are decided under a row lock, and an
-- audit row is written for every attempt (allowed or denied). The token
-- plaintext never reaches the database; the Worker sends only its hash.
-- Service-role only: anon/authenticated cannot call this at all.
create or replace function public.ifund_exec_credential_authorize(
  p_prefix text, p_token_hash text, p_scope text, p_route text, p_method text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare
  v_cred public.ifund_executive_credentials;
  v_status integer;
  v_recent integer;
begin
  if p_prefix is null or p_prefix !~ '^[A-Za-z0-9]{12}$'
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_scope is null or p_scope not in (
       'campaign:draft', 'campaign:create', 'story:generate',
       'media:generate', 'social:draft', 'social:post',
       'profile:avatar', 'agent:chat', 'agent:executor')
     or p_route is null or char_length(p_route) > 200
     or p_method not in ('GET', 'POST', 'PATCH', 'PUT', 'DELETE') then
    return jsonb_build_object('allowed', false, 'status', 401);
  end if;

  select * into v_cred
    from public.ifund_executive_credentials
   where token_prefix = p_prefix
   for update;

  if v_cred.id is null or v_cred.token_hash <> p_token_hash
     or v_cred.revoked_at is not null or v_cred.expires_at <= now() then
    v_status := 401;
  elsif not (p_scope = any (v_cred.scopes)) then
    v_status := 403;
  else
    select count(*) into v_recent
      from public.ifund_executive_credential_audit
     where credential_id = v_cred.id
       and allowed
       and created_at > now() - interval '1 hour';
    if v_recent >= v_cred.rate_limit_per_hour then
      v_status := 429;
    else
      v_status := 200;
    end if;
  end if;

  insert into public.ifund_executive_credential_audit
    (credential_id, token_prefix, scope, route, method, allowed, status)
  values
    (v_cred.id, p_prefix, p_scope, left(p_route, 200), p_method,
     v_status = 200, v_status);

  if v_status <> 200 then
    return jsonb_build_object('allowed', false, 'status', v_status);
  end if;

  update public.ifund_executive_credentials
     set last_used_at = now()
   where id = v_cred.id;

  return jsonb_build_object(
    'allowed', true,
    'status', 200,
    'credential_id', v_cred.id,
    'subject_user_id', v_cred.subject_user_id,
    'agent_handle', v_cred.agent_handle,
    'scopes', to_jsonb(v_cred.scopes)
  );
end $$;
revoke all on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ifund_exec_credential_authorize(text, text, text, text, text)
  to service_role;

-- Executive-agent social draft: the service-role twin of
-- ifund_submit_post_draft (20261213120000) for a credential-bound agent
-- account. Identical safety shape: owned campaign only, share choice must
-- permit agent drafting, and the draft always lands in the human review
-- queue ('queued'). It never posts externally and never auto-posts; the
-- member's go-ahead in the review queue remains the publishing step.
create or replace function public.ifund_exec_submit_post_draft(
  p_owner_id uuid, p_campaign_id uuid, p_provider text,
  p_text text, p_link text, p_lead_agent text
)
returns table(review_id uuid, finding_id text, lead_agent text, review_status text)
language plpgsql volatile security definer set search_path = '' set row_security = 'off'
as $$
#variable_conflict use_column
declare
  v_choice text;
  v_finding text;
  v_agent text := coalesce(nullif(p_lead_agent, ''), 'echo');
  v_row public.ifund_editorial_agent_reviews;
  v_provider_name text := case p_provider when 'facebook_pages' then 'Facebook Pages' else p_provider end;
begin
  if p_owner_id is null or not exists (
      select 1 from public.ifund_profiles p where p.id = p_owner_id) then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  if p_provider <> 'facebook_pages' then
    raise exception 'Choose a supported provider' using errcode = '22023';
  end if;
  if v_agent not in ('story', 'echo', 'polaris', 'nexus', 'orbit') then
    raise exception 'Choose a valid agent' using errcode = '22023';
  end if;
  if p_campaign_id is null or not exists (
      select 1 from public.ifund_campaigns c
      where c.id = p_campaign_id and c.owner_id = p_owner_id) then
    raise exception 'Choose an owned campaign for this draft' using errcode = '22023';
  end if;
  if p_text is null or char_length(btrim(p_text)) = 0 or char_length(p_text) > 2000 then
    raise exception 'Draft text must be between 1 and 2000 characters' using errcode = '22023';
  end if;
  if p_link is not null and p_link !~ '^https://' then
    raise exception 'A shared link must be a valid https address' using errcode = '22023';
  end if;
  select choice into v_choice from public.ifund_member_share_choices
   where owner_id = p_owner_id and provider in (p_provider, 'facebook')
   order by (provider = p_provider) desc limit 1;
  if v_choice is null or v_choice not in ('draft', 'review', 'auto') then
    raise exception 'Agent drafting is off for this provider. Change the sharing preference to let an agent prepare drafts.' using errcode = '22023';
  end if;
  v_finding := 'post_draft_' || p_provider || '_' ||
    substr(md5(p_provider || '|' || p_text || '|' || coalesce(p_link, '') || '|' || p_campaign_id::text), 1, 16);
  insert into public.ifund_editorial_agent_reviews
    (owner_id, campaign_id, finding_id, lead_agent, review_agents, task_title, suggested_action, discussion, review_status)
  values
    (p_owner_id, p_campaign_id, v_finding, v_agent, array['nexus', 'story', 'polaris']::text[],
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
     where owner_id = p_owner_id and campaign_id = p_campaign_id and finding_id = v_finding;
  end if;
  return query select v_row.id, v_row.finding_id, v_row.lead_agent, v_row.review_status;
end $$;
revoke all on function public.ifund_exec_submit_post_draft(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ifund_exec_submit_post_draft(uuid, uuid, text, text, text, text)
  to service_role;
