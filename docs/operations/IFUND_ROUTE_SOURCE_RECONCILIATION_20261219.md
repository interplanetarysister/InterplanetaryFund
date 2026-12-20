# IFund route source reconciliation — 2026-12-19

## Scope and evidence

Canonical repository: `interplanetarysister/InterplanetaryFund`. Initial inspected main: `1c4d18961bcdb56dca96f571ba43fafbd5a453c6`. Reconciled base: `bddf559632257c7f3913bf63b788588d8465781e` (campaign theme repair, PR #589). The complete web suite on the latter base plus this change passed **2,426/2,426 tests (460 files)**. The original base plus this change passed 2,420/2,420. The final local Chromium sweep on the reconciled base passed **45/45 scenarios** (360 viewport/theme combinations), with no page errors. The checked scenarios and exact paths are below.

- The actual router wraps `/create` and `/what-if` in `MemberAccess`; the previous manifest incorrectly labeled both public. Correct their role and the campaign-creation target-page role. The preflight now cross-checks explicit member/admin/super-admin wrappers against the declared role; three isolated negative tests reject weaker public labels. This is not a general JSX parser or a promise of server authorization.
- Update 40 guest route source records based on named local source tests and reproducible local Chromium behavior. For redirects, verify the destination pathname/query, destination heading, and selected tab where specified; source acceptance of the alias does not certify the destination's backend workflows. Keep all other source statuses and backend evidence unchanged.
- Tests use local Vite, no live credentials, no payment/account/provider activity, no network requests outside loopback, and local API requests are blocked. The canonical Supabase URL is a public identity-boundary configuration; the key is an inert fixture. An initial QA run with a noncanonical fixture URL failed the expected auth configuration guard; rerun with the canonical origin, not a live credential. Reset-password canonicalizes the missing return URL; its invalid-recovery form stays disabled.
- Guest negative cases for the two account guards and unknown admin path are recorded, not a basis for certifying privileged success. No signed-in, cross-owner, admin, provider, or deployed acceptance was attempted or claimed.

## Reproduce (source only)

Start a local Vite server using the repo's canonical Supabase URL and an inert fixture key; do not use any real key. Then run from the repo root:

```sh
IFUND_QA_ORIGIN=http://127.0.0.1:5191 node apps/web/ci/verify-guest-route-browser.mjs
cd apps/web && npm test
```

Use an installed Playwright Chromium or set `IFUND_CHROMIUM_EXECUTABLE` to a local executable. The probe requests each page and checks its route-specific visible heading, exact URL, actual light/dark class, and lack of document/body horizontal overflow at 320, 390, 768, and 1440 CSS pixels. It checks selected tabs, registration consent and recovery/guard negatives where applicable; it does not inspect every control or every visual contrast pair.

## Local browser receipts (reconciled base, offline)

| Probe | Resolved pathname and query | Result |
| --- | --- | --- |
| `*` | `/qa-missing-route` | PASS |
| `/` | `/` | PASS |
| `/our-story` | `/our-story` | PASS |
| `/about` | `/about` | PASS |
| `/contact` | `/contact` | PASS |
| `/terms` | `/terms` | PASS |
| `/privacy` | `/privacy` | PASS |
| `/health-privacy` | `/health-privacy` | PASS |
| `/login` | `/login` | PASS |
| `/register` | `/register` | PASS |
| `/forgot-password` | `/forgot-password` | PASS |
| `/reset-password` | `/reset-password?returnTo=%2Fdashboard` | PASS |
| `/download` | `/download` | PASS |
| `/walkthrough` | `/walkthrough` | PASS |
| `/media-kit` | `/media-kit` | PASS |
| `/fundraising-partners` | `/fundraising-partners` | PASS |
| `/help` | `/help` | PASS |
| `/help/:slug` | `/help/find-your-way-around-ifund` | PASS |
| `/templates` | `/templates` | PASS |
| `/activate` | `/login` | PASS |
| `/signup` | `/register?returnTo=%2Fdiscover` | PASS |
| `/founding-members` | `/register` | PASS |
| `/guide` | `/walkthrough` | PASS |
| `/press` | `/media-kit` | PASS |
| `/partners` | `/fundraising-partners` | PASS |
| `/help-and-legal` | `/help` | PASS |
| `/help/legal` | `/legal` | PASS |
| `/explore` | `/discover` | PASS |
| `/atlas` | `/discover?tab=globe` | PASS |
| `/globe` | `/discover?tab=globe` | PASS |
| `/opportunities` | `/institutions?tab=opportunities` | PASS |
| `/directory` | `/institutions` | PASS |
| `/blog` | `/social` | PASS |
| `/blogs` | `/social?tab=stories` | PASS |
| `/stories` | `/social?tab=stories` | PASS |
| `/news` | `/social?tab=news` | PASS |
| `/newscaster` | `/social?tab=news` | PASS |
| `/shorts` | `/social?tab=shorts` | PASS |
| `/pricing` | `/plans` | PASS |
| `/mission` | `/agents` | PASS |
| `/impact` | `/planetary-impact` | PASS |
| `/admin/* unknown case` | `/admin/qa-missing-admin-tab` | PASS |
| `/create guest denial` | `/login?returnTo=%2Fcreate%3Fmanual%3D1` | PASS |
| `/what-if guest denial` | `/login?returnTo=%2Fwhat-if` | PASS |
| `/help/:slug missing case` | `/help/qa-missing-article` | PASS |

## Release blocker after reconciliation

The gate reported 172 findings on unchanged baseline; role correction exposes two additional required backend evidence entries. Forty source findings are resolved, leaving **134**: **83** source/test findings (72 route rows and 11 target tabs), **51** backend authorization findings. The 133 route inventory rows contain 61 source-ready and 72 unverified rows, including 30 public, 31 member, 4 admin and 7 super-admin unverified routes. Evidence is granular; do not infer live readiness from these counts.

Next: finish source behavior for remaining public/data-dependent routes, protected routes and tabs. Verify real same-owner success and other-owner rejection, role-appropriate admin actions, connected provider and payment sandbox outcomes. Run the gate again; only after its success prepare the authorized consolidated Cloudflare preview, validate immutable artifact at intended roles and promote to production. No preview or production build, Cloudflare config mutation, or Supabase mutation was performed in this package.
