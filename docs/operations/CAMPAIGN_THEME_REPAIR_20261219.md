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
