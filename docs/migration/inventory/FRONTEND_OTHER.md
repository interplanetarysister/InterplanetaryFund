> **Historical / superseded where it conflicts.** Current state (Dec 17, 2026): [CURRENT_STATE_20261217.md](../../operations/CURRENT_STATE_20261217.md) — tiers Free/Premium/Unlimited (7%/3%/1%), no 40-page cap, ZENITH (formerly NEXUS) single-agent front door, Supabase+Cloudflare canonical. Do not use old tier/fee/agent/Base44/Convex info below as current.

# Remaining frontend files (9)
Static direct Base44 SDK callsites; root bridge is expected to initialize the SDK.

## [src/App.jsx](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/App.jsx) — 1 matches
- L99: `import("@/api/base44Client").then(({ base44 }) => base44.auth.me())`

## [src/api/base44Client.js](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/api/base44Client.js) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/hooks/use-mobile.jsx](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/hooks/use-mobile.jsx) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/hooks/use-size.jsx](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/hooks/use-size.jsx) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/hooks/useOnlineStatus.js](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/hooks/useOnlineStatus.js) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/hooks/useSwipeBack.js](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/hooks/useSwipeBack.js) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/hooks/useUrlDialog.js](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/hooks/useUrlDialog.js) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/main.jsx](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/main.jsx) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).

## [src/utils/index.ts](https://github.com/interplanetarysister/interplanetary-fund2/blob/main/src/utils/index.ts) — 0 matches
- No direct match detected (SDK initialization or indirect calls may still occur).
