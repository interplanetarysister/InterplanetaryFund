# Eclipse Studio — Gemini provider + Firebase saved creations

Status: live 2026-12-20 (PRs #624/#625; signed-in Gemini prompt-assist
proof PASS the same day). Studio image generation runs free on
Cloudflare Workers AI (FLUX); Gemini image models are BYOK-only
because the platform free-tier limit is 0 — never claim free platform
Gemini image generation. The Firebase project was downgraded to the
Spark (free) plan on 2026-12-20. Firebase saved creations and App
Check registration remain open (see Open items); do not claim them
live.

## What shipped

- `apps/web/src/lib/eclipseGemini.mjs` — pure helpers (status label,
  quota honesty copy, key validation, generate/key payload builders,
  quota-error handling) plus a thin API client that takes a member
  token getter (Supabase session access token, same pattern as
  `AgentToolPermissions`).
- `apps/web/src/components/media/EclipseGeminiCard.jsx` — the
  "Eclipse Studio — Gemini" card, mounted in
  `apps/web/src/pages/Connections.jsx` right after the connection
  overview (Connections renders inside the Manage Permissions platforms
  section). Mobile-first, collapsible sections, masked key hint only.
  Prompt-assist text generation works in the card. Studio image
  generation runs on the free Cloudflare Workers AI FLUX route;
  Gemini image generation is BYOK-only (platform free-tier limit 0)
  and is not offered on the platform key (see Open items).
- `apps/web/src/lib/firebaseCreations.mjs` — config-optional saved
  creation metadata (see Saved creations).
- `firebase/firestore.rules` — owner-scoped rules, default deny.
- `apps/web/tests/eclipse-gemini.test.mjs` — helper/config/fallback
  tests.

## Server API contract (member JWT Bearer auth)

| Route | Request | Success |
| --- | --- | --- |
| `GET /api/eclipse/gemini/status` | — | `{ enabled, platformConfigured, byok: { connected, hint }, textModels: [], imageModels: [], firebaseConfigured, firebaseAppCheckConfigured }` |
| `POST /api/eclipse/gemini/key` | `{ apiKey }` | `{ connected: true, hint }` |
| `DELETE /api/eclipse/gemini/key` | — | `{ connected: false }` |
| `POST /api/eclipse/gemini/generate` | `{ kind: "text" \| "image", model?, prompt }` | `{ kind, model, source, text? \| mime_type + image_base64, quotaNote }` |

Errors are `{ error, code }`, including `429 gemini_quota` and
`503 gemini_not_configured` / `gemini_disabled`. The card shows the
quota message distinctly and never fakes success when disabled or
unconfigured. `kind: "image"` is BYOK-only: the platform key's
free-tier image limit is 0, so image generation on the platform key
is refused honestly rather than billed or faked; the studio's free
image route is Cloudflare Workers AI (FLUX).

## Environment names (names only — never values in code, chat, or docs)

Server-side (Cloudflare Worker/Pages bindings):

- `GEMINI_API_KEY` (code also accepts `Gemini_api_key`, the mixed-case name saved in Cloudflare prod 2026-12-20) — **secret**. The platform free-tier key. Mikki
  pastes it herself in her Cloudflare phone browser after the build;
  nobody else handles the value.
- `FIREBASE_APPCHECK_SECRET` (code also accepts `Firebase_appcheck_secret`, the mixed-case name saved in Cloudflare prod 2026-12-20) — **secret, server-side only**. Mikki's
  Firebase App Check secret. It is pasted by Mikki in her Cloudflare
  phone browser after the build, is never shipped to the client, never
  logged, and never named in client code. The status API exposes only
  the boolean `firebaseAppCheckConfigured`, which the card displays
  honestly as configured / not yet.
- `IFUND_GEMINI_ENABLED` — plain (non-secret) variable. Set to
  `enabled` to switch the feature on; anything else keeps it off
  (fail-closed).

Client-side public Firebase web config (identifiers, not secrets —
these are the values Firebase itself ships in web apps). Bind them as
plain build variables so Vite inlines them; all six names:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

`readFirebaseConfig` requires at least API key + project ID + app ID;
a partial set is treated as not configured. Binding steps: Cloudflare
Pages project → Settings → Variables and Secrets → add each
`VITE_FIREBASE_*` as a plain variable for production (and preview only
if wanted), then redeploy so the build picks them up. Server secrets
above go in the Worker's secret bindings the same way, as secrets,
entered by Mikki on her phone.

## BYOK (bring your own key) flow

1. Member gets a free key at `aistudio.google.com/apikey` (linked from
   the card).
2. Member pastes it into the card's password field and taps Connect
   (or Replace). The card clears the field before the request and
   never stores the key in `localStorage` or component state after
   submit.
3. The key travels once, over the authenticated
   `POST /api/eclipse/gemini/key`, and is stored server-side for that
   member only. The server returns only a masked `hint`; the card
   shows the hint, never the key.
4. Disconnect calls `DELETE /api/eclipse/gemini/key` and the card
   reflects the removed state.
5. Generation prefers the member's own key (their quota); otherwise
   the platform key's shared free quota is used when configured.
   Exception: image generation is BYOK-only — the platform free-tier
   image limit is 0, so the platform key never generates images.

No Gemini key — platform or member — ever reaches client code or a
direct client-to-Google call in this slice.

## Quota honesty

Card copy, verbatim from `eclipseGemini.mjs`:
"Your free quota, $0 to IFund. Video is not included in Gemini free
tier." Generation spends free-tier quota only — the member's own when
connected, IFund's shared quota otherwise. A `429 gemini_quota`
response shows a distinct quota message (wait for the window to reset
or connect your own key); it is never presented as a generic failure
or retried silently. Video generation is not part of the Gemini free
tier and is not offered through this provider.

## Firebase: Spark only, App Check before any client AI calls

- **Spark (free) plan only. No billing, ever.** Do not upgrade to
  Blaze, and never route Gemini through Vertex AI (paid). If a
  Firebase console flow asks for a billing account, stop — that path
  is out of scope.
- Firebase AI Logic client calls from the browser are **not** enabled
  in this slice. Before any such call ships, App Check must be
  enforced for the web app (reCAPTCHA/Play Integrity attestation as
  applicable) with `FIREBASE_APPCHECK_SECRET` configured server-side,
  so only the real IFund app can spend the project's free quota.
  Until then all Gemini generation runs server-side through the
  routes above.
- `firebase/firestore.rules` deploys only together with App Check
  enforcement and the Firebase Auth custom-token bridge (below).

## Saved creations fallback behavior

`saveCreationMetadata(config, creation, fetcher)` in
`firebaseCreations.mjs`:

- No config → returns
  `{ saved: false, reason: "firebase_not_configured", fallback: "ifund-library" }`
  with **no network call**. Creations stay in the IFund library,
  which is always the copy of record.
- Config present → POSTs metadata (ownerId, title, kind, model,
  mediaRef, createdAt) to the Firestore REST documents endpoint for
  the `eclipse_creations` collection. Media bytes never go to
  Firestore.
- Non-2xx or network failure → `{ saved: false, reason, fallback: "ifund-library" }`.
  A save is never claimed unless Firestore confirms it. Until the
  auth bridge exists, the owner-scoped rules reject unauthenticated
  writes, and that rejection surfaces honestly as `firestore_rejected`.

## Open items

1. **Gemini BYOK image UI (optional, undecided)** — the server route
   (`POST /api/eclipse/gemini/generate`, `kind: "image"`) exists but
   has no UI. It is BYOK-only: the platform free-tier image limit is
   0, so it must never be wired to the platform key or described as
   free. The studio generator already generates images free on
   Cloudflare Workers AI (FLUX); a BYOK Gemini image option would sit
   alongside it, labelled with whose quota it spends.
2. **Firebase Auth custom-token bridge** — mint Firebase custom
   tokens from the verified IFund session (uid = IFund member id) so
   `eclipse_creations` owner rules can pass; then deploy
   `firebase/firestore.rules`.
3. **AI Logic client** — only after public config is bound **and**
   App Check is enforced with the server secret configured; keep the
   server routes as the fallback and quota guard.

## Firebase project findings (2026-12-20, browser-verified)

- Project **InterplanetaryFund**, ID `interplanetaryfund`, number
  `149740266464`. It was **already on Blaze pay-as-you-go when found**
  and was **downgraded to Spark (free) on 2026-12-20**; no paid usage
  path is enabled in code. Do not re-upgrade to Blaze without an
  explicit Mikki decision — Blaze can bill beyond free quotas.
- AI Logic is enabled with the **Gemini Developer API** provider and the
  required APIs enabled; AI monitoring is off.
- App Check is **Unregistered** for all three apps (Android
  Interplanetaryfund.com, web agent-platform-app-builder, web
  Interplanetaryfund `1:149740266464:web:3f8a9c02a9f3d1a58e3ec5`).
  Client AI Logic calls are likely blocked until an App Check provider
  (reCAPTCHA Enterprise for web) is registered and enforced; the server
  `FIREBASE_APPCHECK_SECRET` / `Firebase_appcheck_secret` alone does not
  register the client provider.
- Firestore named database `ifund-agent-builder` (us-west1) exists and is
  empty. Storage is not set up; media binaries stay on R2.
- Web config `apiKey`/`authDomain`/`storageBucket` not yet retrieved;
  `VITE_FIREBASE_*` stay unbound until retrieved and verified. The build
  is fail-closed and config-optional until then.
