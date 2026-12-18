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
- Owner confirmation, December 18: Cloudflare is Free only; billing-plan verification is not required. Preserve zero-cost operation, per-account and shared user limits, and the D1 daily audit budget. Confirm remaining capacity and adapter acceptance before setting verified_free. Cloudflare's [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) documents hard Free-plan read/write/storage limits; reaching them blocks operations rather than creating overage charges. Do not upgrade or create paid resources.
- Production binding-only release, December 18: both Workers now use the existing dedicated D1 database `ff610eeb-e18f-477a-b7f1-99896f31a24e`. The settings API inherited all prior bindings from the verified active/latest version and appended only the new D1 binding. Readback confirms all original binding names/types and 1% log sampling; activation flags remain absent. No code artifact, external action or member mutation was deployed. Rollback versions: agent-question `51581474-041e-40ef-92e7-30bc09ad8631` (new `7bdc32a8-baf7-45c9-b755-9bb65e99cc70`, deployment `a3f52f1c-779d-469c-a41e-35b41277c186`); API migration `1f6cb0b6-bf11-440e-9931-a665f13bc5ad` (new `4eb332c5-b470-4917-afdc-e79c087aa383`, deployment `8b261741-fa42-447a-abd3-117d761e44e0`).
- Complete network-isolated root suite against the verified `ee5ba31` tree: 1,892/1,892 passed (zero skipped/failed). Existing full web suite 2,188/2,188. Full branch gate remains 117 route and 48 backend authorization evidence gaps. The configuration rollout is not member-facing acceptance.
- Reconcile main and route evidence; preserve the existing manual Pages release gate, disabled automatic deployments and current rollback. The /agents and /messaging source readiness checks are only local fixture/negative-case prerequisites, not signed-in browser acceptance.
- Verify with authorized test identities on mobile and desktop: exact owner grant add/update/list, draft, reported funding, account-switch and revocation, stale revision, lost response and receipt recovery; verify native and D1 receipts separately. No real money, external publishing, user impersonation or fabricated evidence.
- Outreach preference still requires exact owner approval; external provider actions remain request-only. No general member code execution.

All remaining catalog declarations require adapter-specific authorization and actual execution evidence. Do not make a source-only check equivalent to a live release.

## Request recovery and quota checkpoint (December 18 continuation)

- Pending private writes now retain only the owner-scoped per-tab reference, tool, campaign reference and SHA-256 fingerprint in sessionStorage. No raw campaign prompt, credentials, or synthetic receipt is stored. Storage failure/corruption fails closed before mutation; a different payload cannot reuse an unresolved reference. The exact matched saved receipt is pinned independently of the recent-ten list. A denied retry does not clear a previously ambiguous reference; read-only grant listing remains available.
- Deterministic private MCP calls with no verified result release their exact existing question reservation, without charging inference or writing a terminal reply event. Replaying unchanged input uses the same native idempotency reference. Existing completed quota rows and permanently stale requests may still require owner-reviewed recovery; cross-tab/device recovery is not guaranteed. No general external tool or quota policy was weakened.
- Independent review found the reservation-completion deadlock, ambiguous-denial clearing and recent-list receipt gap; all three were repaired. 71 focused regression tests and 2,191/2,191 complete web tests passed. Vite transformed the real action panel and local browser fixture. The 320/390/768/1280px scripted browser acceptance was prepared but could not run: the installed Chromium launcher points to a missing executable. No live test identity or member mutation was used.
- Account analytics snapshot, December 18 UTC: all three connected Cloudflare accounts checked. The production account has five D1 databases totaling 1,888,256 bytes; account-wide D1 analytics report 726 rows read and 232 written on December 18 (65/55 on December 17). The other two connected accounts report zero D1 databases and no D1 analytics rows. The free limits remain 5 million reads/day, 100,000 writes/day, 5 GB total and 10 databases per account; observe shared user limits as directed. These are sampled, point-in-time telemetry, not a guarantee of capacity at activation. Existing audit cap, free-plan hard limits and expiration requirements remain in force.
- Full route gate remains 117 source/test and 48 backend authorization gaps. Binding-only production deployment from the prior checkpoint remains live; this code is not activated or deployed. Fresh authorized mobile/browser acceptance, durable specialist attribution, exact artifact and release gate remain required.

- Full network-isolated root rerun against recovery commit 545c388: 1,893/1,893 passed, zero failed, cancelled or skipped. No production runtime activation or member acceptance is implied.
