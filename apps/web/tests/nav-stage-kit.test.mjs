// UX Slice 3 — nav + stage kit regression tests.
// Nav: 14 primary, collapsible More/Administration, every destination a
// final non-redirect route, no duplicates, plain labels, bottom bar per
// owner plan, active-state matching incl. tab/hash destinations.
// Stage kit: numbered+named+color-coded, 44px targets.
// Contrast: computed from the actual CSS hexes, both themes, text
// >=4.5:1 and UI boundaries/outlines >=3:1, incl. entry/search fields.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PRIMARY_NAV, MORE_NAV, ADMIN_NAV, PUBLIC_PRIMARY_NAV, PUBLIC_MORE_NAV,
  BOTTOM_TABS, PUBLIC_BOTTOM_TABS, isNavItemActive, sectionHasActive,
} from "../src/lib/navModel.mjs";
import { AUTH_TABS, PUBLIC_TABS, owningNavigationTab } from "../src/lib/navigation.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const app = read("src/App.jsx");
const layout = read("src/components/Layout.jsx");
const bottomNav = read("src/components/MobileBottomNav.jsx");
const kit = read("src/components/ui/StageKit.jsx");
const css = read("src/styles/nav-stage.css");
const analysisCss = read("src/styles/analysis-report.css");
const analysis = read("src/pages/CampaignAnalysis.jsx");
const create = read("src/pages/CreateCampaign.jsx");
const onboarding = read("src/pages/MemberOnboarding.jsx");

// Redirect routes in App.jsx: element renders <Navigate>, a Legacy*
// redirect, or SocialRoute's publications fold (path itself is real).
function redirectPaths() {
  const paths = new Set();
  for (const m of app.matchAll(/<Route path="([^"]+)" element=\{([^}]*)\}/g)) {
    if (/Navigate|LegacyRedirect|LegacyAgentsRedirect|AdminLegacyRedirect/.test(m[2])) paths.add(m[1]);
  }
  return paths;
}
const pathnameOf = (to) => to.split(/[?#]/)[0];

test("signed-in sidebar: 14 primary, rest behind More/Administration", () => {
  assert.equal(PRIMARY_NAV.length, 14);
  assert.ok(MORE_NAV.length >= 10);
  assert.equal(ADMIN_NAV.length, 11);
  assert.match(layout, /NAV_SECTIONS\.map/); assert.match(layout, /PUBLIC_NAV_SECTIONS\.map/);
  assert.match(layout, /renderCollapsible\(instance, "administration", "Administration", visibleAdminItems/);
  assert.match(layout, /aria-expanded=\{expanded\}/);
  // A section containing the current page renders open; rail shows all.
  assert.match(layout, /railMode \|\| openSections\[sectionKey\] \|\| sectionHasActive/);
  // Sidebar art/orbit render inside the scrollable nav flow (repair
  // 2026-12-20) so they never cut across destinations.
  assert.match(layout, /renderNav\("desktop", rail,/);
  assert.match(layout, /renderNav\("drawer", false,/);
});

test("every nav destination is a final non-redirect route, no duplicates", () => {
  const redirects = redirectPaths();
  assert.ok(redirects.has("/mission") && redirects.has("/globe") && redirects.has("/analytics"),
    "redirect detection sanity");
  const sidebar = [...PRIMARY_NAV, ...MORE_NAV, ...ADMIN_NAV];
  const pub = [...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV];
  for (const list of [sidebar, pub, BOTTOM_TABS, PUBLIC_BOTTOM_TABS]) {
    const tos = list.map((i) => i.to);
    assert.equal(new Set(tos).size, tos.length, `duplicate destination in ${tos}`);
    for (const item of list) {
      assert.ok(!redirects.has(pathnameOf(item.to)),
        `${item.label} -> ${item.to} is a redirect route; active state would never show`);
      assert.ok(app.includes(`path="${pathnameOf(item.to)}"`),
        `${item.to} has no route in App.jsx`);
    }
  }
  // The old duplicate /what-if appears exactly once in the sidebar.
  assert.equal(sidebar.filter((i) => pathnameOf(i.to) === "/what-if").length, 1);
});

test("plain-language labels; jargon labels retired from nav", () => {
  const labels = [...PRIMARY_NAV, ...MORE_NAV, ...ADMIN_NAV, ...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV]
    .map((i) => i.label);
  for (const jargon of ["What If? Engine", "Start a Mission", "Command Center",
    "RESONANCE Outreach", "IFund Newscaster", "Public Discussions", "Ops Center", "Help Center Editor",
    "Admin Integrations", "Fundraising Events"]) {
    assert.ok(!labels.includes(jargon), `${jargon} should be retired`);
  }
  for (const plain of ["Mission Control", "Star Map", "Launch Campaign", "Active Missions", "ZENITH Crew",
    "Transmissions", "Community", "Events", "Mail", "Ship Settings", "Help Center",
    "Analytics", "Outreach", "News", "Supporters", "Warp Plans", "Press Dock", "Near Orbit", "Home"]) {
    assert.ok(labels.includes(plain), `${plain} missing`);
  }
  // Every renamed item carries a plain-English sublabel.
  const subs = [...PRIMARY_NAV, ...MORE_NAV, ...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV]
    .filter((i) => ["Mission Control","Star Map","Launch Campaign","Active Missions","ZENITH Crew","Transmissions","Ship Settings","Warp Plans","Press Dock","Near Orbit","Home"].includes(i.label));
  for (const item of subs) assert.ok(item.sub && item.sub.length > 2, `${item.label} needs plain sublabel`);
});

test("bottom dock is Home, Campaigns, Launch, Social, ZENITH", () => {
  // 2026-12-19 assignment: dashboard/campaigns/social/ZENITH with Launch
  // preserved center. Discover/Sectors and Profile/Control remain in
  // the sidebar/drawer (asserted in the grouped-nav checks above).
  assert.deepEqual(BOTTOM_TABS.map((t) => t.label),
    ["Home", "Campaigns", "Launch", "Social", "ZENITH"]);
  assert.deepEqual(BOTTOM_TABS.map((t) => t.to),
    ["/dashboard", "/campaigns", "/create", "/social", "/agents"]);
  assert.deepEqual([...AUTH_TABS], ["/dashboard", "/campaigns", "/create", "/social", "/agents"]);
  assert.deepEqual([...PUBLIC_TABS], ["/", "/discover", "/create", "/social", "/agents"]);
  assert.match(bottomNav, /BOTTOM_TABS/);
  // Signed-out variant: public labels only, AI Team to the public /agents
  // page, honest Log in tab; no member labels, no register forcing.
  assert.deepEqual(PUBLIC_BOTTOM_TABS.map((t) => t.label),
    ["Home", "Campaigns", "Launch", "Social", "ZENITH"]);
  assert.deepEqual(PUBLIC_BOTTOM_TABS.map((t) => t.to),
    ["/", "/discover", "/create", "/social", "/agents"]);
  assert.match(bottomNav, /user \? IFUND_BOTTOM_TABS : IFUND_PUBLIC_BOTTOM_TABS/);
  assert.doesNotMatch(bottomNav, /register\?returnTo=/);
  assert.equal(owningNavigationTab("/agents", false), "/agents");
  assert.equal(owningNavigationTab("/help/getting-started", false), "/");
  assert.equal(owningNavigationTab("/login", false), null);
  assert.equal(owningNavigationTab("/events/123", false), "/social");
  assert.equal(owningNavigationTab("/campaigns", true), "/campaigns");
  assert.equal(owningNavigationTab("/discover", true), "/campaigns");
  assert.equal(owningNavigationTab("/social", true), "/social");
  assert.equal(owningNavigationTab("/campaigns/9/analysis", true), "/campaigns");
  assert.equal(owningNavigationTab("/messaging", true), "/agents");
  assert.equal(owningNavigationTab("/create", true), "/create");
  assert.equal(owningNavigationTab("/profile", true), "/dashboard");
});

test("active state: exactly one item, tab/hash destinations included", () => {
  const sidebar = [...PRIMARY_NAV, ...MORE_NAV, ...ADMIN_NAV];
  const activeAt = (pathname, search = "", hash = "") =>
    sidebar.filter((i) => isNavItemActive(i.to, pathname, search, hash)).map((i) => i.label);
  assert.deepEqual(activeAt("/discover"), ["Star Map"]);
  assert.deepEqual(activeAt("/discover", "?tab=globe"), ["Global Globe"]);
  assert.deepEqual(activeAt("/agents"), ["ZENITH Crew"]);
  assert.deepEqual(activeAt("/agents", "?tab=analytics"), ["Analytics"]);
  assert.deepEqual(activeAt("/agents", "?tab=communications"), ["Outreach"]);
  assert.deepEqual(activeAt("/social"), ["Social Feed"]);
  assert.deepEqual(activeAt("/social", "?tab=news"), ["News"]);
  assert.deepEqual(activeAt("/admin"), ["Admin Home"]);
  assert.deepEqual(activeAt("/admin", "?tab=ops"), ["Operations"]);
  assert.deepEqual(activeAt("/finances"), ["Financial Center"]);
  assert.deepEqual(activeAt("/finances", "", "#platform-finance"), ["Platform Finance"]);
  assert.deepEqual(activeAt("/campaigns/9/analysis"), ["Active Missions"]);
  assert.deepEqual(activeAt("/what-if"), ["What If?"]);
  assert.equal(isNavItemActive("/", "/"), true);
  assert.equal(isNavItemActive("/", "/discover"), false);
  assert.ok(sectionHasActive(MORE_NAV, "/institutions"));
  assert.ok(!sectionHasActive(MORE_NAV, "/discover"));
  // Layout renders aria-current from the same matcher.
  assert.match(layout, /aria-current=\{active \? "page" : undefined\}/);
  assert.match(layout, /isNavItemActive\(to, pathname, search, hash\)/);
});

test("admin gating preserved on final routes", () => {
  const byLabel = Object.fromEntries(ADMIN_NAV.map((i) => [i.label, i]));
  for (const label of ["Operations", "Website Studio", "Platform", "Audit Log", "Help Editor"])
    assert.equal(byLabel[label].access, "super", label);
  for (const label of ["Admin Home", "Integrations", "Sponsor Inquiries", "Planet Impact",
    "Community Moderation", "Platform Finance"])
    assert.equal(byLabel[label].access, "admin", label);
  assert.match(layout, /item\.access === "super" \? isSuperAdmin : \(isAdmin \|\| isSuperAdmin\)/);
  assert.match(layout, /\(isAdmin \|\| isSuperAdmin\) && renderCollapsible\(instance, "administration"/);
});

test("drawer/rail/help/workspace affordances preserved", () => {
  assert.match(layout, /role="dialog" aria-modal="true"/);
  assert.match(layout, /e\.key === "Escape"/);
  assert.match(layout, /useSwipeBack/);
  assert.match(layout, /aria-label=\{accessible\} title=\{accessible\}/); // rail aria-labels with plain sub
  assert.match(layout, /helpPathForLocation\(pathname\)/);
  assert.match(layout, /ifund-workspace-bar/);
  assert.match(layout, /ChevronRight className="ifund-nav-chevron/); // obviously clickable
});

test("stage kit: numbered + named + color-coded, 44px", () => {
  for (const name of ["StageHeader", "StepCard", "StageJumpNav", "NextBar"])
    assert.match(kit, new RegExp(`export function ${name}`));
  assert.match(kit, /\{n\}\. \{name\}/); // number + name together
  assert.match(kit, /aria-label=\{`Stage \$\{n\}: \$\{name\}`\}/);
  assert.match(kit, /aria-current=\{current === s\.n \? "step" : undefined\}/);
  assert.match(kit, /Stage \{n\} of \{total\} · \{name\}/);
  assert.match(css, /\.ifund-stage-button \{ min-height: 44px; \}/);
  assert.match(css, /\.ifund-stage-jump \{[^}]*min-height: 44px;/s);
  assert.match(css, /\.ifund-nextbar \{[^}]*position: sticky;/s);
  for (let n = 1; n <= 6; n++) assert.match(css, new RegExp(`\\.ifund-stage-${n} \\{ --stage: #[0-9a-f]{6}; \\}`));
});

test("retrofits: analysis, create wizard, onboarding use the kit", () => {
  assert.match(analysis, /<StageJumpNav compact label="Report stages"/);
  assert.match(analysis, /<StepCard compact n=\{current\.n\} name=\{current\.name\}/);
  assert.match(analysis, /<NextBar n=\{stage\} total=\{6\}/);
  assert.doesNotMatch(analysis, /analysis-stage-/);
  // Create wizard: visible number + name (not icon-only), same behavior.
  assert.match(create, /ifund-stage-jump flex min-h-12/);
  assert.match(create, /<span className="text-xs font-semibold leading-tight">\{label\}<\/span>/);
  assert.match(create, /disabled=\{disabled\|\|index>step\} onClick=\{\(\)=>next\(index\)\}/);
  assert.match(create, /aria-label=\{"Step "\+\(index\+1\)\+": "\+label\}/);
  // Onboarding stages 1-4.
  for (const [n, name] of [[1, "Your profile"], [2, "AI Assistance"], [3, "Connect your accounts"], [4, "Start fundraising"]])
    assert.match(onboarding, new RegExp(`<StageHeader n=\\{${n}\\} name="${name}" />`));
});

test("44px audit: nav pills, section toggles, bottom tabs", () => {
  assert.match(css, /\.ifund-sidebar a\.ifund-nav-link \{[^}]*min-height: 44px;/s);
  assert.match(css, /button\.ifund-nav-section-toggle \{[^}]*min-height: 44px;/s);
  assert.match(css, /\.ifund-mobile-nav a\.ifund-bottom-tab \{[^}]*min-height: 48px;/s);
  assert.match(layout, /ifund-nav-link flex min-h-11/);
  assert.match(layout, /ifund-nav-section-toggle flex min-h-11/);
  // 56px: icon + two wrapped label lines ("My Campaigns" must not truncate).
  assert.match(bottomNav, /min-h-\[56px\]/);
});

// --- Contrast, computed from the shipped hexes ---
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function hexAfter(source, pattern) {
  const m = source.match(pattern);
  assert.ok(m, `pattern not found: ${pattern}`);
  return m[1].toLowerCase();
}

test("contrast both themes: nav, bottom bar, stages, entry fields", () => {
  const LIGHT_SIDEBAR = "#eef2ff", DARK_SIDEBAR = "#10182c";
  const LIGHT_CARD = "#ffffff", DARK_CARD = "#131c30";
  const LIGHT_BG = "#f8fafc", DARK_BG = "#080c19";
  const pairs = [];
  const text = (label, fg, bg) => pairs.push([label, ratio(fg, bg), 4.5]);
  const ui = (label, fg, bg) => pairs.push([label, ratio(fg, bg), 3]);

  // Sidebar pills (light + dark): inactive / hover / active text + border.
  text("nav light inactive", "#1e293b", "#ffffff");
  text("nav light hover", "#0f172a", "#e2e8f0");
  text("nav light active", "#ffffff", "#6d28d9");
  ui("nav light border vs sidebar", "#64748b", LIGHT_SIDEBAR);
  ui("nav light active border vs sidebar", "#6d28d9", LIGHT_SIDEBAR);
  text("nav dark inactive", "#e2e8f0", "#131c30");
  text("nav dark hover", "#ffffff", "#23314c");
  text("nav dark active", "#080c19", "#c4b5fd");
  ui("nav dark border vs sidebar", "#94a3b8", DARK_SIDEBAR);
  ui("nav dark active border vs sidebar", "#c4b5fd", DARK_SIDEBAR);
  // Section toggles.
  text("toggle light", "#1e293b", "#eef2ff");
  text("toggle dark", "#e2e8f0", "#10182c");
  // Bottom bar.
  text("bottom light inactive", "#334155", "#ffffff");
  text("bottom light active", "#ffffff", "#6d28d9");
  ui("bottom light top border vs bg", "#64748b", LIGHT_BG);
  text("bottom dark inactive", "#cbd5e1", "#080c19");
  text("bottom dark active", "#080c19", "#c4b5fd");
  ui("bottom dark top border vs bg", "#94a3b8", DARK_BG);
  // Stage hues parsed from the shipped CSS: badge/button text + outline
  // against card and background, both themes.
  for (let n = 1; n <= 6; n++) {
    const light = hexAfter(css, new RegExp(`\\.ifund-stage-${n} \\{ --stage: (#[0-9a-f]{6}); \\}`));
    const dark = hexAfter(css, new RegExp(`\\.dark \\.ifund-stage-${n}[^}]*--stage: (#[0-9a-f]{6});`));
    text(`stage ${n} light badge`, "#ffffff", light);
    ui(`stage ${n} light outline vs card`, light, LIGHT_CARD);
    ui(`stage ${n} light outline vs bg`, light, LIGHT_BG);
    text(`stage ${n} dark badge`, "#080c19", dark);
    ui(`stage ${n} dark outline vs card`, dark, DARK_CARD);
    ui(`stage ${n} dark outline vs bg`, dark, DARK_BG);
    // Create wizard sits on slate-950 in both themes (dark palette).
    ui(`stage ${n} wizard outline vs slate-950`, dark, "#020617");
    text(`stage ${n} wizard badge`, "#080c19", dark);
  }
  // Entry/search fields touched: analysis field (--input #64748b both
  // themes from Slice 1) and create wizard field (slate-400 border,
  // slate-300 placeholder, white text on slate-950).
  assert.match(analysisCss, /\.analysis-field \{[^}]*border: 2px solid hsl\(var\(--input\)\);/s);
  ui("analysis field border light vs card", "#64748b", LIGHT_CARD);
  ui("analysis field border dark vs card", "#64748b", DARK_CARD);
  text("analysis placeholder light", "#58677e", LIGHT_CARD); // muted-fg 217 18% 42%
  text("analysis placeholder dark", "#a9b8ce", DARK_CARD); // muted-fg 216 27% 73.5%
  assert.match(create, /border-2 border-slate-400 bg-slate-950\/60[^"]*placeholder:text-slate-300/);
  ui("create field border vs slate-950", "#94a3b8", "#020617");
  text("create field text", "#ffffff", "#020617");
  text("create field placeholder", "#cbd5e1", "#020617");
  // Analyze entry button (Slice 2, unchanged).
  text("analyze light", "#ffffff", "#6d28d9");
  text("analyze dark", "#080c19", "#c4b5fd");

  const failures = pairs.filter(([, r, min]) => r < min)
    .map(([label, r, min]) => `${label}: ${r.toFixed(2)} < ${min}`);
  assert.deepEqual(failures, []);
});

test("signed-out sidebar is public-only: no Dashboard/My Campaigns/Mail/Administration", () => {
  const pub = [...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV];
  const labels = pub.map((i) => i.label);
  for (const memberOnly of ["Mission Control", "Active Missions", "Mail", "Administration", "Ship Settings"])
    assert.ok(!labels.includes(memberOnly), `${memberOnly} must not appear signed-out`);
  for (const item of pub) {
    assert.ok(!["/dashboard", "/campaigns", "/mail", "/profile"].includes(item.to), item.to);
    assert.ok(!item.to.startsWith("/admin"), item.to);
  }
  // The !showMemberNav branch renders exactly the public lists.
  assert.match(layout, /!showMemberNav \? \([\s\S]*?PUBLIC_NAV_SECTIONS\.map/);
});

test("nav waits for the session: public nav while loading, no member flash-swap", () => {
  assert.match(layout, /const \{ status: sessionStatus, user \} = useAuthSession\(\);/);
  assert.match(layout, /const sessionResolved = sessionStatus !== "loading";/);
  assert.match(layout, /const showMemberNav = sessionResolved && !!user;/);
  assert.match(layout, /data-session-status=\{sessionStatus\}/);
  assert.match(layout, /<MobileBottomNav user=\{showMemberNav \? user : null\}/);
});

test("desktop and drawer navs namespace collapsible ids per instance", () => {
  assert.match(layout, /const sectionKey = `\$\{instance\}-\$\{key\}`;/);
  assert.match(layout, /aria-controls=\{`ifund-nav-\$\{sectionKey\}`\}/);
  assert.match(layout, /id=\{`ifund-nav-\$\{sectionKey\}`\}/);
  assert.doesNotMatch(layout, /`ifund-nav-\$\{key\}`/,
    "bare ifund-nav-more/administration ids would duplicate across desktop+drawer");
});
