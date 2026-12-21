# IFund approved visual assets

Owner approved all nine visual references on 2026-12-19. Approval is not copyright clearance. Production database: public.ifund_visual_asset_registry. Do not publish until exact file, license, attribution, checksum and production path are verified.

## Status 2026-12-19 — three scenes cleared and integrated

IFUND-VIS-001/002/003 are ESA/Hubble images under CC BY 4.0
(https://esahubble.org/public/copyright/): reproduce without fee provided
the credit is clear, visible, in full, not hidden or disassociated,
actively linked online, with no implied endorsement, and significant
changes noted. The owner supplied 12 optimized WebP crops (3 scenes x
desktop/mobile/sidebar/card; resized/cropped derivatives — that change is
noted wherever they render). Exact supplied bytes, sha256, dimensions,
credits and surface mapping are recorded in
`apps/web/src/lib/hubbleArt.mjs`; bytes ship as code-split base64 modules
in `apps/web/src/lib/hubble/` (snapshot push is UTF-8 only, same route as
`lib/nature/`). Every rendering surface shows the full linked credit via
`components/cosmic/HubbleArt.jsx`.

Credits: Mystic Mountain + Mystic Mountain Infrared — "NASA, ESA,
M. Livio and the Hubble 20th Anniversary Team (STScI)"; Cosmic Reef —
"NASA, ESA, and STScI".

IFUND-VIS-004..009 remain exact-source-pending: approval is not
clearance, do not publish them or unapproved substitutes.

| ID | Asset | Source | Intended use |
|---|---|---|---|
| IFUND-VIS-001 | Mystic Mountain | https://esahubble.org/images/heic1007c/ | Discovery and dashboards |
| IFUND-VIS-002 | Cosmic Reef | https://esahubble.org/images/heic2007a/ | Community and creation |
| IFUND-VIS-003 | Mystic Mountain Infrared | https://esahubble.org/images/heic1007f/ | Zenith and navigation |
| IFUND-VIS-004 | Bioluminescent alien forest | Exact source pending | Homepage |
| IFUND-VIS-005 | Cosmic botanical landscape | Exact source pending | Discovery |
| IFUND-VIS-006 | Emerald-purple geometry | Exact source pending | Interface |
| IFUND-VIS-007 | Purple solar eclipse | Exact source pending | Featured campaigns |
| IFUND-VIS-008 | Violet-gold sacred geometry | Exact source pending | Cards and panels |
| IFUND-VIS-009 | Purple cosmic nebula | Exact source pending | Campaign backgrounds |

ESA/Hubble licensing: https://esahubble.org/public/copyright/ . Individual credits verified 2026-12-19 for IFUND-VIS-001/002/003 (above). Preserve rich detailed imagery, distinct coordinated backgrounds, unobstructed user photos, accessible text, mobile optimization and zero-cost hosting. Do not substitute unapproved imagery. External sync remains request-only.

## Fit-to-size variants 2026-12-20

Owner direction: backgrounds fit to placement size; AI-recreate from the
image as reference where detail would otherwise be sacrificed; cutouts
and glassy overlays where sensible; easily readable; navigation not
complex. Registry: `FIT_VARIANTS` in `apps/web/src/lib/hubbleArt.mjs`
(kind, dimensions, sha256, placement). Refit variants are focal
crop/resize derivatives of the supplied desktop WebPs (real image, no
upscale). AI variants (2048x640 wide banners for dashboard/discover/
Zenith/home-featured) were generated 2026-12-20 using the supplied scene
as reference; they are AI-recreated adaptations, NOT the Hubble
photographs, and every rendering credit line says so while retaining the
full original credit + CC BY 4.0 link. Cutouts assessed and rejected for
Hubble/nature scenery (diffuse subjects, halo risk); sensible cutout/
contain treatment applied to logo/planet-arc hero (AI wide adaptation
2048x712 of the archived Base44 planet artwork, credited on /our-story).
Campaign-uploaded images are never AI-recreated, cut out, or overlaid.
