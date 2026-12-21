# IFund current state — December 17, 2026

Snapshot verified against `main` at `7fed589` (PR #545) on Dec 17, 2026. Dated handoffs are snapshots; reconcile with newer evidence before acting.

> **Agent rename (Dec 20, 2026, after this snapshot):** display names are now ZENITH (nexus), BEACON (reach), SAGA (story), MERIDIAN (polaris), PERIGEE (orbit), RESONANCE (echo), AURORA (pulse), CRUCIBLE (forge), TETHER (link), ASTROLABE (discover). Internal ids/routes/keys unchanged; names below are as written on Dec 17. See AGENTS.md.

## Entity

- Woman-owned, woman-developed AI-powered fundraising platform; founder/super_admin Michelle Rogers (Mikki), Everett, Washington.
- Washington sole proprietorship (verified Dec 2, 2026); no S-corp paperwork found — do not answer S-corp on applications.
- Live with real campaigns since November 2026. Revenue $0 as of Dec 3, 2026.

## Live product

- No 40-page cap (removed Dec 12, PR #469); standalone routes incl. `/legal`, `/faq`, `/volunteer`, `/support/new`.
- Glassy collapsible cards/sidebar, minimal wording, folding text-heavy surfaces (UX Slices 1–4 live Dec 15–16).
- ZENITH single-agent front door (Phase 1, PR #519): specialists behind ZENITH; one permission = all IFund agents; money/publish checkpoints unchanged; 2-paragraph answer cap (story exempt).
- Tiers live Dec 15 (PR #509/#510): Free $0 (7%, 15 AI/7 days), Premium $4.99/mo · $49.99/yr · $4.99 once (3%, 50 AI/mo, 14-day trial, +$1 email add-on), Unlimited $9.99/mo · $99.99/yr (1%, unlimited AI 200/day fair-use, inbox included). Legacy tiers retired. PayPal plans ACTIVE; `/plans` verified live Dec 16.
- Planets $1, lifetime points/status only, never cash. Donor fee cover 2.89% + $0.29, optional/pre-selected/reducible. Donations $1–$1,000,000, $10 withdrawal minimum, optional 10% platform support unchecked.
- Inbox + scheduled-post queue/dispatch merged Dec 17 (PR #544); chat/training/mobile PR #545. Terms `2026-12-17-v6` current — merged Dec 17 (PR #546, legal disclosures) and live.
- Executive credentials: all executive agents admin, no expiration (PR #511); issuance by super_admin still owed for 11 agents. Seven specialist keys verified, not yet vaulted.
- Monitoring: free Cloudflare Workers Logs/Traces/Issues + email alerts, 30-min health monitor (Dec 17).

## Connections / secrets state

- Pages production secret values were clobbered Dec 16 (names intact, values empty). Never PATCH `secret_text` entries back.
- Restored/verified Dec 16–17: fresh OAuth encryption key (forces Slack/Eventbrite/YouTube reconnect), LinkedIn/Eventbrite/GitHub secrets with OAuth starts reaching authorize pages.
- Still open: Discord secret (password reset needed), Google (waits on 2-Step Verification re-enable), Slack (app 404), CONCIERGE_PICKUP_SECRET.
- Executive Agent worker `GITHUB_TOKEN` set Dec 17 on both Executive workers + Pages projects; health `github_token: true`, token verified against GitHub. Actions secret `EXECUTIVE_GITHUB_TOKEN` present in both repos (GitHub forbids `GITHUB_`-prefixed Actions secret names).

## Hard boundaries

- **Never flip `IFUND_PAYOUT_EXECUTION_ENABLED`** (absent in production). No live/simulated payments beyond approved tests.
- No DNS/hosting changes or Git deployment-trigger toggles without explicit owner direction.
- Free-tier/already-paid only; confirm costs first. Builds limited — repair before building.
- Human authorization before external campaign publishing (disaster owner-yes, self-directed funding agent, disclosed Hera are the evidenced exceptions).
- Crypto is processor-only (licensed processor converts/settles USD; IFund never holds keys; 3% fee shown pre-confirm; no rails live yet).

## Funding submitted (Dec 17, 2026)

Skip $10,000 · IFundWomen $5,000 fee-waived · Technovation TA27-0167 · VivaTech Female Founder Prize 2027 · Greatness $1,000 (video by Jan 7) · Honeycomb Celebration $5,000 fee-waived Dec 16 · Coach K Legacy $2,500 Dec 17 (winner Dec 23, 8pm ET). Amber Grant hardship waiver requested Dec 17 (Dec 31 round). Galaxy $3,500 outcome unknown — do not resubmit until checked. Nothing paid.
