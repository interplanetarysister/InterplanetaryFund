# Eclipse — inside IFund + standalone (owner direction Dec 20, 2026)

Mikki clarified Dec 20 07:50 PT: Eclipse is BOTH
1. the inside-IFund version (Eclipse Studio in production IFund), and
2. a standalone app — the private Google Play Creator app in the
   cuddlemeplatonically library, which is "exactly what I imagine for
   ifund" — with the IFund features added:
   - donation-page generation from text input or the user's other
     pages/URL input,
   - all generated content linking to the user's IFund/Eclipse
     donation page,
   - a Facebook/TikTok-style vertical mobile feed with real
     like/comment/share/donate actions.

## Exact-code requirement (blocker for standalone)

The Play Store private app code must be included **exactly in full**.
Until Mikki adds/exports it to GitHub (private repo), the standalone
app cannot be built from exact code and must not be claimed built from
guesswork. Blocker: exact source export pending owner action.

## Integration plan once code lands

- Import exact code into a private repo/worktree; preserve design and
  behavior verbatim first, screenshot/behavior-compare against the
  private app before any restyle.
- Reconcile with the production backend — one platform, no duplicate:
  Supabase (auth/data/RLS), PayPal + ledger (fees Free 7% / Premium 3% /
  Unlimited 1%, payout execution stays gated), Cloudflare Pages/Workers,
  R2 media. No second database, no simulated payments.
- Shared feature modules with inside-IFund Eclipse: donation-page
  generation (`donationPage.mjs`, `/api/donation-page/import`),
  generated-content donation linking (caption/CTA helpers), feed
  (posts/shorts data + like/reply/share/planet/donate actions).
- Gemini: text/prompt-assist free only; Nano Banana image API free
  tier limit is 0 on the owner's key — never promise it; image
  generation routes to the working free provider with honest labelling.
- Human authorization before publishing; owner permission for imported
  campaigns; provenance honest; guests browse, actions need account.
- Play Creator financial-services category risk: standalone listing
  needs policy review before any public release; private/internal
  distribution until cleared. $0/free providers only.
