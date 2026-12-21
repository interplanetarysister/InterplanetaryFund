# Interplanetary Fund public site (apps/web)

> **Current state (Dec 17, 2026):** this file's porting notes are historical. Live product: tiers Free/Premium/Unlimited, ZENITH (formerly NEXUS) single-agent front door, planets points-only, inbox + scheduling merged (PR #544). See [../../docs/operations/CURRENT_STATE_20261217.md](../../docs/operations/CURRENT_STATE_20261217.md) and the root [README](../../README.md).


Standalone React + Vite + Tailwind port of the public pages of the Interplanetary Fund web app, taken from the Base44 export (`migration/reference/2026-10-25-base44-export/`). It has no Base44 dependencies.

## Run locally

```bash
cd apps/web
cp .env.example .env.local   # fill in publishable values
npm install
npm run dev                  # http://localhost:5173
npm run build                # outputs dist/
npm run preview
```

Node 20 or newer.

## Private campaign document rollout

The owner-only fundraising document library remains disabled by default. Its legacy Supabase Storage adapter is source-only and conflicts with the canonical R2-only media contract. Do not enable `VITE_IFUND_CAMPAIGN_DOCUMENTS_ENABLED` or apply its unapplied migrations as a rollout shortcut. First reconcile private R2 storage and metadata authorization, verify two owners' upload/download/revoke/delete behavior and obtain the applicable preview-first release acceptance. Story and reviewed administrative erasure have separate server flags; browser flags never replace server authorization. No document storage, SQL, or provider activation was performed by this source integration.

## Environment variables

| Name | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL (canonical project `ssibsfmtodgximseeqsv` only) |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable/anon key only. Never a service-role key. |

Never commit real values. Without them the site still renders, and Discover and Campaign pages show the original "couldn't load" retry card.

## What is ported

- `/` Home, `/about` About, `/terms` Terms, `/privacy` Privacy
- `/discover` Discover and `/campaign/:id` Campaign detail, inside the original Layout (sidebar, mobile header, drawer, bottom nav, quick actions, back-to-top, legal footer)
- The original `index.css`, `styles-ifund-studio.css`, Tailwind config, shadcn ui components actually used (button, input, badge, progress, skeleton, dialog, image), brand assets, copy, and the light/dark theme logic from `App.jsx`
- Every route from the original app that is not ported yet stays linked and opens a branded "Coming soon on the new platform" page. Unknown routes show the original 404 page.

## Data

`src/api/publicData.js` uses `@supabase/supabase-js` and the anon key:

- Campaign list: RLS-filtered read of `public.ifund_campaigns`, requiring `status=active`; the original cards use the stored real title, summary, story, category, cover image and goal. Raised totals and donor counts remain `null` until independently reconciled.
- Campaign detail: public lookup by canonical UUID with the same `status=active` restriction. The earlier proposed `ifund_public_campaign_detail` RPC is no longer required and its pending old-project SQL must NOT be applied for this frontend.
- The public data client explicitly rejects Supabase URLs outside `ssibsfmtodgximseeqsv`; do not mix old Worker/JWKS secrets or project settings. The destination has zero published campaigns as of the October 28 read-only inspection. Empty state does not mean existing Base44 records were deleted.

## Public Help Center

`/help` and `/help/:slug` now use the original topic-grid/search/article composition and public, locally bundled guidance, without calling Base44. These currently document migration availability rather than pretending previously created help records or support tickets have been imported. The contact link opens an email draft and is not a verified support-ticket transaction.

## Donations

Campaign donations are paused, as on the live site. The "CAMPAIGN DONATIONS ARE CURRENTLY PAUSED" banner is kept and campaign checkout is disabled. The separate Interplanetary Fund platform-support PayPal link (unchanged from the original) still appears where it did before.

## Owner campaign lifecycle

A signed-in member can now take a campaign all the way from a private draft to a publicly discoverable campaign, and back:

| Route | Purpose |
| --- | --- |
| `/create` | Write a new campaign and save it as a private draft |
| `/campaigns` | List every campaign the member owns, with publish / pause / resume / delete |
| `/campaigns/:id/edit` | Edit one owned campaign and publish or pause it |

Rules enforced in `src/lib/campaignLifecycle.js` and `src/api/ownerCampaigns.js`:

- Status follows `draft → active → paused`, and `paused → active`. `active → draft` and `paused → draft` are refused.
- Publishing requires a non-empty title, summary and story plus a goal greater than zero. This mirrors the database constraint `ifund_publish_complete` in `supabase/migrations/20261025011400_initial.sql`, so a publish is never sent when it must fail.
- Every read and write is scoped to `owner_id = auth.uid()` and every returned row is verified before success is reported. Supabase row level security remains authoritative; the client checks are UX only.
- Deleting is restricted to drafts, matching the audited Worker policy in `worker/campaignWrites.js`. A published campaign is paused instead, because it may already have donors.
- Publishing changes visibility only. It does not enable donations, create ledger rows, or call a payment provider.

`src/hooks/useAuthSession.js` makes the app shell session-aware, so a signed-in member sees the member navigation. It is a client hint; it grants no access by itself.

## Not ported (yet)

The current code includes Supabase sign-in/registration, an owner dashboard, owner campaign management (publish, pause, resume, edit, draft delete), private campaign draft saving, and an opt-in campaign-writing assistant backed by the existing authenticated Supabase Edge Function `ifund-campaign-draft-preview`. These are not yet proof of complete end-to-end production acceptance: no browser test has run against a real Supabase session, the destination project has no Auth users and no published campaigns, and runtime row level security has not been verified against staging. Payment checkout, withdrawals, agent/workflow parity, all 59 historical route behaviors, and provider integrations remain incomplete or gated.

## Assets

The Base44-hosted logo and hero images (media.base44.com) were replaced with local files. The logo uses `public/ifund-logo.jpg`. The home hero loads `public/images/home-hero.png`. That file could not be downloaded during the port, so add it to restore the original hero art. Until then the deep-space gradient shows on its own.

## Preview deploys

The preview workflow is staged at `apps/web/ci/web-preview.yml`, but is **not installed** at `.github/workflows/web-preview.yml` because the connected token could not write workflow files. No PR-triggered build should be presumed to run until that placement is verified. If the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` exist, it deploys to the separate Cloudflare Pages project `ifund-web-preview` and comments the URL. Otherwise it uploads `dist` as an artifact. It never touches DNS, production, or the existing Pages project.

## Cloudflare Pages deployment — 2026-11-01

The `interplanetaryfund-migration-preview` Cloudflare Pages project is connected to `interplanetarysister/InterplanetaryFund` main. Its production build runs `npm --prefix apps/web install --no-audit --no-fund && npm --prefix apps/web test && npm --prefix apps/web run build`, with output `apps/web/dist`. Main-branch automatic deployments were enabled for this separate project on 2026-11-01. This is distinct from `interplanetaryfund-migration` (the current domain's Pages project), whose Git source and cutover must be reconciled and verified separately. New code is not claimed live until the corresponding Cloudflare deployment succeeds. Financial operations remain disabled.
