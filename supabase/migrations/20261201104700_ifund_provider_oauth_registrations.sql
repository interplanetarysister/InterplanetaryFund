begin;
-- OAuth app registrations for interplanetaryfund.com (one row per provider).
-- This is the durable record of the provider-side app: app id, client id,
-- redirect URIs, scopes, product/tier, console URL and binding status.
-- Client secrets are NEVER stored here (or in Git, or in any table). They live
-- only as Cloudflare Pages Function secrets on project
-- interplanetaryfund-migration. A client id is not a secret: it is sent in
-- every OAuth authorization URL.
-- Per-member connection records live elsewhere: public.ifund_provider_tokens
-- (encrypted tokens) and public.ifund_provider_connection_events, populated
-- when a member connects. ifund_connections_runtime.providers is an id-only
-- registry for managed-connection permissions, not a registration record.
-- Status: registered = app exists at the provider; bound = client id/secret
-- bound in Cloudflare production; live_verified = a member round-trip
-- (connect -> connected row + granted scopes -> disconnect -> reconnect)
-- passed on the live site; disabled = registration withdrawn.
create table if not exists public.ifund_provider_registrations (
  provider text primary key check (provider in ('google','youtube','linkedin','x','tiktok','facebook_pages','instagram','discord','github','twitch','slack','patreon','eventbrite','pinterest','reddit')),
  app_name text not null default 'Interplanetary Fund',
  app_id text,
  client_id text,
  redirect_uris text[] not null default '{}',
  scopes text[] not null default '{}',
  product text,
  tier text,
  console_url text,
  env_names text[] not null default '{}',
  status text not null default 'registered' check (status in ('registered','bound','live_verified','disabled')),
  notes text,
  evidence jsonb not null default '{}'::jsonb,
  registered_at timestamptz,
  bound_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.ifund_provider_registrations is 'Provider-side OAuth app registrations for IFund member sign-in. No secrets: client secrets live only in Cloudflare Pages Function secrets.';
comment on column public.ifund_provider_registrations.client_id is 'Public OAuth client id (sent in authorization URLs). Never a secret.';
comment on column public.ifund_provider_registrations.app_id is 'Provider-side application id (e.g. LinkedIn app id, Slack app id, Discord application id). Null when the provider has no separate app id or it was not recorded.';

alter table public.ifund_provider_registrations enable row level security;
revoke all on public.ifund_provider_registrations from public, anon, authenticated;

-- Seed: registrations verified 2026-11-28 to 2026-12-01. Only providers whose
-- app was actually created and verified are seeded. Client id is null where
-- the value was copied straight into Cloudflare and never recorded in the
-- working notes; fill it from the provider console (it is public).
insert into public.ifund_provider_registrations
  (provider, app_id, client_id, redirect_uris, scopes, product, tier, console_url, env_names, status, notes, evidence, registered_at, bound_at)
values
  ('google', null,
   '149740266464-eaekddjd0cjrfnjf0mr3ep6a7rtuqfhi.apps.googleusercontent.com',
   array['https://interplanetaryfund.com/oauth/callback/google','https://www.interplanetaryfund.com/oauth/callback/google'],
   array['openid','email','profile'],
   'Google OAuth 2.0 web client', null,
   'https://console.cloud.google.com/apis/credentials',
   array['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET'],
   'bound',
   'Web application "Interplanetary Fund" in Google Cloud project InterplanetaryFund. Consent screen published (External, 100-user cap). Original client secret created 2026-11-28 13:55 PST still Enabled in Google — delete/disable only after the new secret is confirmed working. Member reconnect blocked on Google 2-Step Verification (no phone available).',
   '{}'::jsonb, null, '2026-11-28 22:44:00+00'),
  ('youtube', null,
   '149740266464-eaekddjd0cjrfnjf0mr3ep6a7rtuqfhi.apps.googleusercontent.com',
   array['https://interplanetaryfund.com/oauth/callback/youtube','https://www.interplanetaryfund.com/oauth/callback/youtube'],
   array['openid','email','profile','https://www.googleapis.com/auth/youtube.readonly'],
   'YouTube Data API v3', null,
   'https://console.cloud.google.com/apis/credentials',
   array['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','YOUTUBE_OAUTH_ENABLED'],
   'bound',
   'Same Google OAuth client as google. YouTube Data API v3 enabled. Sensitive scope youtube.readonly is not yet verified (100-user cap, unverified-app screen until verified). Readiness confirmed live 2026-12-01.',
   '{}'::jsonb, null, '2026-11-28 22:44:00+00'),
  ('github', '4064017', 'Ov23lieiyek3IyXvTphX',
   array['https://interplanetaryfund.com/oauth/callback/github','https://www.interplanetaryfund.com/oauth/callback/github'],
   array['read:user'],
   'GitHub OAuth App', null,
   'https://github.com/settings/developers',
   array['GITHUB_OAUTH_CLIENT_ID','GITHUB_OAUTH_CLIENT_SECRET','GITHUB_OAUTH_ENABLED'],
   'bound',
   'OAuth App "Interplanetary Fund" (pre-existing; app id 4064017). New client secret added 2026-11-28 17:57 PST (the app''s only secret). Sign-in verified with interplanetarysister@gmail.com 2026-12-01; round-trip blocked on authenticator-app 2FA.',
   '{}'::jsonb, null, '2026-11-29 01:57:00+00'),
  ('discord', '1577271728986390559', null,
   array['https://interplanetaryfund.com/oauth/callback/discord','https://www.interplanetaryfund.com/oauth/callback/discord'],
   array['identify'],
   'Discord application', null,
   'https://discord.com/developers/applications',
   array['DISCORD_OAUTH_CLIENT_ID','DISCORD_OAUTH_CLIENT_SECRET','DISCORD_OAUTH_ENABLED'],
   'registered',
   'Application "Interplanetary Fund" created 2026-12-01; both OAuth2 redirect URIs saved. Client secret generation pending owner multi-factor authentication (password dialog, 2026-12-01 ~02:36 PST) — bind in Cloudflare after it is generated. Three saved passwords were rejected before the owner signed in herself; the working sign-in is interplanetarysister@gmail.com (username interplanetarysister3126).',
   '{}'::jsonb, '2026-12-01 10:36:19+00', null),
  ('slack', 'A0CNDNST9GR', null,
   array['https://interplanetaryfund.com/oauth/callback/slack','https://www.interplanetaryfund.com/oauth/callback/slack'],
   array['openid','profile'],
   'Slack app', null,
   'https://api.slack.com/apps',
   array['SLACK_OAUTH_CLIENT_ID','SLACK_OAUTH_CLIENT_SECRET','SLACK_OAUTH_ENABLED'],
   'bound',
   'App "Interplanetary Fund" created 2026-12-01 in workspace still titled "New Workspace". Public Distribution ON (Sharable URL present). User Token Scopes openid and profile. Client id not recorded in working notes — read it from Basic Information (it is public).',
   '{}'::jsonb, null, '2026-12-01 10:33:00+00'),
  ('linkedin', '264602627', '86eu3mn2z82sm1',
   array['https://interplanetaryfund.com/oauth/callback/linkedin','https://www.interplanetaryfund.com/oauth/callback/linkedin'],
   array['openid','profile','email'],
   'Sign In with LinkedIn using OpenID Connect', 'Standard Tier',
   'https://www.linkedin.com/developers/apps/264602627/auth',
   array['LINKEDIN_OAUTH_CLIENT_ID','LINKEDIN_OAUTH_CLIENT_SECRET','LINKEDIN_OIDC_ENABLED'],
   'bound',
   'Standalone app "Interplanetary Fund", associated with the LinkedIn Company Page; logo ifund-logo.jpg (1024x1024) accepted. w_member_social NOT requested (posting not approved; worker filters it unless LINKEDIN_POSTING_APPROVED=true). Live round-trip needs a production redeploy first.',
   '{"welcome_email": {"from": "api-noreply@linkedin.com", "date": "2026-12-01T10:29:26Z", "to": "interplanetarysister@gmail.com", "subject": "Welcome! Jumpstart your development with LinkedIn Sign In with LinkedIn using OpenID Connect"}}'::jsonb,
   '2026-12-01 10:29:26+00', '2026-12-01 10:33:00+00'),
  ('eventbrite', '915879', null,
   array['https://interplanetaryfund.com/oauth/callback/eventbrite'],
   array[]::text[],
   'Eventbrite OAuth app / API key', null,
   'https://www.eventbrite.com/myaccount/apps/915879/',
   array['EVENTBRITE_OAUTH_CLIENT_ID','EVENTBRITE_OAUTH_CLIENT_SECRET','EVENTBRITE_OAUTH_ENABLED'],
   'bound',
   'OAuth app / API key "Interplanetary Fund" created 2026-12-01 (account since Jan 27, 2019). Single redirect URI (apex) — Eventbrite allows one. Client id (Application Key) not recorded in working notes — read it from the key page (it is public). Round-trip failed 2026-12-01 02:15 PST: live site predates the binding; needs a production redeploy.',
   '{}'::jsonb, null, '2026-12-01 10:13:00+00')
on conflict (provider) do nothing;
commit;
