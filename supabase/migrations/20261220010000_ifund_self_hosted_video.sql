-- Self-hosted video generation: a member's own server (ComfyUI / IFund
-- Connector / Custom API) renders their video; IFund dispatches or queues
-- the job, then downloads and stores the result through the existing
-- private media pipeline. Owner direction 2026-12-20.
--
-- Additive only. Apply before deploying Worker code that reads this
-- table; existing providers are unaffected either way (they never
-- reference the new table or the 'awaiting_self_hosted' state).
--
-- One server config per member. The API key is stored only as an
-- AES-GCM envelope (worker/oauth.js encryptOAuthValue, same key material
-- as OAuth tokens) and is write-only from the UI: the Worker never
-- returns it to the browser. The connector token is shown to the member
-- once at save time and stored only as a SHA-256 hash; saving again
-- rotates it. No browser access: the Worker mediates every read/write
-- with the service role after verifying the member, exactly like
-- ifund_video_generations.

create table if not exists public.ifund_self_hosted_video_servers (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  server_type text not null check (server_type in ('comfyui','connector','custom')),
  -- Public https base URL for comfyui/custom (SSRF-validated in the
  -- Worker before save and again before every fetch). For connector it
  -- is an optional label of where the connector renders (often a local
  -- ComfyUI address); IFund never fetches it.
  base_url text check (base_url is null or char_length(base_url) between 1 and 2048),
  api_key_ciphertext jsonb,
  model text not null default 'Wan2.2-TI2V-5B'
    check (char_length(model) between 1 and 120),
  -- Optional member-supplied ComfyUI workflow (API format) replacing the
  -- pinned bundle workflow; size-capped in the Worker.
  workflow_json jsonb,
  connector_token_hash text
    check (connector_token_hash is null or connector_token_hash ~ '^[a-f0-9]{64}$'),
  connector_last_seen_at timestamptz,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_detail text check (last_test_detail is null or char_length(last_test_detail) <= 300),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  check (server_type = 'connector' or base_url is not null)
);
alter table public.ifund_self_hosted_video_servers enable row level security;
revoke all on public.ifund_self_hosted_video_servers from public, anon, authenticated;

-- Connector auth looks the owner up by token hash.
create unique index if not exists ifund_self_hosted_video_servers_token
  on public.ifund_self_hosted_video_servers(connector_token_hash)
  where connector_token_hash is not null;

-- Jobs: the pickup/dispatch-ready state for self-hosted jobs, mirroring
-- 'awaiting_concierge'. The brief column (20261128010000) carries the
-- discretion-scanned generation brief the member's server renders from.
alter table public.ifund_video_generations
  drop constraint if exists ifund_video_generations_state_check;
alter table public.ifund_video_generations
  add constraint ifund_video_generations_state_check
  check (state in ('submitted','running','provider_pending',
    'provider_completed','awaiting_concierge','awaiting_self_hosted',
    'completed','failed'));

create index if not exists ifund_video_generations_self_hosted_queue
  on public.ifund_video_generations(created_at)
  where provider = 'self-hosted' and state = 'awaiting_self_hosted';
create index if not exists ifund_video_generations_provider_state
  on public.ifund_video_generations(provider, state, created_at);
