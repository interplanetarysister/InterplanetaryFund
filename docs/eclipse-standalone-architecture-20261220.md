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

## OFFICIAL free-only AI plan (decided 2026-12-20, owner delegation)

Mikki delegated the decision after verification: "Once you know the
limits of everything and can make an educated informed decision,
decide on the official plan." Verified limits (Dec 20): Workers AI
10,000 Neurons/day shared pool, over-limit fails never bills;
FLUX.2 klein 4B ~104 Neurons/1024² (~95/day untouched pool),
FLUX.1 schnell ~173 (~57/day), both Apache 2.0 commercial, no
watermark. Pollinations free output watermarked/licence unclear —
rejected. Hugging Face free inference credits: none — rejected.
Gemini nano-banana image free API limit 0 — BYOK-only. Gemini text
free of charge, exact per-project RPM/RPD unpublished; hydrogen
503 high-demand observed, flash-lite live-proven. Gemini TTS
3.1-flash-tts-preview live-proven free 2026-12-20 (HTTP 200, PCM
audio); shuts down Jan 30, 2027.

Decision:
- Image: Workers AI FLUX.2 klein 4B primary, FLUX.1 schnell
  fallback on model error only (quota never retries); provider/
  model label on every asset. Eclipse status answers from the
  isolated image worker via service binding.
- Text/copy/extraction/scripts: Gemini pinned models only (no
  rolling alias). Primary gemini-3.5-flash-lite, gemini-4-hydrogen
  failover/quality attempt, short timeout, one failover on
  quota/unavailable, same key. Non-sensitive content only on free
  tier (may be human-reviewed); UI: free-tier quota permitting
  until exact per-project limits are read from AI Studio.
- Voiceover: device/browser narration presets (Selene/Orion) +
  record/import guaranteed base; Gemini TTS optional (proven),
  Jan 2027 migration noted.
- Video: on-device Media3 assembly default; detailed AI video via
  user self-hosted Wan2.2-TI2V-5B (≥24GB VRAM honest) + concierge
  image-first queue. No cloud video API.
- Architecture: authenticated IFund server routes only, plan
  quotas (Free 15/wk, Premium 50/mo, Unlimited 200/day fair-use),
  honest labels, fallback chain, no keys in apps, BYOK optional
  upgrade never a requirement.
