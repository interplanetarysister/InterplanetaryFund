import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { SAFE_REDIRECTS, canonicalUrlFor, documentTitleFor } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";

// 2026-12-12: the exactly-40-page cap is removed. The inventory is a floor
// (core pages 1-40), standalone pages 41+ are allowed, duplicates are not.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const manifest = JSON.parse(read("../ci/route-acceptance.json"));

test("standalone pages 41+ exist with routes, titles, canonicals, inventory", () => {
  const expected = {
    "/legal": [41, "Legal — Interplanetary Fund"],
    "/faq": [42, "Frequently Asked Questions — Interplanetary Fund"],
    "/support/new": [43, "New Support Request — Interplanetary Fund"],
    "/volunteer": [37, "Volunteer — Interplanetary Fund"],
  };
  for (const [route, [page, title]] of Object.entries(expected)) {
    assert.match(app, new RegExp(`<Route path="${route.replace(/\//g, "\\/")}"`), route);
    assert.equal(documentTitleFor(route), title, route);
    assert.equal(canonicalUrlFor(route), "https://interplanetaryfund.com" + route, route);
    assert.equal(isKnownSpaPath(route), true, route + " must not 404");
    assert.ok(!(route in SAFE_REDIRECTS), route + " is standalone, not a redirect");
    const row = manifest.routes.find((r) => r.route === route);
    assert.equal(row.page, page, route);
    assert.equal(row.disposition, "standalone", route);
    assert.equal(row.redirect_target, null, route);
    const target = manifest.target_pages.find((p) => p.page === page);
    assert.equal(target.canonical_route, route, route);
  }
  assert.match(app, /<Route path="\/support\/new" element=\{<MemberAccess><SupportTickets \/><\/MemberAccess>\}/);
});

test("public standalone pages are in both sitemaps; member page is not", () => {
  const xml = read("../public/sitemap.xml");
  const fn = read("../functions/sitemap.xml.js");
  for (const route of ["/legal", "/faq", "/volunteer"]) {
    assert.ok(xml.includes("https://interplanetaryfund.com" + route + "<"), route);
    assert.ok(fn.includes(`"${route}"`), route);
  }
  assert.ok(!xml.includes("/support/new") && !fn.includes("/support/new"));
});

test("pure aliases keep redirects; policy pages are standalone since 2026-12-14", () => {
  for (const [from, to] of Object.entries({
    "/pricing": "/plans", "/partners": "/fundraising-partners",
    "/impact": "/planetary-impact", "/signup": "/register",
    "/messages": "/messaging", "/donations": "/finances#giving-receipts",
    "/billing": "/subscriptions", "/stories": "/social?tab=stories",
  })) assert.equal(SAFE_REDIRECTS[from], to, from);
  for (const route of ["/community-guidelines", "/editorial-standards", "/corrections", "/ai-use-disclosure"]) {
    assert.ok(!(route in SAFE_REDIRECTS), route + " is a standalone policy page, not a redirect");
    assert.ok(app.includes(`path="${route}"`), route);
    assert.equal(isKnownSpaPath(route), true, route);
  }
});

test("new page copy is reused, plans show verified entitlements", () => {
  const pages = read("../src/pages/StandaloneInfoPages.jsx");
  assert.match(pages, /helpArticles/);
  assert.match(pages, /Only the published, current legal documents control your rights/);
  assert.match(pages, /not affiliated with these directories/);
  const plans = read("../src/pages/PublicSubscriptionPlans.jsx");
  const subs = read("../src/pages/Subscriptions.jsx");
  for (const line of ["50 AI creations a month", "Unlimited agent questions"]) {
    assert.ok(plans.includes(line) && subs.includes(line), line);
  }
});

// Gate fixture: 41 pages passes, a duplicate page number/name still fails.
const gate = read("../ci/verify-route-readiness.mjs");
function evaluate(targetPages) {
  const ws = mkdtempSync(join(tmpdir(), "ifund-no40-"));
  try {
    mkdirSync(join(ws, "ci")); mkdirSync(join(ws, "src", "components"), { recursive: true });
    writeFileSync(join(ws, "ci", "verify-route-readiness.mjs"), gate);
    writeFileSync(join(ws, "src", "App.jsx"),
      'const STANDALONE_COMING_SOON = [];\nconst LAYOUT_COMING_SOON = [];\n<Route path="/" element={<Home />} />');
    writeFileSync(join(ws, "src", "components", "Layout.jsx"), "const nav = [];");
    writeFileSync(join(ws, "ci", "route-acceptance.json"), JSON.stringify({
      schema_version: 2,
      routes: [{ route: "/", role: "public", component: "Home", source_status: "source_ready",
        source_evidence: "src/App.jsx", behavior_evidence: "tests/x", backend_evidence: "",
        owner: "frontend", page: 41, disposition: "standalone", redirect_target: null }],
      target_pages: targetPages,
    }));
    return spawnSync(process.execPath, [join(ws, "ci", "verify-route-readiness.mjs")],
      { encoding: "utf8", timeout: 5000 });
  } finally { rmSync(ws, { recursive: true, force: true }); }
}
const fixturePages = (count) => Array.from({ length: count }, (_, i) => ({
  page: i + 1, name: "Fixture page " + (i + 1), canonical_route: "/",
  canonical_tab: "fixture-tab-" + (i + 1), tab_param: "tab", role: "public",
  source_files: ["src/App.jsx"],
  tabs: [{ id: "fixture-tab-" + (i + 1), source_status: "source_ready",
    source_evidence: "src/App.jsx", behavior_evidence: "tests/x", backend_evidence: "" }],
}));

test("route gate: page 41 allowed, duplicates and missing core rejected", () => {
  assert.equal(evaluate(fixturePages(41)).status, 0, "41 pages must pass");
  const dup = fixturePages(41); dup[40] = { ...dup[40], page: 40 };
  const dupResult = evaluate(dup);
  assert.notEqual(dupResult.status, 0);
  assert.match(dupResult.stderr, /Duplicate or invalid page target entry/);
  const dupName = fixturePages(41); dupName[40] = { ...dupName[40], name: dupName[0].name };
  assert.match(evaluate(dupName).stderr, /Duplicate page target name/);
  assert.match(evaluate(fixturePages(39)).stderr, /expected at least 40/);
});
