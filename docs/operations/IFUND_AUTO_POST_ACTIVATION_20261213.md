> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Agent auto-posting (Premium) + manual posting automation (free) — activation checklist

Owner decision 2026-12-13: "Agent auto posting needs to be for subscribed
users, and manual posting automation from iFund for regular users."

## What is implemented (source)

- **Free / regular users — manual posting automation.** Connections composer
  ("Post now") plus agent drafts (`POST /api/publish/drafts`, share choice
  `draft`/`review`) that queue in the editorial review queue. The member
  approves and posts each item. No scheduling, no automation.
- **Paid subscribers — agent auto-posting.** Share choice `auto` (explicit,
  revocable opt-in in Connections → Facebook → sharing preference) makes an
  agent-submitted draft publish on submit through the existing adapter path:
  draft row first, receipt claimed by `operation_id` **before** the provider
  call, duplicate submissions return the stored receipt instead of posting
  twice, provider failure leaves the draft queued and the receipt `failed`
  for an honest retry (new `operation_id`, e.g. posting from the review
  queue). Deterministic default `operation_id` makes identical agent retries
  idempotent; agents may supply their own.
- **Premium gate is server-side, twice.** `ifund_set_share_choice` refuses
  `auto` for non-subscribers, and `worker/publish.js` re-checks the
  authoritative `ifund_story_subscription()` entitlement (classified by the
  existing premium-gating `classifyMemberAccess`: active level ≥ 1, or
  verified admin/super-admin) at publish time. A lapsed subscription
  degrades `auto` to review-queue drafting. An explicit `auto: true` or
  `scheduled_at` attempt by a non-subscriber fails closed with 403; a
  subscriber `scheduled_at` attempt returns 501 (see Scheduling).
- **Readiness** (`GET /api/publish/readiness`) reports per-provider publish
  and auto-post capability, `premium_required: true`, `scheduling: false`,
  and the member's own subscription eligibility + share choices.
- **Repair:** share choices are saved under the catalog id `facebook` while
  the draft RPC looked up `facebook_pages`, so agent drafting could never
  match a saved choice. Both now accept either key.

Entitlement ambiguity, recorded not invented: the authoritative RPC counts
trialing/day-pass entitlements as level ≥ 1 and grants verified admins
`admin_granted`. Auto-posting reuses that premium-gating classification
exactly; excluding trials/admins would need a separate owner pricing
decision (as was made for the paid campaign-email add-on).

## Scheduling — next step, not faked

There is no publish queue/cron that can reach the encrypted token vault
(Cloudflare cron triggers are not configured for this Worker; pg_cron
cannot call the provider adapters). Auto-post-on-submit is implemented;
scheduled auto-posting needs a durable queue + scheduled Worker invocation
with the same receipt-before-call and entitlement re-check at fire time.

## Per-platform blockers (nothing below is live posting today)

| Platform | Adapter | Blocker before any posting |
| --- | --- | --- |
| Facebook Pages | Yes (`facebook_pages`, `pages_manage_posts`) | Meta app registration + App Review for `pages_manage_posts`; bind `META_OAUTH_CLIENT_ID`/`META_OAUTH_CLIENT_SECRET`; set `META_PAGES_APPROVED=true`; member connects Page with posting task |
| LinkedIn | No | LinkedIn app + posting approval (`w_member_social` is stripped unless `LINKEDIN_POSTING_APPROVED=true`); then build adapter + receipts provider check |
| Instagram | No | Meta/Instagram business app review (`INSTAGRAM_BUSINESS_APPROVED`), content-publish permission, adapter |
| X | No | X app registration, `tweet.write` approval (`X_PUBLISHING_APPROVED=true`), paid API tier decision, adapter |
| TikTok | No | TikTok app + video-upload audit (`TIKTOK_VIDEO_UPLOAD_APPROVED`), adapter |
| YouTube | No | Google OAuth verified for upload scope (`YOUTUBE_UPLOAD_APPROVED`), adapter; existing token expired 2026-12-02 |
| Discord / GitHub / Slack / Eventbrite / Google | No (identity only) | Posting scopes + app review per provider, adapter each; Slack client id missing in registry |

OAuth providers bound today (none live-verified for posting): google,
youtube, github, discord, linkedin, eventbrite, slack.

## Activation sequence (deploy/env are separate, owner-authorized steps)

1. Apply `supabase/migrations/20261213120000_ifund_auto_post_share_choice.sql`
   (after the connections-hub and publish-receipts migrations). Safe before
   or after the worker deploy; see the migration header.
2. Deploy the worker/Pages build containing this change (merge ≠ deploy).
3. Complete Meta app registration + App Review; bind
   `META_OAUTH_CLIENT_ID`/`META_OAUTH_CLIENT_SECRET`; set
   `META_PAGES_APPROVED=true`.
4. Set `IFUND_PUBLISH_ENABLED=enabled` in the production environment
   (currently off/unverified). Until then every publish route fails closed
   with 503 and the composer says posting is not enabled.
5. Verify with a real subscriber account: connect Facebook Page, set
   Auto-post (Premium), submit an agent draft, confirm one post + receipt;
   confirm a free account is refused `auto` and queues drafts for review.
6. Studio AI: `IFUND_STUDIO_ENABLED`/`IFUND_STUDIO_AI_ENABLED` are now
   env-driven in `apps/web/functions/api/[[path]].js` with the previous
   defaults (enabled/disabled). Binding `IFUND_STUDIO_AI_ENABLED=enabled`
   (plus the AI binding/service) turns Studio AI on without a code edit.
