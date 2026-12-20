# Campaign visual repair — 2026-12-19

## Scope and decisions
- Existing IFund web application only; no campaign records, payments, authentication, infrastructure configuration, or external sync changed.
- The owner’s selected campaign template and category now coordinate the title artwork, geometry, sidebar, navigation, tabs, funding/story cards, and campaign grid cards. Assets are not repeated as surface backgrounds.
- Campaign media has its own unobstructed, uncropped frame; text is separate. A missing/broken cover uses explicitly labelled thematic scenery, not the generic IFund logo. Video controls and reduced-motion behavior are preserved.
- The eclipse is anchored away from the upper-right geometric pattern. Mobile/tablet donation CTA is in-flow, and the tablet command bar wraps without clipping.

## Evidence
- Public Hera campaign ID `14c7bb12-a69e-4df6-99db-76d6d96be917` has no published cover URL; it is not appropriate to invent or mutate one.
- Local Playwright visual checks of real React/CSS with a captured public campaign fixture: 320, 390, 768, 980 and 1440 CSS px, each in light and dark modes; loaded scenery, geometric layer, themed sidebar, and no horizontal layout overflow at all ten combinations. Funding/health responses were fixtures for rendering, not proof of live checkout.
- Regression suites cover actual uploaded images, missing covers, videos, theme selection, reduced motion, and CSS/accessibility contracts.
- The full-site route readiness gate remains blocked by pre-existing unverified acceptance records, including unrelated protected routes. No acceptance status has been invented or upgraded. No payment/privileged actions were attempted. Actual deployed preview and production acceptance remain outstanding.
- Preserve current production Pages deployment `f9b94528-ba92-43ba-8de1-44ea3ac0daae`; automatic Git deployments remain disabled. The requested visual release needs a successful applicable gate or explicit owner-approved scoped exception and actual deployed preview checks before promotion.

## Production release receipt — 2026-12-19
- Owner expressly authorized the scoped campaign release after being told about the full-site readiness gate. This scope does not mark unrelated or privileged routes as accepted.
- Reviewed source: `bddf559632257c7f3913bf63b788588d8465781e`, PR #589; the worktree matched the exact commit. Later source-only changes were not included.
- 2,423/2,423 web tests and 208/208 additional private-data, payment-boundary, connections, OAuth and agent-contract tests passed before final artifact compilation. Build completed successfully; Pages Functions were bundled to retain API routes.
- SHA-256 of sealed frontend file-hash list: `fd5ae5758144a4cf48cc6925de8a56b6c9dab1c30696377c7a4496857ab6f668`. Asset manifest: `57859ffba0d091a20bbdd82107b155d1996e85634a8a631770a26936ff18128b`. Pages Functions bundle: `7aa744409e6c76949585938393d9f2099b7c3a9bc0c64f0069e3c9fe2d6d1268`. Exactly the same asset manifest and Functions bundle went to both deployments.
- Preview: `ece01b85-df87-4c53-9416-efaf4b63b58c` (success), https://ece01b85.interplanetaryfund-migration.pages.dev. Real anonymous campaign data, image load, non-overlapping header/media, theme, no horizontal overflow, and section navigation passed at 390, 980, and 1440px in light/dark modes.
- Production: `3f8088f2-0f79-4133-8caa-9a65bd59529c` (success), canonical at https://interplanetaryfund.com. The same six real guest viewport/theme checks and section navigation passed. Two additional published campaigns (creative/editorial and animals/warm) loaded actual published covers, showed distinct theme treatments, had the title/media separated and used object-fit: contain.
- Read-only production `/health` reports OK and production true; `/api/payments/health` reports enabled, live, verified-ledger-v1. Preview payment execution stays unavailable because the live payment Worker is scoped to the production custom domains. No financial operation, account action, or campaign-record write was performed.
- Previous rollback reference retained: `f9b94528-ba92-43ba-8de1-44ea3ac0daae`. Automatic deployments remain disabled. No GitHub Actions minutes or extra paid services used. Full-site authenticated/privileged acceptance remains separate and unverified.
