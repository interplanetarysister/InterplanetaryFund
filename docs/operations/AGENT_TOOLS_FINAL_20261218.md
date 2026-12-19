# Shared member agent tools — final v3 contract

Canonical worker: ifund-agent-question, through /api/agents/team/question.
Runtime source: campaignTodo.mjs, campaignCoverTool.mjs, groundedAnalysisTool.mjs.
The Supabase static capability upsert is in agent-tool-registry-20261218.sql.
Cloudflare D1 agent_capability_catalog mirrors the same three static records
(the SQL table name in D1 is unqualified). Neither catalog grants permission.

## Campaign creation
All capable member specialists route a create-campaign request through the
same checklist. Prepare five titles, two descriptions, a 1,000+ character story,
category and supplied goal; verify member agreement and private draft. An
explicitly requested campaign may include artwork, but a member opt-out wins.
After draft persistence, generate symbolic category-specific cover artwork
through the existing image endpoint and its consent and quota limits. No
private beneficiary details enter the public cover illustration. Verify image
lettering result, file format and upload SHA-256; attach only to an owner-owned
empty draft, never replace a selected cover or edit a published record. If the
image or attachment fails, retain the verified draft and report the blocker.
The canonical AI artwork URL fragment preserves image provenance. Existing
private team history stores the choices and checklist; no external publishing.

## Grounded analysis
Analyze mode is read-only even if its input contains a create/publish command.
Read owner-filtered campaign data (selected ID checked exactly) with at most ten
recent campaigns and an explicit sample/truncation flag. For active campaigns
only, query the existing verified gift aggregate RPC; missing totals are
unknown, not zero. Compute readiness gaps and progress from known fields.
Two bounded Candid research sources are selected by topic: case for support,
planning or individual giving. No member text is transmitted to research
sources; nonprofit guidance is not individual eligibility. Report unavailable
records/research; reject unreturned URL or numbered citations. Persist an
owner-scoped receipt using existing private team context when enabled.
No new paid services, storage duplication, database permissions or financial
mutations. Authenticated live acceptance must use a legitimately authorized
member identity; source tests and public status are not such acceptance.

## v3 additions (2026-12-18 late, owner assignment 20:45 PT)
Shared checklist execution engine (`worker/agents/checklistExecution.mjs`):
states pending/ready/running/completed/blocked/awaiting_user_information/
awaiting_authorization/failed/retrying/verification_required, dependencies,
attempts (bounded), evidence-required completion, stable idempotency keys,
serialize/resume (interrupted running resumes as retrying, never completed).
Campaign todo v3 adds duplicate-draft guard (existing owner draft reused,
never silently duplicated), field regeneration preserving accepted content,
checkpoint persistence via `ifund_save_checklist_workflow` RPC
(migration 20261218210000, RLS, owner-scoped), and checklist + title/summary
options rendered in the chat receipt card (client validator no longer strips
the checklist). Grounded analysis v3 adds deterministic quality scores,
prioritized field-linked recommendations with verified evidence,
funding-opportunity entries labeled eligibility-unverified with retrieval
date, authorized apply-recommendation (owner draft compare-and-set, verified)
+ before/after comparison, and private report persistence via
`ifund_save_analysis_report`. OAuthCallback allowlist now includes
notion/todoist (was broken by drift). Still owed: authenticated acceptance
with Hera/test account, Notion/Todoist/Discord credential binding by Mikki,
Instagram/LinkedIn/YouTube publish adapters, MCP write execution after exact
approval, live activity stream UI.
