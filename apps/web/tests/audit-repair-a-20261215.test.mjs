import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");

// Audit+repair Slice A (2026-12-15): publications deep link, truthful
// auto-posting copy, Home main landmark, Discover duplicate cards,
// Plans comparison cards.

test("publications deep link lands on the Official publications section", () => {
  const app = read("src/App.jsx");
  assert.match(app, /Navigate to="\/social\?tab=news#publications"/);
  const blogs = read("src/pages/Blogs.jsx");
  assert.match(blogs, /id="publications"/);
  assert.match(blogs, /hash !== "#publications"/);
  assert.match(blogs, /scrollIntoView/);
});

test("plans auto-posting copy matches the Facebook-only capability", () => {
  const plans = read("src/pages/PublicSubscriptionPlans.jsx");
  assert.match(plans, /only auto-posting destination is a connected Facebook Page/);
  assert.match(plans, /not the free trial/);
  assert.match(plans, /Facebook Page only today/);
  assert.doesNotMatch(plans, /per approved connected platform/);
  // Pricing is persistent and unchanged.
  assert.match(plans, /Premium is \$4\.99\/month, \$49\.99\/year, or \$4\.99 once/);
  assert.match(plans, /Unlimited is \$9\.99\/month or \$99\.99\/year/);
  // The one publish adapter today is Facebook Pages.
  const panel = read("src/components/connections/ConnectionDetailPanel.jsx");
  assert.match(panel, /AUTO_POST_PLATFORMS = new Set\(\["facebook"\]\)/);
});

test("home has one main landmark covering hero, campaigns and explainer", () => {
  const home = read("src/pages/Home.jsx");
  assert.equal((home.match(/<main id="main-content"/g) || []).length, 1);
  assert.equal((home.match(/<\/main>/g) || []).length, 1);
  const mainStart = home.indexOf('<main id="main-content"');
  const mainEnd = home.indexOf("</main>");
  for (const marker of ["What if", "Disaster relief campaigns",
    "<HomeCampaignCards", "How IFund helps"]) {
    const at = home.indexOf(marker);
    assert.ok(at > mainStart && at < mainEnd, `${marker} inside <main>`);
  }
  // Header/nav and footer stay outside the landmark.
  assert.ok(home.indexOf("<header") < mainStart);
  assert.ok(home.indexOf("<LegalFooter") > mainEnd);
});

test("discover grid excludes trending/editorial highlight cards", () => {
  const discover = read("src/pages/Discover.jsx");
  assert.match(discover, /buildDiscoverHighlights\(campaigns, editorialIds, unfiltered\)/);
  assert.match(discover, /highlightedIds/);
  assert.match(discover, /gridCampaigns\.map/);
  assert.doesNotMatch(discover, /\{filtered\.map\(\(c\) => <div key=\{c\.id\}/);
  const recs = read("src/components/discover/RecommendedCampaigns.jsx");
  assert.match(recs, /campaigns \?\? rankTrendingCampaigns/);
});

test("plans comparison is labeled and cards are equal-height", () => {
  const plans = read("src/pages/PublicSubscriptionPlans.jsx");
  assert.match(plans, /Compare Free, Premium and Unlimited/);
  assert.match(plans, /ifund-card-grid mt-4 grid gap-3 sm:grid-cols-3/); // equal-height stretch retired owner 2026-12-17
  assert.equal((plans.match(/flex h-full flex-col/g) || []).length, 0);
});
