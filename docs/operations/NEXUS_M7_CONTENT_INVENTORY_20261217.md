# NEXUS M7 — owner-scoped content inventory continuation (2026-12-17)

Scope: canonical interplanetarysister/InterplanetaryFund, PR #543, base main `2dd6b041d37e4fad7385b97b302ba7abd819369f`. This is a source/test evidence record, not release certification.

## Implemented and reviewed

- `GET /api/agent/content` is a bounded, read-only active-member API. The super-admin Agent Content console tab shows **that account's own** matching items, not other users' content. Unknown, duplicate and invalid filters are rejected; response fields are validated, and responses are not cached.
- The narrow existing RPC derives owner identity from auth.uid(), denies anonymous and inactive sessions even if called directly, and applies status/kind filtering before the limit. There are no new browser table grants or data writes.
- Legacy agent content drafts remain drafts (or genuine failed/cancelled states); the payload's asserted approval, URL, posting date and internal result_id are not independent approval or publication evidence. Unmapped internal applying/applied states are excluded rather than falsely labelled. The agent social-post queue is the existing ifund_editorial_agent_reviews table. Only a same-owner, same-campaign, linked ifund_publish_receipts record with a valid provider post identifier provides posted state and the derived Facebook URL. No verified scheduler or external receipt URL exists in the current publisher, so scheduled and approved filters are retained but empty until authoritative producers exist. Goal-scoped reads omit editorial records without a verified goal-case association.
- The existing protected Admin Console tab checks the expected session owner before and after fetch, aborts obsolete requests, uses new account instances, projects validated links only and shows loading/error/empty/retry states.
- Browser screenshot review exposed a separate route-shell problem: the legacy alias redirect sometimes left the live Outlet in a Framer Motion exit at opacity zero and horizontally translated, even after waiting. Replaced the queued JS exit with the existing bounded 240ms CSS entry settle; its reduced-motion override remains intact. The previous horizontal exit is intentionally removed globally so rapid redirects cannot hide the live route.
- Reviewer 2 independently reviewed the content implementation, visibility repair and local-only fixture and reported no remaining release-blocking source defects.

## Migration history

Production Supabase project: `ssibsfmtodgximseeqsv`. Before this continuation the following two migrations were already applied:

| Supabase history version | Name | Exact stored SQL MD5 |
|---|---|---|
| 20261217110900 | nexus_agent_content_list | 808d3cddabe4cefae06b345c7a026ab4 |
| 20261217110945 | nexus_agent_content_list_status_mapping_fix | 9d741b3acb6a72aa7c8b0d9623403071 |

The earlier branch had overwritten the first migration with the second migration's identical text. Restored the first repository file (`20261217120000_nexus_agent_content_list.sql`) to the exact bytes in the already-applied migration history; the second source file already matched the recorded SQL. Repository filenames are retained. The additive correction `20261217140000_nexus_agent_content_list_receipt_boundary.sql` is **SOURCE ONLY** at this checkpoint, pending release review. No live records, provider permissions, messages, posts, financial state or deployment settings were modified in this continuation. Deploy order: reconcile and apply the reviewed corrective RPC before publishing a UI/API artifact dependent on it.

## Executed evidence

- Node 24, full canonical Git checkout, pinned dependency installs: pass.
- `npm test` (root): **1839/1839 passed**, exit 0, including private data and financial boundary regressions and real PostgreSQL fixture tests, on the initial corrected tree. The full root rerun after the frontend-only layout fix was started; targeted Worker/database tests were rerun and passed.
- `node --test worker/agents/contentList.test.mjs tests/nexus-content-list.test.mjs tests/nexus-content-list-db.test.mjs`: **15/15 passed**, exit 0. Includes same-owner two-account synthetic PostgreSQL isolation, original and corrective SQL applied in order, absent/inactive/anonymous session rejection, fake metadata and cross-owner/campaign receipt denial, invalid filtering, and actual Pages-to-Worker dispatch with a mocked Supabase boundary.
- `npm --prefix apps/web test`: **2102/2102 passed**, exit 0. Initial run found a stale title-map entry; removed the stale alias title and registered the actual Admin Console tab title. Focused admin/navigation checks passed; full rerun after the route-shell fix passed again.
- `npm --prefix apps/web run build`: pass with local synthetic publishable fixture configuration, **not a deployable production artifact**. Existing CSS minification and chunk-size warnings remain; no release publication.
- Chromium local browser fixture: **9/9 scenarios passed** (320, 390, 768 and 1440 CSS px in light and dark, plus reduced motion). Reproducible standalone fixture: `node tests/browser/nexus-content-inventory-fixture.mjs` against local fixture Vite preview. Verified full ancestor opacity/visibility after a protected deep-link redirect, bearer transmission, filters, refresh, error/retry and empty states, non-super-admin denial without an inventory request, touch targets, unobscured link after scrolling and absence of horizontal overflow. Visually checked screenshots; fixed global mobile controls still occupy part of the viewport but controls can be scrolled into view. Auth and API boundaries were synthetic; this is not deployed preview or live account evidence.
- Read-only live apex GET /api/agent/content returned HTTP 404 JSON "Not found." (no authenticated data requested). No claim of live UI/API operation.

## Release gate — blocked, not complete

`node apps/web/ci/verify-route-readiness.mjs` exits 1 with **168 missing acceptance-evidence entries** (119 source/behavior + 49 backend authorization). The development-only manifest check passed with 129 tracked routes and 21 source_ready; it is not a release gate pass. The output for unmodified main 2dd6b041 and the M7 worktree was byte-identical (SHA-256 `86435ae22d9236128a32586e229fca148d5526125c23a47762338c82a60e302b`). This is a platform release blocker, not a test failure introduced by M7. The low-risk scoped release route is inapplicable to Worker, auth/owner privacy, and SQL changes. Preserve the manual main-only Pages preview workflow; do not toggle triggers, bypass the gate, or manufacture route evidence.

Remaining: review and merge normal protected path; reconcile/apply additive RPC after release approval; close the full-site acceptance gate with real role/operation evidence; owner-trigger the immutable preview release; verify real super-admin and non-super-admin access, two legitimate account identities and mobile/desktop/browser behavior; separately authorize promotion of that tested artifact; confirm live deployment and endpoint/role behavior. M7 remains incomplete until then.
