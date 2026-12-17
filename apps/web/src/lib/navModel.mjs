// UX Slice 3 — navigation model (pure, node:test-importable).
//
// Rules enforced by tests/nav-stage-kit.test.mjs:
// - Every `to` is a FINAL route (never a redirect route from App.jsx), so
//   the active state can actually show on the page the user lands on.
//   Tab destinations use the final pathname + ?tab= (e.g. Analytics is
//   /agents?tab=analytics, not the legacy /analytics redirect).
// - No destination appears twice (the old duplicate /what-if is gone).
// - Signed-in primary list is 14 items; the rest live behind the
//   collapsible "More" and "Administration" section headers.
// - Labels are plain language and match the destination page title/H1.
// Legacy redirect routes stay in App.jsx for saved links; they are simply
// no longer nav destinations. No route is deleted by this slice.

export const PRIMARY_NAV = Object.freeze([
  { to: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { to: "/discover", label: "Discover", icon: "compass" },
  { to: "/create", label: "New Campaign", icon: "plus" },
  { to: "/campaigns", label: "My Campaigns", icon: "folder" },
  { to: "/missions", label: "My Missions", icon: "orbit" },
  { to: "/what-if", label: "What If?", icon: "sparkles" },
  { to: "/agents", label: "AI Team", icon: "bot" },
  { to: "/messaging", label: "Messaging", icon: "message" },
  { to: "/media-studio", label: "Media Studio", icon: "media" },
  { to: "/community", label: "Community", icon: "users" },
  { to: "/events", label: "Events", icon: "calendar" },
  { to: "/mail", label: "Mail", icon: "mail" },
  { to: "/profile", label: "My Profile", icon: "user" },
  { to: "/help", label: "Help Center", icon: "help" },
]);

export const MORE_NAV = Object.freeze([
  { to: "/fund-your-mission", label: "Fund Your Mission", icon: "heart-handshake" },
  { to: "/institutions", label: "Grants & Opportunities", icon: "building" },
  { to: "/agents?tab=analytics", label: "Analytics", icon: "chart" },
  { to: "/agents?tab=communications", label: "Outreach", icon: "radio" },
  { to: "/social", label: "Social Feed", icon: "radio" },
  { to: "/social?tab=news", label: "News", icon: "news" },
  { to: "/discover?tab=globe", label: "Global Globe", icon: "globe" },
  { to: "/planetary-impact", label: "Planetary Impact", icon: "leaf" },
  { to: "/engagement", label: "Supporters", icon: "users" },
  { to: "/finances", label: "Financial Center", icon: "wallet" },
  { to: "/withdrawals", label: "Withdrawals", icon: "wallet" },
  { to: "/following", label: "Following", icon: "heart" },
  { to: "/my-blog", label: "My Blog", icon: "book" },
  { to: "/connections", label: "Connections", icon: "link" },
  { to: "/plans", label: "Plans", icon: "card" },
  { to: "/fundraising-tips", label: "Fundraising Guide", icon: "book" },
]);

// access: "admin" = admin or super-admin; "super" = super-admin only.
// Mirrors the previous Layout gating exactly, retargeted to final routes.
export const ADMIN_NAV = Object.freeze([
  { to: "/admin", label: "Admin Home", icon: "dashboard", access: "admin" },
  { to: "/admin?tab=ops", label: "Operations", icon: "satellite", access: "super" },
  { to: "/admin?tab=studio", label: "Website Studio", icon: "sparkles", access: "super" },
  { to: "/admin?tab=platform", label: "Platform", icon: "server", access: "super" },
  { to: "/admin?tab=integrations", label: "Integrations", icon: "plug", access: "admin" },
  { to: "/admin?tab=sponsor-inquiries", label: "Sponsor Inquiries", icon: "building", access: "admin" },
  { to: "/admin?tab=audit", label: "Audit Log", icon: "server", access: "super" },
  { to: "/admin?tab=sustainability", label: "Planet Impact", icon: "leaf", access: "admin" },
  { to: "/admin?tab=social-moderation", label: "Community Moderation", icon: "radio", access: "admin" },
  { to: "/finances#platform-finance", label: "Platform Finance", icon: "wallet", access: "admin" },
  { to: "/admin?tab=help", label: "Help Editor", icon: "book", access: "super" },
]);

export const PUBLIC_PRIMARY_NAV = Object.freeze([
  { to: "/", label: "Home", icon: "house" },
  { to: "/discover", label: "Discover", icon: "compass" },
  { to: "/create", label: "New Campaign", icon: "plus" },
  { to: "/fund-your-mission", label: "Fund Your Mission", icon: "heart-handshake" },
  { to: "/events", label: "Events", icon: "calendar" },
  { to: "/community", label: "Community", icon: "users" },
  { to: "/social", label: "Social Feed", icon: "radio" },
  { to: "/help", label: "Help Center", icon: "help" },
]);

export const PUBLIC_MORE_NAV = Object.freeze([
  { to: "/discover?tab=globe", label: "Global Globe", icon: "globe" },
  { to: "/planetary-impact", label: "Planetary Impact", icon: "leaf" },
  { to: "/social?tab=news", label: "News", icon: "news" },
  { to: "/fundraising-tips", label: "Fundraising Guide", icon: "book" },
]);

// Bottom bar (owner plan): Discover, Create, My Campaigns, AI Team, Profile.
export const BOTTOM_TABS = Object.freeze([
  { to: "/discover", label: "Discover", icon: "compass" },
  { to: "/create", label: "Create", icon: "plus" },
  { to: "/campaigns", label: "My Campaigns", icon: "folder" },
  { to: "/agents", label: "AI Team", icon: "bot" },
  { to: "/profile", label: "Profile", icon: "user" },
]);

// Signed-out bottom bar: public labels only. AI Team goes to the public
// /agents page (never forced through register), Help is public, and the
// account slot is an honest "Log in". No member labels (My Campaigns /
// Profile) are shown to visitors.
export const PUBLIC_BOTTOM_TABS = Object.freeze([
  { to: "/discover", label: "Discover", icon: "compass" },
  { to: "/create", label: "Create", icon: "plus" },
  { to: "/agents", label: "AI Team", icon: "bot" },
  { to: "/help", label: "Help", icon: "help" },
  { to: "/login", label: "Log in", icon: "user" },
]);

export const ALL_NAV_ITEMS = Object.freeze([
  ...PRIMARY_NAV, ...MORE_NAV, ...ADMIN_NAV,
  ...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV, ...BOTTOM_TABS, ...PUBLIC_BOTTOM_TABS,
]);

function parseTo(to) {
  const [beforeHash, hash = ""] = String(to).split("#");
  const [pathname, search = ""] = beforeHash.split("?");
  return { pathname: pathname || "/", params: new URLSearchParams(search), hash };
}

// Active-state matching that understands tab/hash destinations:
// - "/agents?tab=analytics" is active only on that tab.
// - Plain "/agents" is active on the overview (no tab / tab=overview),
//   NOT while a sibling tab destination is the current one, so exactly
//   one nav item is ever highlighted.
// - Plain items also match nested paths ("/campaigns/123/analysis"
//   keeps "My Campaigns" lit), except "/" which is exact-only.
// - Hash destinations ("/finances#platform-finance") need the hash.
export function isNavItemActive(to, pathname, search = "", hash = "") {
  const target = parseTo(to);
  const path = pathname || "/";
  if (target.hash) return path === target.pathname && hash === `#${target.hash}`;
  const currentParams = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const targetTab = target.params.get("tab");
  if (targetTab) return path === target.pathname && currentParams.get("tab") === targetTab;
  if (path === target.pathname) {
    // The admin Platform Finance hash destination owns this hash; the
    // plain Financial Center item must not light up alongside it.
    if (target.pathname === "/finances" && hash === "#platform-finance") return false;
    const tab = currentParams.get("tab");
    return !tab || tab === "overview" || tab === "discover" || tab === "posts";
  }
  if (target.pathname === "/") return false;
  return path.startsWith(`${target.pathname}/`);
}

export function sectionHasActive(items, pathname, search = "", hash = "") {
  return items.some((item) => isNavItemActive(item.to, pathname, search, hash));
}

// Desktop workspace-bar kicker. Auth-aware: "Your workspace" is member
// copy, so it requires a resolved member session (Layout's
// showMemberNav). Signed-out visitors and unresolved sessions — which
// render the public nav — get "Explore" on non-admin routes instead of
// being told a public page is their workspace.
export function workspaceSection(pathname, showMemberNav) {
  const path = pathname || "/";
  if (path.startsWith("/admin/")) return "Administration";
  if (["/discover", "/campaign", "/community", "/help"].some((v) => path.startsWith(v))) return "Explore";
  return showMemberNav ? "Your workspace" : "Explore";
}
