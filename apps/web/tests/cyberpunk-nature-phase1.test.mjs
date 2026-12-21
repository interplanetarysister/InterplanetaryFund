// Cyberpunk-nature Phase 1 contract: tokens, Mission Control wrapper,
// Eclipse Deck landing, renames with plain sublabels. Routes unchanged;
// real data wiring only (search, Transmissions count, Your Orbit).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAV_SECTIONS, PUBLIC_NAV_SECTIONS, PRIMARY_NAV, MORE_NAV,
  PUBLIC_PRIMARY_NAV, PUBLIC_MORE_NAV, BOTTOM_TABS, PUBLIC_BOTTOM_TABS,
  sectionItems, workspaceSection } from "../src/lib/navModel.mjs";
import { PAGE_TITLES } from "../src/lib/pageMeta.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = read("src/components/Layout.jsx");
const home = read("src/pages/Home.jsx");
const indexCss = read("src/index.css");
const cosmic = read("src/styles/ifund-next-cosmic.css");
const navStage = read("src/styles/nav-stage.css");

test("A1/A2 tokens: reconciled palette, warmth, copper, SG+Inter, tabular", () => {
  for (const hex of ["#080C19", "#040711", "#72E8F3", "#67E8F9", "#A48BFF", "#A78BFA",
    "#45D9A8", "#34D399", "#E77AC4", "#E879C6", "#FBBF24", "#E0653A"])
    assert.ok(indexCss.includes(hex), hex);
  assert.match(indexCss, /--font-heading: 'Space Grotesk', 'Inter'/);
  assert.match(indexCss, /--font-body: 'Inter'/);
  assert.doesNotMatch(indexCss, /--font-hero: 'Orbital Display'/);
  assert.match(cosmic, /font-variant-numeric: tabular-nums/);
});

test("A3-A5 glass, 44px, reduced motion, motif layer", () => {
  assert.match(cosmic, /\.ifund-motif::before/);
  assert.match(cosmic, /prefers-reduced-motion: reduce/);
  assert.match(layout, /min-h-11/);
  assert.match(navStage, /\.ifund-desktop-sidebar \{ width: var\(--ifund-sidebar-wide, 250px\); \}/);
  assert.match(navStage, /\.ifund-desktop-sidebar\.ifund-rail \{ width: var\(--ifund-sidebar-compact, 74px\); \}/);
  assert.match(navStage, /env\(safe-area-inset-bottom\)/);
});

test("B wrapper: 68px command bar, real search/NEXUS/Transmissions/Orbit", () => {
  assert.match(cosmic, /\.ifund-command-bar \{ min-height: 68px; height: 68px;/);
  assert.match(layout, /Search missions…/);
  assert.match(layout, /\/discover\?q=\$\{encodeURIComponent\(q\)\}/);
  assert.match(layout, /e\.key\.toLowerCase\(\) === "k"/);
  assert.match(layout, /loadNotifications\(authClient\(\)\)/);
  assert.match(layout, /Transmissions — notifications/);
  assert.match(layout, /getPlanetWallet\(\)/);
  assert.match(layout, /\/api\/payments\/subscriptions\/status/);
  assert.match(layout, /Your Orbit/);
  assert.match(layout, /points only, never cash/);
  assert.match(layout, /Sign in to see your planets and plan/);
  assert.match(layout, /ifund-open-agent/);
  assert.match(layout, /Launch Campaign — create a campaign/);
  // No fake counts/activity.
  assert.doesNotMatch(layout, /unreadTransmissions = \d|setInterval/);
});

test("B/G sections cover every item exactly once, routes unchanged", () => {
  const all = [...PRIMARY_NAV, ...MORE_NAV];
  const grouped = NAV_SECTIONS.flatMap((s) => sectionItems(s, all).map((i) => i.to));
  assert.equal(grouped.length, all.length);
  assert.equal(new Set(grouped).size, all.length);
  assert.deepEqual(NAV_SECTIONS.map((s) => s.label), ["Missions", "Crew", "Station"]);
  const pub = [...PUBLIC_PRIMARY_NAV, ...PUBLIC_MORE_NAV];
  const pg = PUBLIC_NAV_SECTIONS.flatMap((s) => sectionItems(s, pub).map((i) => i.to));
  assert.equal(pg.length, pub.length);
  assert.equal(workspaceSection("/dashboard", true), "Mission Control");
  assert.deepEqual(BOTTOM_TABS.map((t) => t.label), ["Home", "Campaigns", "Launch", "Social", "NEXUS"]);
  assert.deepEqual(PUBLIC_BOTTOM_TABS.map((t) => t.to), ["/", "/discover", "/create", "/social", "/agents"]);
  for (const t of [...BOTTOM_TABS, ...PUBLIC_BOTTOM_TABS]) assert.ok(t.sub, t.label);
});

test("G titles renamed, routes same", () => {
  assert.equal(PAGE_TITLES["/dashboard"], "Mission Control");
  assert.equal(PAGE_TITLES["/discover"], "Star Map");
  assert.equal(PAGE_TITLES["/create"], "Launch Campaign");
  assert.equal(PAGE_TITLES["/campaigns"], "Active Missions");
  assert.equal(PAGE_TITLES["/plans"], "Warp Plans");
  assert.equal(PAGE_TITLES["/profile"], "Ship Settings");
  assert.equal(PAGE_TITLES["/notifications"], "Transmissions");
  assert.equal(PAGE_TITLES["/media-kit"], "Press Dock");
  assert.equal(PAGE_TITLES["/following"], "Near Orbit");
});

test("C landing: eclipse, centered prompt, no recommended prompt options, no deck label, real flow, truthful stats", () => {
  assert.match(home, /ifund-eclipse-deck/);
  assert.match(home, /ifund-eclipse/);
  assert.match(cosmic, /\.ifund-eclipse::before/);
  assert.doesNotMatch(home, /Eclipse Deck|Flight Deck/);
  assert.doesNotMatch(home, /examples=\{/);
  assert.match(home, /navigate\("\/create\?manual=1", \{ state: \{ prompt, source: "home-what-if" \} \}\)/);
  assert.match(home, /active missions in orbit right now/);
  assert.match(home, /homeCampaigns\.length > 0/);
  assert.match(home, /Eclipse artwork generated in-browser with CSS/);
  assert.match(home, /Missions in Orbit/);
  assert.match(home, /Star Map — explore campaigns/);
  assert.match(home, /\/walkthrough/);
  assert.match(home, /\/register/);
  assert.match(home, /\/download/);
  assert.doesNotMatch(home, /CosmicEventBackground event="supernova"[\s\S]*ifund-eclipse/);
});
