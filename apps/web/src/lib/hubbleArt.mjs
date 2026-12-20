// Hubble art registry — the 12 owner-supplied optimized WebP crops
// (3 ESA/Hubble scenes x desktop/mobile/sidebar/card), integrated
// 2026-12-19 for the IFund visual redesign.
//
// Rights: ESA/Hubble images are licensed CC BY 4.0
// (https://esahubble.org/public/copyright/): reproduce without fee
// provided the credit is clear, visible, in full, not hidden or
// disassociated from the image, actively linked online, with no
// implied endorsement, and significant changes noted. The supplied
// files are resized/cropped derivatives of the credited sources;
// that change is noted here and in docs/design/approved-visual-assets.md.
// Every surface that renders a scene renders its full linked credit
// (components/cosmic/HubbleArt.jsx) — never hide or detach it.
//
// Bytes live in lib/hubble/*.mjs base64 modules (dynamically imported,
// code-split) because the GitHub snapshot push is UTF-8 only — the
// same established route as lib/nature/*.mjs. No hotlinks, no
// expiring URLs. sha256 below is of the exact supplied WebP bytes.

export const HUBBLE_LICENSE = Object.freeze({
  name: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
  policy: "https://esahubble.org/public/copyright/",
  changes: "Resized and cropped for responsive web surfaces; no other alteration.",
});

export const HUBBLE_SCENES = Object.freeze({
  "mystic-mountain": Object.freeze({
    id: "IFUND-VIS-001",
    title: "Mystic Mountain",
    source: "https://esahubble.org/images/heic1007c/",
    credit: "NASA, ESA, M. Livio and the Hubble 20th Anniversary Team (STScI)",
    alt: "Mystic Mountain: a towering pillar of gas and dust in the Carina Nebula, lit by newborn stars",
  }),
  "mystic-mountain-infrared": Object.freeze({
    id: "IFUND-VIS-003",
    title: "Mystic Mountain Infrared",
    source: "https://esahubble.org/images/heic1007f/",
    credit: "NASA, ESA, M. Livio and the Hubble 20th Anniversary Team (STScI)",
    alt: "Mystic Mountain in infrared: the Carina Nebula pillar seen through dust, dense with stars",
  }),
  "cosmic-reef": Object.freeze({
    id: "IFUND-VIS-002",
    title: "Cosmic Reef",
    source: "https://esahubble.org/images/heic2007a/",
    credit: "NASA, ESA, and STScI",
    alt: "Cosmic Reef: a vast red nebula beside a blue ring of gas in the Large Magellanic Cloud",
  }),
});

// crop -> intrinsic size of the supplied WebP (aspect preserved in UI).
export const HUBBLE_CROPS = Object.freeze({
  "mystic-mountain": Object.freeze({
    desktop: { width: 1536, height: 1508, bytes: 107544, sha256: "27140b6c1ec406ed58063c98d9dda819a40c206f0f236ea3e761a08f15e5a935" },
    mobile: { width: 960, height: 943, bytes: 54432, sha256: "c2bffe8a0db5cde8b6dd4b3b1d7b2693b8e8f9ed04fa24a54b6ca9f5f02a9c96" },
    sidebar: { width: 480, height: 471, bytes: 21590, sha256: "5e7fdd4ebfe619a0f5b2b664ca2ecd5dc6dfb3a761ae31e11f0bfda5f8c5f65e" },
    card: { width: 640, height: 628, bytes: 32770, sha256: "c590a54c42c10d98b776a820a84359275086efed7cd15e18dcc8ebaa6527eb19" },
  }),
  "mystic-mountain-infrared": Object.freeze({
    desktop: { width: 1536, height: 1360, bytes: 148976, sha256: "8354eee88ac14c58af7eb4d2e6ceb563fb4840c9b23bc9b804537a1fcf251016" },
    mobile: { width: 960, height: 850, bytes: 85260, sha256: "48ce9e792b42c510a2346b4afbd255a973595194f760da0743c129ba5b7679f7" },
    sidebar: { width: 480, height: 425, bytes: 35576, sha256: "6a71888338fce8179e9d5bccdba747dae87941a66eb298610351334af3f75ba8" },
    card: { width: 640, height: 567, bytes: 52478, sha256: "5214a8af37e8551b847e62524a8749c67a989a555f2ed2771d829c81eedefbfb" },
  }),
  "cosmic-reef": Object.freeze({
    desktop: { width: 1536, height: 1055, bytes: 378808, sha256: "cf5e8a5b6ec4d9a8d49376c07091d29ddd6a2241aa455354ab93cf62a6635a53" },
    mobile: { width: 960, height: 659, bytes: 119884, sha256: "d7099069b6224c5bff1c725f263bafd0289c76406bc316c990dd2e8f30d658df" },
    sidebar: { width: 480, height: 330, bytes: 26286, sha256: "e4d877794c521772c54b3f058eaf0b0002fbdc604618608bab277c18d67a8674" },
    card: { width: 640, height: 440, bytes: 48730, sha256: "234869f45fbdbf3b09038f9da3c07c68b68f9dae7ef7f25d84b1a481720a890d" },
  }),
});

// Coordinated art mapping (assignment 2026-12-19). Every one of the 12
// crops has a named surface; no identical artwork on adjacent surfaces;
// eclipse (existing cosmic-eclipse.svg) and geometry (CSS) stay
// separate treatments; a campaign's uploaded cover always wins and is
// never obstructed — theme art belongs to text-bearing card surfaces.
export const ART_SURFACES = Object.freeze({
  sidebar: { scene: "mystic-mountain", crop: "sidebar", note: "Mystic Mountain sidebar (desktop rail + mobile drawer)" },
  dashboardHorizon: { scene: "mystic-mountain", crop: "desktop", note: "Horizon dashboard banner" },
  homeHeroMobile: { scene: "mystic-mountain", crop: "mobile", note: "Home hero art on small screens, below the eclipse prompt" },
  cardAlternateA: { scene: "mystic-mountain", crop: "card", note: "Alternate mountain card surface A (text-bearing cards)" },
  discoverNebula: { scene: "mystic-mountain-infrared", crop: "desktop", note: "Nebula discovery header" },
  nexusPanel: { scene: "mystic-mountain-infrared", crop: "mobile", note: "Cosmic geometry Nexus panel header art" },
  nexusPopout: { scene: "mystic-mountain-infrared", crop: "sidebar", note: "Nexus side pop-out header art" },
  cardAlternateB: { scene: "mystic-mountain-infrared", crop: "card", note: "Alternate mountain card surface B (text-bearing cards)" },
  communityFeatured: { scene: "cosmic-reef", crop: "desktop", note: "Forest community / Wanderer featured banner (red-blue nebula)" },
  authSide: { scene: "cosmic-reef", crop: "mobile", note: "Home/auth side art beside the orange eclipse" },
  socialAccent: { scene: "cosmic-reef", crop: "sidebar", note: "Social/connections accent surface" },
  promotion: { scene: "cosmic-reef", crop: "card", note: "Red-blue nebula promotion surface" },
});

const LOADERS = {
  "mystic-mountain:desktop": () => import("./hubble/mystic-mountain-desktop.mjs"),
  "mystic-mountain:mobile": () => import("./hubble/mystic-mountain-mobile.mjs"),
  "mystic-mountain:sidebar": () => import("./hubble/mystic-mountain-sidebar.mjs"),
  "mystic-mountain:card": () => import("./hubble/mystic-mountain-card.mjs"),
  "mystic-mountain-infrared:desktop": () => import("./hubble/mystic-mountain-infrared-desktop.mjs"),
  "mystic-mountain-infrared:mobile": () => import("./hubble/mystic-mountain-infrared-mobile.mjs"),
  "mystic-mountain-infrared:sidebar": () => import("./hubble/mystic-mountain-infrared-sidebar.mjs"),
  "mystic-mountain-infrared:card": () => import("./hubble/mystic-mountain-infrared-card.mjs"),
  "cosmic-reef:desktop": () => import("./hubble/cosmic-reef-desktop.mjs"),
  "cosmic-reef:mobile": () => import("./hubble/cosmic-reef-mobile.mjs"),
  "cosmic-reef:sidebar": () => import("./hubble/cosmic-reef-sidebar.mjs"),
  "cosmic-reef:card": () => import("./hubble/cosmic-reef-card.mjs"),
};

export function hubbleSurface(name) {
  const surface = ART_SURFACES[name];
  if (!surface) return null;
  return { ...surface, sceneInfo: HUBBLE_SCENES[surface.scene], cropInfo: HUBBLE_CROPS[surface.scene][surface.crop] };
}

export async function loadHubbleArt(scene, crop) {
  const loader = LOADERS[`${scene}:${crop}`];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}

// Alternate card art by index so adjacent text-bearing cards never
// repeat identical artwork.
export function cardArtSurface(index) {
  return index % 2 === 0 ? "cardAlternateA" : "cardAlternateB";
}
