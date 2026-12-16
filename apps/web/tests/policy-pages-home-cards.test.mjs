// 2026-12-14 policy pages + cosmetic + home cards slice.
// Render/route class: routes, titles, canonicals, sitemaps, inventory,
// copy facts, Our Story byline, agents-panel link gap, external-link
// targets (Bluesky intent + catalog canonical domains), home card split.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POLICY_PAGES, POLICY_OPERATOR_LINE } from "../src/lib/policyPages.mjs";
import { SAFE_REDIRECTS, canonicalUrlFor, documentTitleFor } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";
import { splitHomeCampaigns } from "../src/lib/homeCampaigns.mjs";
import { shareTargets } from "../src/lib/campaignShare.js";
import { socialComposeTargets } from "../src/lib/socialComposeTargets.mjs";
import { CONNECTION_PLATFORMS, selectedConnectionPlatform } from "../src/lib/connectionCatalog.mjs";
import { validatePublicConnectionLink } from "../src/lib/connectionLinkValidation.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const manifest = JSON.parse(read("../ci/route-acceptance.json"));
const EXPECTED = {
  "/community-guidelines": [44, "Community Guidelines"],
  "/editorial-standards": [45, "Editorial Standards"],
  "/corrections": [46, "Corrections"],
  "/ai-use-disclosure": [47, "AI Use Disclosure"],
};

test("policy routes render standalone pages with titles, canonicals, inventory", () => {
  for (const [route, [page, title]] of Object.entries(EXPECTED)) {
    assert.match(app, new RegExp(`<Route path="${route.replace(/\//g, "\\/")}" element=\\{<\\w+ \\/>\\}`), route);
    assert.ok(!(route in SAFE_REDIRECTS), route + " must not redirect");
    assert.equal(documentTitleFor(route), title + " — Interplanetary Fund", route);
    assert.equal(canonicalUrlFor(route), "https://interplanetaryfund.com" + route, route);
    assert.equal(isKnownSpaPath(route), true, route + " must not true-404");
    const row = manifest.routes.find((r) => r.route === route);
    assert.equal(row.page, page, route);
    assert.equal(row.disposition, "standalone", route);
    assert.equal(row.redirect_target, null, route);
    assert.equal(manifest.target_pages.find((p) => p.page === page).canonical_route, route, route);
  }
  const pages = read("../src/pages/PolicyPages.jsx");
  assert.match(pages, /CollapsibleSection/);
  assert.match(pages, /usePageMeta/);
  for (const name of ["CommunityGuidelines", "EditorialStandards", "Corrections", "AiUseDisclosure"]) {
    assert.ok(pages.includes(`export function ${name}`), name);
  }
});

test("policy pages are in both sitemaps, the legal hub, and the footer", () => {
  const xml = read("../public/sitemap.xml");
  const fn = read("../functions/sitemap.xml.js");
  const hub = read("../src/pages/StandaloneInfoPages.jsx");
  for (const route of Object.keys(EXPECTED)) {
    assert.ok(xml.includes("https://interplanetaryfund.com" + route + "<"), route);
    assert.ok(fn.includes(`"${route}"`), route);
    assert.ok(hub.includes(`"${route}"`), route + " in legal hub");
  }
  const footer = read("../src/components/LegalFooter.jsx");
  assert.ok(footer.includes('to="/community-guidelines"'));
  assert.ok(footer.includes('to="/ai-use-disclosure"'));
});

test("policy copy states the required facts and invents no status", () => {
  const all = POLICY_PAGES.map((p) =>
    [p.title, p.description, p.intro, ...p.sections.flatMap((s) => [s.heading, ...s.paragraphs])].join("\n"),
  ).join("\n");
  assert.match(POLICY_OPERATOR_LINE, /Michelle Rogers/);
  assert.match(POLICY_OPERATOR_LINE, /sole proprietorship in Everett, Washington/);
  assert.match(POLICY_OPERATOR_LINE, /not a nonprofit/);
  assert.match(all, /Hera is a disclosed AI/);
  assert.match(all, /human supervision/);
  assert.match(all, /not automatically tax-deductible/);
  assert.match(all, /Planets are points/);
  assert.match(all, /no cash value/);
  assert.match(all, /Featured items are labeled Featured/);
  assert.match(all, /not endorsement/);
  assert.match(all, /support@interplanetaryfund\.com/);
  assert.match(all, /no block or mute tool/);
  // No invented legal claims, certifications, or wrong founder name.
  for (const banned of [
    "Meagan Longfellow", "501(c)", "tax-exempt", "certified nonprofit",
    "licensed escrow", "FDIC", "S-corp", "guaranteed returns",
  ]) assert.ok(!all.includes(banned), banned);
  for (const page of POLICY_PAGES) {
    assert.ok(page.sections.length >= 3, page.route);
    assert.ok(page.description.length <= 170, page.route + " meta description");
  }
});

test("Our Story names Michelle Rogers as founder", () => {
  const story = read("../src/pages/OurStory.jsx");
  assert.match(story, /By (?:<span[^>]*>)?Michelle Rogers(?:<\/span>)?, founder of Interplanetary Fund/);
  assert.ok(!story.includes("Meagan Longfellow"));
});

test("agents panel bottom links have a real gap", () => {
  const panel = read("../src/components/agents/AgentSidePanel.jsx");
  assert.match(panel, /flex flex-wrap items-center gap-x-5[^"]*">\s*<Link to=\{"\/agents\?agent="/);
  assert.match(panel, /Open full workspace/);
  assert.match(panel, /Open in Messaging/);
});

test("Bluesky share intents carry encoded text within the 300-grapheme limit", () => {
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const target = shareTargets(
    { id, title: "Help & hope — 100% real", summary: "x".repeat(400) },
    "https://interplanetaryfund.com/campaign/" + id,
  ).find((item) => item.id === "bluesky");
  const intent = new URL(target.href);
  assert.equal(intent.origin + intent.pathname, "https://bsky.app/intent/compose");
  const text = intent.searchParams.get("text");
  assert.ok(text.includes("Help & hope"), "title survives encoding");
  assert.ok(text.endsWith("https://interplanetaryfund.com/campaign/" + id));
  assert.ok([...text].length <= 300, "within Bluesky limit: " + [...text].length);
  const compose = socialComposeTargets("Hello & welcome").find((t) => t.id === "bluesky");
  assert.equal(new URL(compose.href).searchParams.get("text"), "Hello & welcome");
});

test("catalog links use current canonical domains; old profile domains still validate", () => {
  assert.equal(selectedConnectionPlatform("threads").site, "https://www.threads.com");
  assert.equal(selectedConnectionPlatform("notion").site, "https://www.notion.com");
  assert.equal(selectedConnectionPlatform("bluesky").site, "https://bsky.app");
  for (const platform of CONNECTION_PLATFORMS) {
    if (!platform.site) continue;
    const url = new URL(platform.site);
    assert.equal(url.protocol, "https:", platform.id);
    assert.ok(!/localhost|example\.|\.local$/.test(url.hostname), platform.id);
  }
  // A pasted pre-move Threads profile link is still accepted.
  assert.equal(validatePublicConnectionLink("threads", "https://www.threads.net/@someone").ok, true);
  assert.equal(validatePublicConnectionLink("threads", "https://www.threads.com/@someone").ok, true);
});

test("home split: relief keeps its section, general cards never duplicate it", () => {
  const rows = [
    { id: "a", disaster_relief: true },
    { id: "b" }, { id: "c" }, { id: "a", disaster_relief: true },
    { id: "d", disaster_relief: true },
    ...Array.from({ length: 8 }, (_, i) => ({ id: "g" + i })),
  ];
  const { relief, general } = splitHomeCampaigns(rows);
  assert.deepEqual(relief.map((c) => c.id), ["a", "d"]);
  assert.deepEqual(general.map((c) => c.id), ["b", "c", "g0", "g1", "g2", "g3"]);
  assert.deepEqual(splitHomeCampaigns(null), { relief: [], general: [] });
  assert.deepEqual(splitHomeCampaigns([{ id: "x", disaster_relief: true }]).general, []);
  const home = read("../src/pages/Home.jsx");
  assert.match(home, /<HomeCampaignCards campaigns=\{generalCampaigns\} \/>/);
  const cards = read("../src/components/home/HomeCampaignCards.jsx");
  assert.match(cards, /CampaignCard/);
  assert.match(cards, /if \(!campaigns\.length\) return null/);
});
