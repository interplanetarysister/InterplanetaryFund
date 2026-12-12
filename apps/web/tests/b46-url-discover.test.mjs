import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeEnumParam,
  normalizeCategoryParam,
  normalizeSearchText,
  campaignMatchesSearch,
  rankTrendingCampaigns,
} from "../src/lib/urlState.mjs";
import { plural } from "../src/lib/plural.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const TABS = [{ id: "posts" }, { id: "stories" }, { id: "news" }];
const LABELS = { medical: "Medical", environment: "Planet & Environment", disaster_relief: "Disaster Relief" };

test("B4 tab normalization: canonical, case-insensitive, bogus cleaned", () => {
  assert.deepEqual(normalizeEnumParam("stories", TABS, "posts"), { value: "stories", clean: false, valid: true });
  assert.deepEqual(normalizeEnumParam("Stories", TABS, "posts"), { value: "stories", clean: true, valid: true });
  assert.deepEqual(normalizeEnumParam("bogus", TABS, "posts"), { value: "posts", clean: true, valid: false });
  // Hyphenated ids stay valid and canonical (social-moderation etc.).
  assert.deepEqual(normalizeEnumParam("social-moderation", ["overview", "social-moderation"], "overview"), { value: "social-moderation", clean: false, valid: true });
  assert.deepEqual(normalizeEnumParam("Social_Moderation", ["overview", "social-moderation"], "overview"), { value: "social-moderation", clean: true, valid: true });
  assert.deepEqual(normalizeEnumParam(null, TABS, "posts"), { value: "posts", clean: false, valid: false });
  assert.deepEqual(normalizeEnumParam("", TABS, "posts"), { value: "posts", clean: false, valid: false });
});

test("B4 category param is case/separator-insensitive, unknown falls to all", () => {
  assert.deepEqual(normalizeCategoryParam("environment", LABELS), { category: "environment", clean: false });
  assert.deepEqual(normalizeCategoryParam("ENVIRONMENT", LABELS), { category: "environment", clean: true });
  assert.deepEqual(normalizeCategoryParam("disaster-relief", LABELS), { category: "disaster_relief", clean: true });
  assert.deepEqual(normalizeCategoryParam("nope", LABELS), { category: "all", clean: true });
  assert.deepEqual(normalizeCategoryParam(null, LABELS), { category: "all", clean: false });
});

test("B6 search matches category label, organizer, punctuation, diacritics, multi-token", () => {
  const campaign = {
    title: "Café Río Cleanup!",
    summary: "Neighbors restoring the riverbank.",
    category: "environment",
    organizer_name: "Zoë Alvarez",
    location: "Everett, WA",
  };
  assert.equal(campaignMatchesSearch(campaign, "Planet & Environment", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "planet   environment", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "zoe alvarez", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "cafe rio", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "CAFÉ — RÍO!!", LABELS), true);
  // Tokens may span fields (category label + title).
  assert.equal(campaignMatchesSearch(campaign, "planet cleanup", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "planet medical", LABELS), false);
  assert.equal(campaignMatchesSearch(campaign, "", LABELS), true);
  assert.equal(campaignMatchesSearch(campaign, "   ", LABELS), true);
  assert.equal(normalizeSearchText("  Planet  &  Environment "), "planet environment");
});

test("B6 trending order is deterministic, id-keyed, same-id duplicates collapse", () => {
  const rows = [
    { id: "b", status: "active", raised_amount: 100, donor_count: 2, created_at: "2026-12-01T00:00:00Z" },
    { id: "a", status: "active", raised_amount: 100, donor_count: 2, created_at: "2026-12-01T00:00:00Z" },
    { id: "c", status: "active", raised_amount: 100, donor_count: 5, created_at: "2026-11-01T00:00:00Z" },
    { id: "d", status: "active", raised_amount: 300, donor_count: 1, created_at: "2026-10-01T00:00:00Z" },
    { id: "d", status: "active", raised_amount: 300, donor_count: 1, created_at: "2026-10-01T00:00:00Z" },
    { id: "e", status: "paused", raised_amount: 999, donor_count: 9, created_at: "2026-12-02T00:00:00Z" },
  ];
  const forward = rankTrendingCampaigns(rows, 3).map((c) => c.id);
  const reversed = rankTrendingCampaigns([...rows].reverse(), 3).map((c) => c.id);
  assert.deepEqual(forward, ["d", "c", "a"]);
  // Same data in a different arrival order ranks identically — no
  // re-ranking between render and click.
  assert.deepEqual(reversed, forward);
});

test("B6 donor grammar: never '1 donors'", () => {
  assert.equal(plural(1, "donor"), "1 donor");
  assert.equal(plural(0, "donor"), "0 donors");
  assert.equal(plural(2, "donor"), "2 donors");
  for (const path of ["components/campaigns/CampaignCard.jsx", "components/campaigns/CampaignFundingCard.jsx", "pages/CampaignWorkspace.jsx"]) {
    assert.match(src(path), /plural\([^)]*"donor"\)/, path);
    assert.doesNotMatch(src(path), /\} donors/, path);
  }
});

test("B4 shared URL pattern is wired into tabbed/filter pages", () => {
  const hook = src("hooks/useUrlState.js");
  assert.match(hook, /normalizeEnumParam/);
  assert.match(hook, /replace: true|replace,/);
  assert.match(hook, /useHashScroll/);
  assert.match(hook, /useScrollRestoration/);
  assert.match(hook, /data-page-scroll/);
  for (const [path, pattern] of [
    ["pages/Discover.jsx", /useEnumParam\(\{ param: "tab"/],
    ["pages/Discover.jsx", /normalizeCategoryParam/],
    ["pages/Discover.jsx", /useScrollRestoration/],
    ["pages/SocialFeedPage.jsx", /useEnumParam\(\{ param: "tab", allowed: SOCIAL_FEED_TABS/],
    ["pages/AdminHub.jsx", /useEnumParam\(\{ param: "tab", allowed: ADMIN_CONSOLE_TABS/],
    ["pages/MediaStudio.jsx", /useEnumParam\(\{ param: "tab", allowed: MEDIA_STUDIO_TABS/],
    ["pages/AgentsTeam.jsx", /useEnumParam\(\{param:"tab",allowed:AGENTS_PAGE_TABS/],
    ["pages/AgentsTeam.jsx", /useHashScroll/],
    ["pages/AgentsTeam.jsx", /useScrollRestoration/],
    ["pages/ManagePermissions.jsx", /useEnumParam\(\{ param: "section"/],
    ["pages/CampaignWorkspace.jsx", /useEnumParam\(\{ param: "tab", allowed: CAMPAIGN_WORKSPACE_TABS/],
    ["pages/Atlas.jsx", /param: "atlasScope"/],
    ["pages/Atlas.jsx", /param: "atlasView"/],
    ["pages/Atlas.jsx", /atlasQ/],
    ["pages/FinanceDashboard.jsx", /useHashScroll\(\[state\.status, adminStatus\]\)/],
    ["pages/Help.jsx", /useEnumParam\(\{ param: "tab", allowed: HELP_TABS/],
    ["pages/Donate.jsx", /useEnumParam\(\{ param: "tab", allowed: DONATE_TABS/],
  ]) {
    assert.match(src(path), pattern, path);
  }
  // Social tab switches push history now (no replace on setTab).
  assert.doesNotMatch(src("pages/SocialFeedPage.jsx"), /function setTab/);
});

test("B6 Discover empty state, compare names/count, trending filter gate", () => {
  const discover = src("pages/Discover.jsx");
  assert.match(discover, /Clear search and filters/);
  assert.match(discover, /No campaigns match your search and filters/);
  assert.match(discover, /aria-live="polite"/);
  assert.match(discover, /aria-label=\{compareIds\.includes\(c\.id\) \? `Remove \$\{c\.title\} from comparison` : `Compare \$\{c\.title\}`\}/);
  assert.match(discover, /of 3 selected/);
  assert.match(discover, /comparison limit reached/);
  assert.match(discover, /campaignMatchesSearch\(c, search, categoryLabels\)/);
  // Trending does not render over a filtered/searched grid.
  assert.match(discover, /\{!search && category === "all" && <RecommendedCampaigns allCampaigns=\{campaigns\} \/>\}/);
  const trending = src("components/discover/RecommendedCampaigns.jsx");
  assert.match(trending, /rankTrendingCampaigns\(allCampaigns, 3\)/);
  assert.match(trending, /key=\{c\.id\}/);
});
