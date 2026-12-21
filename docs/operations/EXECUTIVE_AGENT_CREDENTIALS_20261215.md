# Executive-agent credentials — Hera (2026-12-15)

Scoped, server-issued credentials let a disclosed AI executive agent act on
IFund as its own member account, without a shared mailbox password or a
human session. First holder: **Hera** (handle `hera`). The
interplanetaryfund@gmail.com mailbox is not involved.

## Design

- Token shape `ifund_exec_<prefix>_<secret>`; only the SHA-256 hash and the
  non-secret prefix are stored (`ifund_executive_credentials`). The
  plaintext is shown **once**, in the issuance response, and is never
  logged or written to a file.
- Allowlist scopes only — enforced in `worker/executiveCredentials.js` and
  by a database CHECK constraint:
  `campaign:draft`, `campaign:create`, `story:generate`, `media:generate`,
  `social:draft`, `social:post`, `profile:avatar`, `agent:chat`,
  `agent:executor`.
  **No admin, payout, payment, or financial scope exists.**
- Every use is authorized atomically in
  `ifund_exec_credential_authorize` (hash, expiry, revocation, scope,
  hourly rate limit) and written to `ifund_executive_credential_audit`,
  allowed or denied. Both tables: RLS enabled + forced, no anon or
  authenticated access, service-role only.
- An executive token on any route outside the route→scope map is rejected
  403 before dispatch, so admin/payout/payment/OAuth/account endpoints are
  unreachable with it. Member JWT paths are unchanged.
- Campaign writes are draft-only (no publish transition, no delete, no
  editing a live campaign); ownership is forced to the credential's
  subject account. External social posts stay behind the human-approved
  review queue (`social:draft`); `social:post` covers the on-platform
  community post only.

## Endpoint wiring

| Scope | Endpoint |
|---|---|
| `campaign:create` | `POST /api/campaigns` (draft only) |
| `campaign:draft` | `PATCH /api/campaigns/:id`, `GET /api/campaigns/mine`, `GET /api/campaigns/:id/draft` |
| `story:generate` | `POST /api/agents/story/drafts` (suggestion only, `saved:false`) |
| `media:generate` | `POST /api/ai/images/generate` |
| `social:draft` | `POST /api/publish/drafts` (always queues for review) |
| `social:post` | `POST /api/community/posts` |
| `profile:avatar` | `PUT`/`DELETE /api/profile/avatar` |
| `agent:chat` | `POST /api/agents/team/question` (advisory, no side effects) |
| `agent:executor` | `POST /api/executive-agent/executor` (also needs the action's own scope) |

## Apply order (coordinator)

1. Apply `supabase/migrations/20261215010000_ifund_executive_agent_credentials.sql`
   (additive, idempotent, independent of other pending migrations).
2. Deploy Pages + Workers together (three-target rule). Until the
   migration lands, executive-token requests fail closed with 503; member
   paths are unaffected.
3. Confirm the Pages environment has `SUPABASE_SECRET_KEY` (or
   `SUPABASE_SERVICE_ROLE_KEY`) and `MIGRATION_API_PREVIEW=enabled`;
   story/media additionally need the Workers AI binding reachable from
   Pages (`env.AI`) — unverified at authoring time.

## Issuance step for Mikki (after deploy)

Sign in as super_admin, then issue Hera's credential (token shown once —
save it straight into 1Password / secure entry; never paste it in chat):

```http
POST /api/admin/executive-credentials
Authorization: Bearer <your super_admin session token>
Content-Type: application/json

{
  "agent_handle": "hera",
  "scopes": ["campaign:draft", "campaign:create", "story:generate",
             "media:generate", "social:draft", "social:post",
             "profile:avatar", "agent:chat", "agent:executor"],
  "expires_in_days": 30,
  "rate_limit_per_hour": 120
}
```

The response contains `token` exactly once. List metadata with
`GET /api/admin/executive-credentials`; revoke with
`POST /api/admin/executive-credentials/:id/revoke`; rotate with
`POST /api/admin/executive-credentials/:id/rotate` (new token shown once,
old one revoked, lineage recorded).

## After issuance

With the token in secure storage, the promo TEST exercise can run:
create a TEST campaign draft from the promo pack
(`campaign:create`), generate a story suggestion (`story:generate`) and
an image (`media:generate`), queue a social draft (`social:draft`), and
ask the agent team a question (`agent:chat`). Publishing anything live
still needs Mikki's go-ahead.

## Admin directive update (2026-12-15 20:53 PST)

Owner directive: Hera is super admin for the Executive Agent repo and
admin for IFund; all executive agents get admin access without
expiration. Implemented IFund side in migration
`20261215210000_ifund_executive_agent_admin_no_expiry.sql` + Worker:
credential `role='admin'` (never super_admin), `expires_at` nullable
(issuance omits `expires_in_days` = no expiration), `admin:access`
scope maps `/api/executive/*`. Credential issuance, payout, payment,
OAuth, and account routes remain unreachable with an executive token;
payout execution is not enabled by admin access. Revocation, audit,
and rate limits unchanged.

Issuance for each of the 11 executive agents (Hera + 10 specialists),
once each agent has an IFund profile handle: super_admin POSTs
`/api/admin/executive-credentials` with that `agent_handle`, all ten
scopes, no `expires_in_days`, `rate_limit_per_hour` 120; token shown
once, saved straight to 1Password/secure storage, never chat.

Executive Agent repo (`interplanetarysister/ExecutiveAgent`): no Hera
GitHub identity exists in records or GitHub user search (2026-12-15).
Needed from Mikki: Hera's GitHub username (or the email to invite) so
she can be added as an admin collaborator. Personal repos have no
super_admin tier; admin collaborator is the maximum grantable role.
No account will be invented.

## User-issued agent social-post credentials (2026-12-18)

Owner directive: platform agents (ZENITH + specialists) get social-post
credentials to automated-post on behalf of users who authorized them,
authored as the user.

- Migration `20261218123000_ifund_user_agent_social_credentials.sql` adds
  `credential_kind`: `executive` (above, unchanged) vs `user_agent`
  (self-issued, subject = creator = the user, role `member` never admin,
  mandatory expiry ≤90 days enforced in Worker, scopes restricted by DB
  CHECK to `social:post` / `social:draft` / `agent:executor`).
  `media:generate` is excluded: credential principals bypass member AI
  quota metering.
- Endpoints (signed-in member only; agent tokens rejected):
  `POST/GET /api/agent-credentials`,
  `POST /api/agent-credentials/:id/revoke`. Token shown once, hashed at
  rest, rate limit ≤120/hr, audit via the same authorize RPC.
- Subscriber gate preserved: `social:post` is included only when
  `ifund_resolve_access` reports `auto_post` eligible at issuance; free
  users get draft-only credentials and explicit `social:post` requests
  fail closed 403. External posting remains behind the human-approved
  draft queue; `social:post` is the on-platform IFund feed, authored as
  the issuing user.
- UI: Settings → AI Assistance → "Agent posting" card
  (`AgentSocialCredentials.jsx`): issue (30/90-day expiry), token shown
  once, list, revoke.
- Apply order: migration first, then Pages deploy (Worker ships inside
  Pages Functions). Until the migration lands, issuance fails closed 503;
  executive credentials and member paths are unaffected.
