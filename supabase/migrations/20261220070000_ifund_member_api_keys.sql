-- Member bring-your-own-key vault for Eclipse Studio providers
-- (owner go-ahead 2026-12-20; first provider: Gemini).
--
-- Server-only, same model as ifund_provider_tokens: client roles get
-- no table grants and no RLS policies; only the trusted Cloudflare
-- Worker service-role credential reads or mutates rows, always scoped
-- to the verified member's owner_id. key_ciphertext is the AES-GCM
-- envelope from worker/oauth.js encryptOAuthValue ({apiKey}); the raw
-- key is never stored. key_hint is the last 4 characters only, for
-- honest connected-state display.
--
-- Additive only. APPLY BEFORE deploying code from this branch:
-- worker/eclipseGemini.js reads/writes this table, and generation
-- fails closed (gemini_key_store_unavailable) without it. Runtime
-- env (Cloudflare, owner-pasted): IFUND_GEMINI_ENABLED=enabled,
-- GEMINI_API_KEY (optional shared platform key; member BYOK is
-- preferred), FIREBASE_APPCHECK_SECRET (server-side only).
begin;

create table if not exists public.ifund_member_api_keys (
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gemini')),
  key_ciphertext jsonb not null,
  key_hint text not null check (char_length(key_hint) = 4),
  status text not null default 'active' check (status in ('active')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider)
);

alter table public.ifund_member_api_keys enable row level security;
revoke all privileges on table public.ifund_member_api_keys
  from public, anon, authenticated;
grant all privileges on table public.ifund_member_api_keys
  to service_role;

commit;
