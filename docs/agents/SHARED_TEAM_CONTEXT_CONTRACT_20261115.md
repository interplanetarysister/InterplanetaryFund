> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Shared team context — canonical iFund behavior contract (2026-11-15)

**Owner directive:** If a user interacts with any iFund user-facing agent, the resulting relevant conversation and campaign information is available across the **entire agent team for that user**. This is the standing account-level agreement, not a repeated per-handoff consent. Agents should understand earlier relevant conversations without requiring users to restate them.

## Data model and authority
- The canonical team context belongs to `owner_id = auth.uid()` as established on the server; account/session changes invalidate access and cached context immediately. Never derive owner from a request body, username, e-mail, URL parameter or client-held copy.
- Record each authorized agent interaction as an immutable, owner-scoped context event: `event_id`, `owner_id`, `campaign_id` if verified, `source_agent`, `message_role`, `event_time`, `content`, `source_type` (user statement, verified provider record, agent hypothesis), `verification_state`, `correction_of` or deletion tombstone, plus required retention metadata. Preserve specialist origin.
- All nine roles have authorized relevance-based *read* access to the same owner's conversations via a single server-verified context retrieval surface; agent-specific skills do not define separate memory silos.
- Conversation sharing does not grant write access to financial ledgers, permission to contact supporters, external OAuth scopes, campaign publication, payout execution, or access to other users. The target agent still needs its own server-authorized execution path for consequential actions.
- Keep authentication secrets, full bank/card data, provider tokens, private third-party identifiers and other credentials out of team-language-model context. Apply minimization on retrieval; preserve private material only where its specialized safeguarded system requires it.
- The user can inspect and correct relevant stored facts and request deletion using supported ownership and retention controls; corrections supersede stale statements, and deletion prevents later retrieval (subject to applicable required record retention). Do not treat inferred psychological traits as verified attributes.
- Internal use of existing team context needs no fresh approval; sending that content outside the user's team still follows separately granted permissions.

## Runtime requirements before stating this works
1. Reconcile existing canonical Supabase agent conversation and activity records; no new parallel app database. Add source-only migrations where necessary with fail-closed owner RLS, browser grants and storage deletion plan.
2. Server writes each eligible exchange under the verified owner. Do not ingest unrelated public or private third-party messages without authority. Make event ingestion idempotent.
3. Provide owner-scoped paginated retrieval for each authenticated team agent and context excerpts limited to relevant campaign/task. Include source and timestamps; never leak between tenants.
4. Confirm replay/account-switch and other-owner access denial; corrections/deletions become effective; no privileged or external action is created merely by importing context.
5. Verify service integration, multi-agent read-after-write and browser experiences on preview before production claims. A UI statement, policy file, or unit test alone is not runtime acceptance.

## Examples are not special cases
STORY may consult ORBIT on finances; PULSE may consult LINK on platform authorization; FORGE may request source quality from DISCOVER; ECHO may reuse STORY tone preferences; NEXUS may coordinate any combination. Regardless of which agent the user opened, *every* authorized team agent can retrieve relevant prior interactions of that same user. Recommendations or suggestions are distinct from actual routed execution.

**Current state:** policy and frontend guidance committed to existing source branch. The current code does not yet establish that complete cross-agent conversation ingestion or live retrieval is deployed. Do not claim operational team-wide shared memory until independently verified.

## Source implementation checkpoint — 2026-11-15

- New **source-only** additive migration: `supabase/migrations/20261115094500_ifund_shared_agent_team_events.sql`. The `ifund_agent_team_events` table has no direct browser grants. Only a trusted Worker acting with server-derived verified member `auth.uid()` may record a `user_statement`, fetch owned recent events, correct their own statements or erase a conversation entry. Existing trusted Worker executor key is additionally required to attest an `agent_response`. Other-owner campaign IDs are denied. No historical data is backfilled or copied from external messages. Names and aliases are not owner credentials.
- `worker/agents/teamContext.js` provides the shared authenticated service adapter. The existing Story Worker records the owner's user brief before inference, reuses a small recent owner-scoped context selection, and records a complete bounded structured response on successful draft completion; a deterministic replay key prevents duplicate receipts. `IFUND_TEAM_CONTEXT_ENABLED` defaults **off**; activating without the migration and trusted executor credential fails closed.
- `apps/web/src/api/teamContext.js` and `TeamConversationHistory.jsx` support a private history page, per-entry erasure and owner-statement corrections. Historical member-facing records are not presumed to exist until accepted deployment. Corrections tombstone the old content before returning new entries.
- Tests added: `tests/team-context-worker.test.js` (Worker contract), `tests/team-context-db.test.js` (PGlite owner/anon isolation and trusted-agent write rejection). Twelve isolated source-level Worker assertions were executed using the repository code, with twelve passing after correcting a real credential-redaction regex defect. The full Node test runner, isolated PGlite SQL execution, UI browser acceptance, live Supabase grant/RLS verification and real two-user handoffs **have not run**. No preview build or release was triggered.
- Remaining scope: wire other genuinely operating agent endpoints into the same owner-scoped ingest/lookup service; reconcile existing legacy conversation records only after verified ownership and permission migration; complete removal/audit observability and retention requirements; independent QA and explicit database/preview release authorization. Do not claim all agents are capturing conversations yet.

### Follow-up review repairs
- Repaired malformed dollar quotes in the proposed owner-correction SQL function after source inspection. Dollar-delimiter pairs now balance (5/5); this does **not** substitute for PostgreSQL execution.
- Denied direct table reads to browser roles; owner context is exposed only through verified-member RPCs.
- Both sides of an agent conversation now require existing trusted Worker executor proof. Even a verified browser cannot claim a conversation occurred with a given agent by calling the RPC directly.
- A bounded, cursor-paginated history and owner correction/erasure UI are staged. The source model retains full bounded agent responses but includes only brief relevant excerpts in Story prompts.
- Worker credential redaction was fixed after failing isolated source assertions; rerun confirms 12/12 isolated adapter checks, not full Node or RLS suite.
