# IFund agent operations database

2026-12-18 Pacific. Supabase remains the authority for identity, consent, owner-scoped campaign information and private action receipts. Cloudflare D1 records only operational capability identifiers and opaque execution IDs. Neither catalog is an authorization grant.

## Live database evidence

- Supabase project `ssibsfmtodgximseeqsv`: applied `20261218093513_ifund_campaign_manager_actions.sql` through Supabase migration API. Five owner-scoped RLS tables, two bounded authenticated write RPCs and 110 role-capability rows verified. No payment ledger mutation. The applied migration version 20261218093513 was confirmed in the production migration ledger; the repository filename matches that version.
- Cloudflare account Interplanetary Fund: dedicated D1 `ifund-agent-operations`, ID `ff610eeb-e18f-477a-b7f1-99896f31a24e`. SQL 0001 and 0002 applied, catalog read back at 110 rows (38 read, 41 write, 31 protected). No real tool-call receipts at initialization. Existing training and OAuth DBs untouched. Account had four DBs and under 2 MB aggregate storage before creation; five DBs remain within both plans' included database count. Billing Read is still denied. No plan change or paid subscription; keep runtime flag disabled until verified free usage evidence. Live isolated agent Worker log sampling corrected from 100% to 1% (verified via Cloudflare settings; all previous bindings preserved). D1 binding is not yet installed on that live Worker.
- D1 writes only on authorized actual calls: a pre-call start and a verified read/write or unconfirmed result. No input, prompt, owner ID, credential, campaign data or payment details. A missing completion remains unresolved; never retry a mutation based on D1 alone. 5,000 starts/day hard cap, bounded 30-day cleanup on first call each UTC day. Supabase private receipts unaffected.
- Source binding `IFUND_AGENT_OPERATIONS_DB` in both the root Worker and isolated `ifund-agent-question` config is inert until `IFUND_AGENT_OPERATIONS_D1_ENABLED=enabled` and `IFUND_AGENT_OPERATIONS_D1_COST_STATUS=verified_free` supplied in verified environment. Do not set these without billing evidence, production Worker binding, tested preview and approved release. Preview must not write to the production D1; leave the audit flag disabled for shared-database previews, verify using a local test DB.

## Member tool host

Private tool bindings for campaign creation, grant add/update/list, reported funding and outreach preference are implemented. Nexus chat supports explicit `list my grants` and the bounded interim `campaign manager campaign_add_grant {"name":"Grant","funder":"Foundation"}` format; equivalent explicit commands for create, update and bookkeeping are supported. Campaign ID and request ID selected by authenticated host, not user JSON. Owner scope rechecked, current feature evidence required. Outreach preference remains behind separate exact approval; do not enable external sending. A mobile structured command composer and ordinary natural language intent adapter are still needed. No arbitrary command execution by members.

## Release gates

Verify actual current Worker/Pages release source, migration history, billing/usage, authenticated preview across account isolation and revocation, mobile command UX, and provider receipts when expressly requested. Do not enable feature flags or promote until passing those checks. Apply the existing ten-commit audit/release counter; no Base44 changes.
