// Per-page cosmic event backgrounds (40-page consolidation, owner choice
// 2026-11-28: each page gets its own event).
//
// Every primary page maps to one of the event variants rendered by
// CosmicEventBackground (pure CSS/SVG-free, no images, no network). Detail
// and admin routes inherit by prefix, exactly like Layout's PAGE_TITLES.
// Unknown routes fall back to the quiet "starfield"; embedded campaign pages
// return "none" so iframed embeds stay visually clean.
//
// Two 40-page entries have no standalone route and therefore no map entry:
// Referrals & Rewards (35) and Volunteer & In-Kind (37) live as tabs and
// sections of their host pages, so they inherit the host page's event.

export const COSMIC_EVENTS = [
  "supernova",
  "comet",
  "eclipse",
  "lunar-eclipse",
  "solar-flare",
  "nebula",
  "galaxy",
  "planetary-alignment",
  "pulsar",
  "meteor-shower",
  "aurora",
  "black-hole",
  "starfield",
];

export const COSMIC_EVENT_NONE = "none";

// Exact routes: the 40 primary pages first, then the remaining live routes.
const EXACT = {
  // 1–17: public pages
  "/": "supernova",
  "/discover": "comet",
  "/create": "solar-flare",
  "/our-story": "nebula",
  "/about": "galaxy",
  "/fundraising-partners": "planetary-alignment",
  "/plans": "pulsar",
  "/download": "meteor-shower",
  "/contact": "aurora",
  "/help": "lunar-eclipse",
  "/terms": "starfield",
  "/privacy": "starfield",
  "/health-privacy": "starfield",
  "/login": "lunar-eclipse",
  "/register": "nebula",
  "/forgot-password": "lunar-eclipse",
  "/reset-password": "lunar-eclipse",
  // 18–40: app pages (rendered inside Layout)
  "/dashboard": "galaxy",
  "/campaigns": "eclipse",
  "/following": "aurora",
  "/notifications": "meteor-shower",
  "/media-studio": "nebula",
  "/social": "meteor-shower",
  "/community": "aurora",
  "/events": "comet",
  "/finances": "pulsar",
  "/agents": "solar-flare",
  "/institutions": "galaxy",
  "/connections": "planetary-alignment",
  "/donate": "eclipse",
  "/giving": "aurora",
  "/profile": "galaxy",
  "/permissions": "starfield",
  "/subscriptions": "pulsar",
  "/fundraising-hub": "planetary-alignment",
  "/planetary-impact": "eclipse",
  "/admin": "black-hole",
  // Remaining live routes
  "/what-if": "solar-flare",
  "/missions": "solar-flare",
  "/templates": "nebula",
  "/fundraising-tips": "lunar-eclipse",
  "/hackathon": "comet",
  "/hackathon/tracker": "comet",
  "/support": "lunar-eclipse",
  "/engagement": "meteor-shower",
  "/withdrawals": "pulsar",
  "/publication": "nebula",
  "/my-blog": "nebula",
  "/mail": "aurora",
  "/inbox": "aurora",
  "/messaging": "aurora",
  "/onboarding": "nebula",
  "/delete-account": "starfield",
  "/oauth/consent": "starfield",
  "/auth/callback": "starfield",
  "/auth/mobile-callback": "starfield",
  "/ai-images": "nebula",
  "/shorts": "meteor-shower",
  "/globe": "comet",
  "/atlas": "comet",
  "/mission": "solar-flare",
  "/donors": "meteor-shower",
  "/ledger": "pulsar",
  "/connect": "planetary-alignment",
  "/devices": "starfield",
  "/ops": "black-hole",
  "/platform": "black-hole",
  "/analytics": "solar-flare",
  "/strategy": "solar-flare",
  "/communications": "aurora",
  "/admin/studio": "black-hole",
  "/admin/sponsor-inquiries": "black-hole",
  "/admin/finance": "black-hole",
  "/admin/sustainability": "eclipse",
  "/admin/audit": "black-hole",
  "/admin/deletions": "black-hole",
  "/admin/integrations": "black-hole",
  "/admin/help": "black-hole",
  "/admin/social-moderation": "black-hole",
  "/my-profile": "galaxy",
  "/blog": "meteor-shower",
  "/blogs": "meteor-shower",
  "/news": "meteor-shower",
};

const PREFIXES = [
  ["/campaign/", "eclipse"],
  ["/campaigns/", "eclipse"],
  ["/workspace/campaign/", "supernova"],
  ["/missions/", "solar-flare"],
  ["/events/", "comet"],
  ["/institutions/", "galaxy"],
  ["/community/", "aurora"],
  ["/social/post/", "meteor-shower"],
  ["/blogs/", "nebula"],
  ["/publications/", "nebula"],
  ["/help/", "lunar-eclipse"],
  ["/u/", "galaxy"],
  ["/p/", "nebula"],
  ["/oauth/callback/", "starfield"],
  ["/admin/", "black-hole"],
];

export function eventForPath(pathname) {
  if (!pathname || typeof pathname !== "string") return "starfield";
  if (pathname.startsWith("/embed/")) return COSMIC_EVENT_NONE;
  if (EXACT[pathname]) return EXACT[pathname];
  for (const [prefix, event] of PREFIXES) {
    if (pathname.startsWith(prefix)) return event;
  }
  return "starfield";
}
