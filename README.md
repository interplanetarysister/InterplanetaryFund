# Interplanetary Fund

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

**Open-source license: [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).** Copyright retained by the respective copyright holders. See [COPYRIGHT.md](COPYRIGHT.md) for ownership, brand/trademark and third-party licensing details. AGPLv3 permits compliant reuse and forks; it does not transfer copyright or grant trademark rights.

**Official website:** [https://interplanetaryfund.com](https://interplanetaryfund.com)
**Canonical application source:** [https://github.com/interplanetarysister/InterplanetaryFund](https://github.com/interplanetarysister/InterplanetaryFund)

Interplanetary Fund (IFund) is a woman-owned, woman-developed, AI-powered fundraising and crowdfunding platform, live with real campaigns since November 2026. Founded by Michelle Rogers (Mikki), Everett, Washington; operating as a sole proprietorship. React/Vite frontend (`apps/web`), Supabase backend (canonical project `ssibsfmtodgximseeqsv`), Cloudflare Pages + Workers infrastructure, PayPal payments.

> **Status as of December 17, 2026.** Current-state detail: [docs/operations/CURRENT_STATE_20261217.md](docs/operations/CURRENT_STATE_20261217.md). Vercel, Convex, Base44 and `interplanetary-fund-backend` are historical/read-only references, **not** deployment targets. There is no 40-page cap; routes stand alone as needed (43+ target pages).

---

## Current product (live)

- **Guests browse; creating campaigns requires an account.** Mobile-first, glassy collapsible cards/sidebar, minimal wording with detail behind collapsibles.
- **ZENITH single-agent front door:** users chat with ZENITH; specialist agents (SAGA, RESONANCE, CRUCIBLE, PERIGEE, MERIDIAN, ASTROLABE, BEACON, TETHER, AURORA) work behind it. Permission for one agent covers all IFund agents; money/external-publishing checkpoints remain. Agent answers are capped at 2 paragraphs (story generation exempt; stories ≥2 paragraphs / 1,000 chars). Agents implement requested work within owner-scoped bounds, with truthful receipts.
- **Inbox + scheduling:** member mailbox (read/mark/reply/compose) and scheduled-post queue/dispatch merged Dec 17, 2026 (PR #544); chat/training/mobile repairs PR #545. Outbound provider delivery remains provider-dependent and fail-closed.
- **Planets:** $1 each, **lifetime points/status only — never cash** for buyer or creator. Revenue is IFund's, framed as funding platform maintenance with planets as a gift. Not tax-deductible.
- **Donor fee cover:** optional, pre-selected, reducible to $0, itemized "PayPal fees & handling" at **2.89% + $0.29**, one-time donations only.
- **Terms version:** `2026-12-17-v6` (merged Dec 17, 2026, PR #546 legal disclosures; live).

## Pricing (persistent, live at /plans)

| Tier | Price | Platform fee | AI | Notes |
|---|---|---|---|---|
| **Free** | $0 | 7% | 15 creations / rolling 7 days | Full fundraising, basic editor/audio, manual posting, basic analytics |
| **Premium** | $4.99/mo · $49.99/yr · $4.99 once | 3% | 50/mo | 14-day trial (card saved), editorial featuring, marketing visuals, email automation; email add-on +$1/mo |
| **Unlimited** | $9.99/mo · $99.99/yr | 1% | Unlimited (200/day fair-use ceiling, disclosed) | Premium + inbox included, editorial priority |

Legacy Outreach/Professional/Enterprise/Nonprofit tiers are retired (inactive rows, hidden). Donations $1–$1,000,000; $10 withdrawal minimum; optional 10% platform support, unchecked by default. PayPal subscription plans are ACTIVE. **Payout execution remains disabled** (`IFUND_PAYOUT_EXECUTION_ENABLED` absent) — do not flip it.

## Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite (`apps/web`), Cloudflare Pages |
| Backend / Database | Supabase Postgres/Auth, owner-scoped RLS |
| Workers | Cloudflare Workers (Story, Mission Control, Payments, Executive Agent) |
| Media | Cloudflare R2 (sole durable media store) |
| Payments | PayPal (server-side, signed/idempotent ledger) |
| AI | Cloudflare Workers AI — IFund text model llama-3.3-70b |

Release targets move together: Pages + Story Worker + Mission Control Worker. Builds must include `VITE_SUPABASE_URL` + publishable key (build guard enforces this); never deploy Pages with a local `wrangler.jsonc`. Preview builds are a non-requirement; production goes through Cloudflare.

## Connections

OAuth gateway code-complete for 15 providers; crowdfunding platforms are link-only (supporters check out on the host's own site). Provider secrets were partially restored Dec 16–17, 2026 after a production secret-values incident: LinkedIn, Eventbrite and GitHub OAuth starts verified reaching authorize pages; Discord, Google and Slack remain open. Executive Agent worker health reports `github_token: true` (Dec 17, 2026). Saved public profile links are not proof of secure connection.

## Funding applications (submitted, as of Dec 17, 2026)

Skip $10,000 · IFundWomen $5,000 (fee-waived) · Technovation TA27-0167 · VivaTech Female Founder Prize 2027 · Greatness $1,000 (video due Jan 7) · Honeycomb Celebration $5,000 (fee-waived, Dec 16) · Coach K Legacy $2,500 (Dec 17, winner Dec 23). Amber Grant hardship fee-waiver requested Dec 17 for the Dec 31 round. Nothing paid; fee-bearing applications require owner decision.

## Development and release rules

Before publishing or making production changes, review:

1. `AGENTS.md` (mandatory builder instructions)
2. `apps/web/DEPLOYMENT-GATES.md`
3. [Current state, Dec 17, 2026](docs/operations/CURRENT_STATE_20261217.md)

Done means merged + deployed + live-verified — a PR alone is never completion. Repair bugs before builds; builds are a limited resource, not a bug-hunting tool. Never commit secrets. No DNS/hosting changes, no Git deployment-trigger toggles, no live/simulated payments beyond an approved test, without explicit owner direction.

## Getting started (local development)

```bash
git clone https://github.com/interplanetarysister/InterplanetaryFund.git
cd InterplanetaryFund/apps/web
cp .env.example .env.local   # publishable values only
npm install
npm run dev
```

## License

The original software in this repository is licensed under the **[GNU Affero General Public License, version 3.0 (AGPL-3.0)](LICENSE)**. See [COPYRIGHT.md](COPYRIGHT.md) for copyright, brand, and third-party notices. Third-party components retain their applicable licenses.
