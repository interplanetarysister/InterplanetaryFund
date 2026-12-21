// B1/B2 (2026-12-12): single source of truth for per-route/per-tab document
// titles, safe legacy redirects, canonical URLs and share metadata.
// Pure functions only (no DOM, no network) so node:test can import this
// directly; the DOM side lives in hooks/usePageMeta.js and App.jsx.
//
// Crawler note: meta set from client-side JS after data loads helps
// JS-rendering crawlers and in-app/browser surfaces. Link-unfurl bots that
// do not run JS get per-item story/campaign meta injected server-side by
// the catch-all Pages Function via lib/shareMetaServer.mjs, which reuses
// campaignMeta/articleMeta below so client and server agree.

export const CANONICAL_ORIGIN = "https://interplanetaryfund.com";
export const BRAND_TITLE = "Interplanetary Fund — What If?";
export const DEFAULT_DESCRIPTION =
  "Interplanetary Fund — the Universal Fundraising Operating System. Create one campaign, connect your platforms once, and fund everywhere from a single mission control.";
export const DEFAULT_OG_IMAGE = `${CANONICAL_ORIGIN}/og-image.jpg`;

// Safe legacy/dead-route redirects (B1). Every destination is a live route
// verified in App.jsx. /faq, /legal, /volunteer and /support/new became
// standalone pages 2026-12-12 (40-page cap removed) and left this map;
// /community-guidelines, /editorial-standards, /corrections and
// /ai-use-disclosure became standalone policy pages 2026-12-14.
export const SAFE_REDIRECTS = Object.freeze({
  "/signup": "/register",
  "/messages": "/messaging",
  "/impact": "/planetary-impact",
  "/pricing": "/plans",
  "/partners": "/fundraising-partners",
  "/donations": "/finances#giving-receipts",
  "/billing": "/subscriptions",
  "/stories": "/social?tab=stories",
  // Guessed/legacy URLs verified 404ing signed-out 2026-12-12: the
  // canonical explore route is /discover. The footer's "Help & Legal"
  // link hrefs /legal (2026-12-14 audit: /help/legal matched the
  // /help/:slug article route and rendered "Help article unavailable").
  "/explore": "/discover",
  "/help-and-legal": "/help",
  "/help/legal": "/legal",
  // Guessed/legacy URLs verified 404ing signed-out 2026-12-16: the
  // canonical Grants & Opportunities page (opportunity research
  // directory) is /institutions, Opportunities tab by default.
  "/opportunities": "/institutions?tab=opportunities",
  "/directory": "/institutions",
  // "IFund Newscaster" is the News tab's public name; the bare guessed
  // URL 404ed signed-out (2026-12-15 verification) while /news aliased.
  "/newscaster": "/social?tab=news",
});

// Merge an incoming legacy URL into its redirect destination: destination
// query values and hash win, every other incoming parameter is preserved
// (for example /signup?returnTo=/create keeps its return target).
export function mergeRedirectTarget(destination, search = "", hash = "") {
  const dest = new URL(String(destination), CANONICAL_ORIGIN);
  const incoming = new URLSearchParams(
    typeof search === "string" ? search.replace(/^\?/, "") : "",
  );
  for (const [key, value] of incoming) {
    if (!dest.searchParams.has(key)) dest.searchParams.set(key, value);
  }
  const query = dest.searchParams.toString();
  return dest.pathname + (query ? `?${query}` : "") +
    (dest.hash || (typeof hash === "string" ? hash : ""));
}

export const PAGE_TITLES = {
  "/what-if": "What If?", "/donation-page": "Build your donation page draft", "/missions": "My Missions", "/fund-your-mission": "Fund Your Mission", "/sponsor": "Sponsor with IFund", "/admin/sponsor-inquiries": "Sponsor Inquiries",
  "/admin": "Administration",
  "/dashboard": "Mission Control", "/help": "Help Center", "/fundraising-tips": "Fundraising Guide", "/admin/help": "Help Center Editor", "/devices": "Connected Devices",
  "/discover": "Star Map", "/events": "Fundraising Events", "/shorts": "Orbit Shorts", "/globe": "Global Globe", "/finances": "Financial Center", "/giving": "My Giving", "/communications": "RESONANCE Outreach", "/agents": "Agents — Analysis & Recommendations", "/messaging": "Messaging", "/mail": "Mail",
  "/inbox": "Mail", "/following": "Near Orbit", "/mission": "Mission Control", "/media-studio": "Media Studio", "/ai-images": "AI Image Studio", "/ops": "Ops Center",
  "/connections": "Connections", "/community": "Community", "/institutions": "Grants & Opportunities",
  "/analytics": "Command Center", "/plans": "Warp Plans", "/subscriptions": "Subscriptions", "/withdrawals": "Withdrawals",
  "/admin/studio": "Website Studio", "/platform": "Platform", "/create": "Launch Campaign", "/profile": "Ship Settings", "/notifications": "Transmissions",
  "/campaigns": "Active Missions", "/donate": "Fueling Bay — Donate / Checkout",
  "/our-story": "Our Story", "/terms": "Terms of Service", "/privacy": "Privacy Policy", "/health-privacy": "Health Privacy",
  "/social": "Social Feed", "/news": "IFund Newscaster", "/newscaster": "IFund Newscaster", "/blogs": "Stories & Blogs", "/my-blog": "My Blog Studio", "/donors": "Supporters", "/ledger": "Financial Ledger", "/connect": "AI Connections", "/admin/integrations": "Admin Integrations", "/admin/audit": "Audit Log", "/admin/sustainability": "Planet Impact", "/planetary-impact": "Planetary Impact",
  "/templates": "Campaign Templates", "/about": "About", "/contact": "Contact", "/download": "Download IFund", "/walkthrough": "New-User Walkthrough", "/media-kit": "Press Dock",
  "/login": "Sign In", "/register": "Create Account", "/forgot-password": "Forgot Password", "/reset-password": "Reset Password",
  "/auth/callback": "Signing In", "/auth/mobile-callback": "Signing In", "/oauth/consent": "Authorization Notice",
  "/onboarding": "Set Up Your Workspace", "/founding-members": "Founding Members", "/delete-account": "Delete Account",
  "/hackathon": "Hackathon Demo", "/hackathon/tracker": "Hackathon Tracker",
  "/support": "Support Requests", "/engagement": "Campaign Engagement", "/permissions": "Permissions",
  "/admin/deletions": "Deletion Queue", "/admin/social-moderation": "Community Moderation",
  "/fundraising-partners": "Fundraising Partners", "/fundraising-hub": "Fundraising Hub", "/publication": "My Publication",
  "/legal": "Legal", "/faq": "Frequently Asked Questions", "/volunteer": "Volunteer", "/support/new": "New Support Request",
  "/community-guidelines": "Community Guidelines", "/editorial-standards": "Editorial Standards", "/corrections": "Corrections", "/ai-use-disclosure": "AI Use Disclosure",
};

// Per-tab titles for tabbed pages whose tab lives in the URL. Labels mirror
// each page's own tab list (AgentsTeam, SocialFeedPage, Discover, AdminHub,
// Help, MediaStudio); unknown tab values fall back to the page title, which
// matches each page's own unknown-tab fallback behaviour.
const TAB_TITLES = {
  "/agents": {
    overview: "Agents — Analysis & Recommendations",
    analytics: "Agents — Analytics",
    strategy: "Agents — Strategy",
    recommendations: "Agents — Recommendations",
    communications: "Agents — Communications",
  },
  "/social": {
    posts: "Social Feed",
    shorts: "Orbit Shorts",
    stories: "Stories & Blogs",
    news: "IFund Newscaster",
  },
  "/discover": { discover: "Star Map", globe: "Global Globe" },
  "/admin": {
    overview: "Administration",
    ops: "Administration — Operations",
    platform: "Administration — Platform",
    integrations: "Administration — Integrations",
    sustainability: "Administration — Planet Impact",
    "social-moderation": "Administration — Community Moderation",
    audit: "Administration — Audit Log",
    deletions: "Administration — Deletion Requests",
    studio: "Administration — Website Studio",
    help: "Administration — Help Center Editor",
    "sponsor-inquiries": "Administration — Sponsor Inquiries",
  },
  "/help": { help: "Help Center", tickets: "Help Center — Support Tickets" },
  "/media-studio": {
    generator: "Media Studio — Generator",
    editor: "Media Studio — Editor",
    audio: "Media Studio — Audio",
    library: "Media Studio — Library",
    publish: "Media Studio — Publish",
  },
};

// Settings sections (/permissions?section=… and the /connections alias).
// ManagePermissions also sets its title from its open-section state, since
// section buttons do not rewrite the URL.
export const SETTINGS_SECTION_TITLES = Object.freeze({
  ai: "Settings — AI Assistance",
  platforms: "Settings — Connected Platforms",
  marketing: "Settings — Optional Marketing",
  "supporter-updates": "Settings — Supporter Updates",
  documents: "Settings — Campaign Documents",
  devices: "Settings — Devices",
});

const PREFIX_TITLES = [
  ["/missions/", "Private Mission"],
  ["/workspace/campaign/", "Campaign Workspace"],
  ["/campaign/", "Campaign"],
  ["/campaigns/", "Edit Campaign"],
  ["/u/", "Member Profile"],
  ["/blogs/", "IFund Story"],
  ["/help/", "Help Article"],
  ["/community/", "Community"],
  ["/institutions/", "Institution"],
  ["/oauth/callback/", "Signing In"],
  ["/events/", "Fundraising Events"],
  ["/social/post/", "Social Post"],
  ["/publications/", "Publication"],
  ["/p/", "Published Page"],
  ["/embed/campaign/", "Campaign"],
];

function normalizePathname(pathname) {
  const path = typeof pathname === "string" && pathname ? pathname : "/";
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

function param(search, name) {
  try {
    return new URLSearchParams(
      typeof search === "string" ? search.replace(/^\?/, "") : "",
    ).get(name);
  } catch {
    return null;
  }
}

// Short page title (no brand suffix) for a route, tab-aware. Unknown routes
// return the brand name; PageNotFound overrides with its own title, so a
// future route missing from this map degrades to the brand, never to a
// wrong "not found" claim.
export function pageTitle(pathname, search = "") {
  const path = normalizePathname(pathname);
  const tabs = TAB_TITLES[path];
  if (tabs) {
    const tab = String(param(search, "tab") || "").toLowerCase();
    if (tabs[tab]) return tabs[tab];
  }
  if (path === "/permissions") {
    const section = String(param(search, "section") || "").toLowerCase();
    if (SETTINGS_SECTION_TITLES[section]) return SETTINGS_SECTION_TITLES[section];
    return "Settings — Permissions";
  }
  if (/^\/(campaigns|missions)\/[^/]+\/analysis$/.test(path)) return "Analysis Report";
  if (PAGE_TITLES[path]) return PAGE_TITLES[path];
  for (const [prefix, title] of PREFIX_TITLES) {
    if (path.startsWith(prefix)) return title;
  }
  return "Interplanetary Fund";
}

// Full document.title for a route. Home (and any brand-fallback route)
// resets to the brand title, which is what kills the stale-title-on-nav
// defect: this runs on every location change, including Back/Forward.
export function documentTitleFor(pathname, search = "") {
  const title = pageTitle(pathname, search);
  return title === "Interplanetary Fund" ? BRAND_TITLE : `${title} — Interplanetary Fund`;
}

export function fullDocumentTitle(title) {
  const text = String(title || "").trim();
  if (!text) return BRAND_TITLE;
  return text === "Interplanetary Fund" ? BRAND_TITLE : `${text} — Interplanetary Fund`;
}

// Canonical URL for a route: apex origin, no trailing slash, and only the
// tab parameter that identifies distinct tabbed content is kept. Every
// other query parameter (search, share, returnTo, tracking) is dropped so
// duplicates consolidate onto one canonical.
export function canonicalUrlFor(pathname, search = "") {
  const path = normalizePathname(pathname);
  let query = "";
  if (TAB_TITLES[path]) {
    const tab = String(param(search, "tab") || "").toLowerCase();
    if (TAB_TITLES[path][tab]) query = `?tab=${tab}`;
  }
  return CANONICAL_ORIGIN + (path === "/" ? "/" : path) + query;
}

const stripText = (value) =>
  String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
// Titles/names keep their literal text (document.title and meta content
// are set via DOM APIs, and JSON-LD is escaped in usePageMeta).
const plainText = (value) => String(value || "").replace(/\s+/g, " ").trim();

export function truncateDescription(value, max = 160) {
  const text = stripText(value);
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

const VIDEO_URL = /\.(mp4|webm|ogg|mov|m4v)(\?|$)/i;

// Only absolute https images (or site-relative paths resolved onto the
// canonical origin) may be advertised; anything else is dropped rather
// than guessed. Video covers are not og:images.
export function metaImageUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || VIDEO_URL.test(raw)) return "";
  if (raw.startsWith("/")) return CANONICAL_ORIGIN + raw;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Share/search metadata for a loaded campaign. Returns null without a real
// campaign title so callers keep the generic route title while loading.
export function campaignMeta(campaign) {
  const title = plainText(campaign?.title);
  if (!title) return null;
  const id = String(campaign?.id || "");
  const url = UUID.test(id)
    ? `${CANONICAL_ORIGIN}/campaign/${id.toLowerCase()}`
    : canonicalUrlFor("/campaign/" + id);
  const description =
    truncateDescription(campaign?.summary || campaign?.story) ||
    `${title} — a fundraising campaign on Interplanetary Fund.`;
  const image = metaImageUrl(campaign?.cover_image_url);
  return {
    title,
    description,
    url,
    image,
    type: "website",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      description,
      url,
      ...(image ? { image } : {}),
      isPartOf: { "@type": "WebSite", name: "Interplanetary Fund", url: `${CANONICAL_ORIGIN}/` },
    },
  };
}

export function profileMeta(profile) {
  const name = plainText(profile?.display_name) || "IFund member";
  const id = String(profile?.id || "");
  if (!id) return null;
  const url = `${CANONICAL_ORIGIN}/u/${encodeURIComponent(id)}`;
  const description =
    truncateDescription(profile?.bio) ||
    `${name} on Interplanetary Fund.`;
  return {
    title: name,
    description,
    url,
    image: metaImageUrl(profile?.avatar_image_url),
    type: "profile",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      name,
      description,
      url,
      mainEntity: { "@type": "Person", name },
    },
  };
}

export function eventMeta(event) {
  const title = plainText(event?.title);
  const id = String(event?.id || "");
  if (!title || !id) return null;
  const url = `${CANONICAL_ORIGIN}/events/${encodeURIComponent(id)}`;
  const description =
    truncateDescription(event?.description) ||
    `${title} — a fundraising event on Interplanetary Fund.`;
  const startsAt = event?.starts_at && Number.isFinite(new Date(event.starts_at).getTime())
    ? new Date(event.starts_at).toISOString()
    : "";
  const endsAt = event?.ends_at && Number.isFinite(new Date(event.ends_at).getTime())
    ? new Date(event.ends_at).toISOString()
    : "";
  const place = plainText([event?.venue_name, event?.location_label].filter(Boolean).join(" · "));
  return {
    title,
    description,
    url,
    image: "",
    type: "website",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Event",
      name: title,
      description,
      url,
      ...(startsAt ? { startDate: startsAt } : {}),
      ...(endsAt ? { endDate: endsAt } : {}),
      ...(place ? { location: { "@type": "Place", name: place } } : {}),
      organizer: { "@type": "Organization", name: "Interplanetary Fund", url: `${CANONICAL_ORIGIN}/` },
    },
  };
}

// Article metadata for story/publication/help detail pages. `path` is the
// canonical in-app path (for example /blogs/<id>); publishedAt is included
// only when the record actually carries a valid date.
export function articleMeta({ title, summary, path, publishedAt, image } = {}) {
  const name = plainText(title);
  if (!name || !path) return null;
  const url = CANONICAL_ORIGIN + normalizePathname(path);
  const description =
    truncateDescription(summary) || `${name} — Interplanetary Fund.`;
  const published = publishedAt && Number.isFinite(new Date(publishedAt).getTime())
    ? new Date(publishedAt).toISOString()
    : "";
  const imageUrl = metaImageUrl(image);
  return {
    title: name,
    description,
    url,
    image: imageUrl,
    type: "article",
    publishedTime: published,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: name,
      description,
      url,
      ...(imageUrl ? { image: imageUrl } : {}),
      ...(published ? { datePublished: published } : {}),
      publisher: { "@type": "Organization", name: "Interplanetary Fund", url: `${CANONICAL_ORIGIN}/` },
    },
  };
}
