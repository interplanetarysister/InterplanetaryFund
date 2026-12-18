# Private Nexus campaign actions — controlled release checkpoint

December 18, 2026 Pacific. Source implementation, not runtime activation.

## Fixed execution routes

NEXUS is the member's sole chat identity. The host, not the member or a model, selects the following existing service-role adapters:

| Action | Registered service role | Effect |
| --- | --- | --- |
| Create campaign draft | chief_of_staff | Private write |
| Add tracked grant | strategy_agent | Private write |
| Update tracked grant | strategy_agent | Private write |
| Read tracked grants | connection_discovery_agent | Private read |
| Record owner-reported funding | finance_agent | Private write (not payment) |

All five rows were found in the production Supabase `ifund_ops.agent_capability_catalog` and dedicated D1 `agent_capability_catalog` on December 18. These declarations are prerequisites, not permission or delivery evidence. The runtime role is bound by trusted code, fresh owner identity, active account, consent, eligible plan and registry policy. The native owner RPC returns a matching receipt; D1 stores only non-identifying role/tool metadata with a bounded audit budget. If its start cannot be written, the private call cannot run. If the finish fails after a native write, a native receipt can still prove the record was saved; the D1 start stays unresolved and must not cause a replay. The immediate receipt identifies the verifying specialist, not necessarily the original writer (idempotent replay may return an existing result). Prior saved receipts do not prove specialist attribution.

## Release prerequisites

Do not set these settings merely because source tests pass:

- `IFUND_NEXUS_MCP_ENABLED=enabled`
- `IFUND_NEXUS_MCP_EVIDENCE` entry `campaign_private` requires available=true, both tested_revision and implementation_revision equal `nexus-campaign-private-v2`, cost_status=verified_free, and an actual future valid_until no more than seven days away. Prior v1 proof is inadmissible for this change.
- `IFUND_AGENT_OPERATIONS_D1_ENABLED=enabled`, `IFUND_AGENT_OPERATIONS_D1_COST_STATUS=verified_free`, and the verified dedicated `IFUND_AGENT_OPERATIONS_DB` binding. Never use training or OAuth D1.
- Confirm the actual account subscription and quota budget before setting verified_free. Live read on December 18: account subscriptions endpoint denied Billing Read (403); both ifund-agent-question and interplanetary-fund-api-migration lack the D1 binding; both report 1% log sampling. Dedicated D1 contained zero call receipts. No settings were changed.
- Reconcile main and route evidence; preserve the existing manual Pages release gate, disabled automatic deployments and current rollback. The /agents and /messaging source readiness checks are only local fixture/negative-case prerequisites, not signed-in browser acceptance.
- Verify with authorized test identities on mobile and desktop: exact owner grant add/update/list, draft, reported funding, account-switch and revocation, stale revision, lost response and receipt recovery; verify native and D1 receipts separately. No real money, external publishing, user impersonation or fabricated evidence.
- Outreach preference still requires exact owner approval; external provider actions remain request-only. No general member code execution.

All remaining catalog declarations require adapter-specific authorization and actual execution evidence. Do not make a source-only check equivalent to a live release.
