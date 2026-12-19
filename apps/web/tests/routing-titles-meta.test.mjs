import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BRAND_TITLE,
  SAFE_REDIRECTS,
  articleMeta,
  campaignMeta,
  canonicalUrlFor,
  documentTitleFor,
  eventMeta,
  mergeRedirectTarget,
  pageTitle,
  profileMeta,
} from "../src/lib/pageMeta.mjs";
import { isAssetLikePath, isKnownSpaPath, onRequest } from "../functions/[[path]].js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

/* B1/B2 (2026-12-12): routing/404/redirects + titles/meta/OG. */

test("safe legacy redirects are routed in App.jsx to live destinations", () => {
  const declared = new Set(
    [...app.matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path),
  );
  for (const [from, to] of Object.entries(SAFE_REDIRECTS)) {
    assert.ok(declared.has(from), `${from} has a route`);
    assert.match(
      app,
      new RegExp(`<Route path="${from.replace(/\//g, "\\/")}" element=\\{<LegacyRedirect to="${to.replace(/[/?#]/g, "\\$&")}"`),
      `${from} redirects to ${to}`,
    );
    const destPath = to.split(/[?#]/)[0];
    assert.ok(declared.has(destPath), `${to} destination is a live route`);
  }
  // Content-decision routes are not guessed.
  for (const absent of ["/volunteer", "/editorial-standards", "/corrections", "/ai-use-disclosure", "/community-guidelines", "/corrections-policy"]) {
    assert.ok(!(absent in SAFE_REDIRECTS), `${absent} is not redirected without owner content`);
  }
});

test("redirect merge preserves incoming params, destination wins", () => {
  assert.equal(mergeRedirectTarget("/register", "?returnTo=%2Fcreate", ""), "/register?returnTo=%2Fcreate");
  assert.equal(mergeRedirectTarget("/social?tab=stories", "?tab=news&x=1", ""), "/social?tab=stories&x=1");
  assert.equal(mergeRedirectTarget("/finances#giving-receipts", "", "#other"), "/finances#giving-receipts");
  assert.equal(mergeRedirectTarget("/help?tab=tickets", "?q=fees", ""), "/help?tab=tickets&q=fees");
});

test("per-tab titles for Agents, Social, Discover, Admin, Help, Settings", () => {
  assert.equal(pageTitle("/agents", "?tab=strategy"), "Agents — Strategy");
  assert.equal(pageTitle("/agents", "?tab=bogus"), "Agents — Analysis & Recommendations");
  assert.equal(pageTitle("/social", "?tab=stories"), "Stories & Blogs");
  assert.equal(pageTitle("/social", "?tab=news"), "IFund Newscaster");
  assert.equal(pageTitle("/social", "?tab=shorts"), "Orbit Shorts");
  assert.equal(pageTitle("/discover", "?tab=globe"), "Global Globe");
  assert.equal(pageTitle("/admin", "?tab=audit"), "Administration — Audit Log");
  assert.equal(pageTitle("/help", "?tab=tickets"), "Help Center — Support Tickets");
  assert.equal(pageTitle("/permissions", "?section=devices"), "Settings — Devices");
  assert.equal(pageTitle("/permissions"), "Settings — Permissions");
  assert.equal(pageTitle("/media-studio", "?tab=audio"), "Media Studio — Audio");
});

test("stale-title fix: Home and brand fallback reset, unknown stays brand", () => {
  assert.equal(documentTitleFor("/"), BRAND_TITLE);
  assert.equal(documentTitleFor("/discover"), "Star Map — Interplanetary Fund");
  assert.equal(documentTitleFor("/agents", "?tab=analytics"), "Agents — Analytics — Interplanetary Fund");
  // Unknown routes keep the brand title until PageNotFound overrides it.
  assert.equal(documentTitleFor("/no-such-page"), BRAND_TITLE);
  assert.match(read("../src/lib/PageNotFound.jsx"), /title: "Page not found"/);
  assert.match(app, /<RouteTitle \/>/, "central title component is mounted");
});

test("canonical URLs consolidate trailing slash and tracking params", () => {
  assert.equal(canonicalUrlFor("/discover/"), "https://interplanetaryfund.com/discover");
  assert.equal(canonicalUrlFor("/social", "?tab=stories&utm_source=x"), "https://interplanetaryfund.com/social?tab=stories");
  assert.equal(canonicalUrlFor("/campaign/abc", "?ref=x"), "https://interplanetaryfund.com/campaign/abc");
  assert.equal(canonicalUrlFor("/"), "https://interplanetaryfund.com/");
});

test("campaign meta uses the real campaign name, summary, cover and canonical", () => {
  const meta = campaignMeta({
    id: "123e4567-e89b-12d3-a456-426614174000",
    title: "Save the <Library>",
    summary: "Help keep the doors open.",
    cover_image_url: "https://cdn.example.org/cover.jpg",
  });
  assert.equal(meta.title, "Save the <Library>");
  assert.equal(meta.url, "https://interplanetaryfund.com/campaign/123e4567-e89b-12d3-a456-426614174000");
  assert.equal(meta.image, "https://cdn.example.org/cover.jpg");
  assert.equal(meta.jsonLd["@type"], "WebPage");
  assert.equal(campaignMeta({ id: "x", title: "" }), null, "no title, no fabricated meta");
  assert.equal(
    campaignMeta({ id: "123e4567-e89b-12d3-a456-426614174000", title: "T", cover_image_url: "https://x.example/v.mp4" }).image,
    "",
    "video covers are not og:images",
  );
});

test("profile, event and article meta only use record data", () => {
  const profile = profileMeta({ id: "u1", display_name: "Mikki", bio: "Founder." });
  assert.equal(profile.title, "Mikki");
  assert.equal(profile.type, "profile");
  const event = eventMeta({ id: "e1", title: "Benefit dinner", description: "Food.", starts_at: "2027-01-01T00:00:00Z", venue_name: "Hall" });
  assert.equal(event.jsonLd["@type"], "Event");
  assert.equal(event.jsonLd.startDate, "2027-01-01T00:00:00.000Z");
  assert.equal(eventMeta({ id: "e1", title: "X", starts_at: "not-a-date" }).jsonLd.startDate, undefined);
  const article = articleMeta({ title: "Hello", summary: "World", path: "/blogs/abc", publishedAt: "2026-12-01T00:00:00Z" });
  assert.equal(article.type, "article");
  assert.equal(article.url, "https://interplanetaryfund.com/blogs/abc");
});

test("every App.jsx route is known to the 404 function (no false 404s)", () => {
  const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path);
  assert.ok(routes.length > 100);
  for (const route of routes) {
    if (route === "*" || route === "/admin/*") continue;
    const sample = route.replace(/:[^/]+/g, "sample-id");
    assert.ok(isKnownSpaPath(sample), `${route} must not 404`);
  }
  assert.equal(isKnownSpaPath("/admin/audit"), true);
  assert.equal(isKnownSpaPath("/admin/no-such-tab"), false);
  assert.equal(isKnownSpaPath("/no-such-page"), false);
  assert.equal(isKnownSpaPath("/discover/"), true, "trailing slash is the same route");
  assert.equal(isAssetLikePath("/assets/index-old.js"), true);
  assert.equal(isAssetLikePath("/discover"), false);
});

function fakeContext(url, { method = "GET", nextResponse } = {}) {
  return {
    request: new Request(url, { method }),
    next: async () => nextResponse,
  };
}
const shell = () =>
  new Response("<html>shell</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

test("404 function: unknown page gets shell body with real 404 + noindex", async () => {
  const res = await onRequest(fakeContext("https://interplanetaryfund.com/no-such-page", { nextResponse: shell() }));
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.match(await res.text(), /shell/);
});

test("404 function: known route and real assets pass through untouched", async () => {
  const known = await onRequest(fakeContext("https://interplanetaryfund.com/discover", { nextResponse: shell() }));
  assert.equal(known.status, 200);
  const asset = new Response("js", { status: 200, headers: { "content-type": "text/javascript" } });
  const res = await onRequest(fakeContext("https://interplanetaryfund.com/assets/index-abc.js", { nextResponse: asset }));
  assert.equal(res.status, 200);
  const offline = await onRequest(fakeContext("https://interplanetaryfund.com/mobile-offline.html", { nextResponse: shell() }));
  assert.equal(offline.status, 200, "real .html files are not rewritten");
});

test("404 function: missing asset never returns cached HTML", async () => {
  const res = await onRequest(fakeContext("https://interplanetaryfund.com/assets/index-stale.js", { nextResponse: shell() }));
  assert.equal(res.status, 404);
  assert.match(res.headers.get("content-type"), /text\/plain/);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("404 function: www canonicalizes to apex, path and query preserved", async () => {
  const res = await onRequest(fakeContext("https://www.interplanetaryfund.com/discover?q=hope", { nextResponse: shell() }));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://interplanetaryfund.com/discover?q=hope");
});

test("sitemaps list canonical paths only and agree with each other", () => {
  const staticSitemap = read("../public/sitemap.xml");
  const fn = read("../functions/sitemap.xml.js");
  for (const alias of ["/globe", "/blogs", "/news"]) {
    assert.doesNotMatch(staticSitemap, new RegExp(`interplanetaryfund\\.com${alias}<`), `${alias} alias not in static sitemap`);
    assert.doesNotMatch(fn, new RegExp(`"${alias}"`), `${alias} alias not in function sitemap`);
  }
  for (const path of ["/social", "/community", "/planetary-impact", "/health-privacy"]) {
    assert.match(staticSitemap, new RegExp(`interplanetaryfund\\.com${path}<`), `${path} in static sitemap`);
    assert.match(fn, new RegExp(`"${path}"`), `${path} in function sitemap`);
  }
  const robots = read("../public/robots.txt");
  assert.match(robots, /Disallow: \/embed\//);
  assert.doesNotMatch(robots, /Disallow: \/campaign\/\n/, "public campaign detail stays crawlable");
});
