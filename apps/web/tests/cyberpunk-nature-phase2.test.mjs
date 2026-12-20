import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CATEGORY_IMAGE, NATURE_CREDITS, SECTORS,
  filterBySector, milestoneBlooms, natureImageForCategory, sectorForCategory,
} from "../src/lib/sectorThemes.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("sectors cover every real category exactly once with defined themes", () => {
  const card = read("src/components/campaigns/CampaignCard.jsx");
  const block = card.match(/categoryLabels = \{([\s\S]*?)\};/)[1];
  const labels = [...block.matchAll(/(\w+): "/g)].map((m) => m[1]);
  const grouped = SECTORS.flatMap((s) => s.categories || []);
  assert.deepEqual([...grouped].sort(), [...labels].sort());
  assert.equal(new Set(grouped).size, grouped.length);
  const byId = Object.fromEntries(SECTORS.map((s) => [s.id, s]));
  assert.equal(byId.care.accent, "#A48BFF");
  assert.equal(byId.renewal.accent, "#45D9A8");
  assert.equal(byId.innovation.accent, "#72E8F3");
  assert.equal(byId.shelter.accent, "#E0653A"); // copper warmth, defined Phase 2
  assert.equal(byId.creative.accent, "#E77AC4"); // pink, defined Phase 2
  assert.deepEqual(SECTORS.map((s) => s.label),
    ["All", "Care", "Renewal", "Innovation", "Shelter", "Creative"]);
});

test("sector filtering is real category filtering", () => {
  const campaigns = [
    { id: "1", category: "medical" }, { id: "2", category: "environment" },
    { id: "3", category: "creative" }, { id: "4", category: "emergency" },
    { id: "5", category: "education" }, { id: "6", category: "community" },
  ];
  assert.deepEqual(filterBySector(campaigns, "care").map((c) => c.id), ["1"]);
  assert.deepEqual(filterBySector(campaigns, "renewal").map((c) => c.id), ["2", "6"]);
  assert.deepEqual(filterBySector(campaigns, "shelter").map((c) => c.id), ["4"]);
  assert.equal(filterBySector(campaigns, "all").length, 6);
  assert.equal(filterBySector(campaigns, "bogus").length, 6);
  assert.equal(sectorForCategory("disaster_relief").id, "shelter");
});

test("nature images are credited, context-matched, and bundled not hotlinked", () => {
  assert.deepEqual(Object.keys(CATEGORY_IMAGE).sort(),
    ["animals", "business", "community", "creative", "disaster_relief", "education",
     "emergency", "environment", "medical", "memorial", "other"]);
  for (const credit of NATURE_CREDITS) {
    assert.ok(credit.author && credit.license && credit.source.startsWith("https://"), credit.key);
    const mod = read(`src/lib/nature/${credit.key}.mjs`);
    assert.match(mod, /data:image\/jpeg;base64,/);
    assert.doesNotMatch(mod, /https?:\/\//);
  }
  assert.equal(natureImageForCategory("environment"), "canopy");
  assert.equal(natureImageForCategory("medical"), "seedling");
  const hook = read("src/lib/useNatureImage.js");
  assert.match(hook, /import\("\.\/nature\/canopy\.mjs"\)/); // code-split
});

test("milestone blooms compute from real progress only", () => {
  assert.deepEqual(milestoneBlooms(60).map((b) => b.reached), [true, true, false, false]);
  assert.deepEqual(milestoneBlooms(100).map((b) => b.reached), [true, true, true, true]);
  assert.deepEqual(milestoneBlooms(null).map((b) => b.known), [false, false, false, false]);
  assert.deepEqual(milestoneBlooms(0).map((b) => b.reached), [false, false, false, false]);
});

test("campaign template carries Phase 2 renames with plain sublabels", () => {
  const detail = read("src/pages/CampaignDetail.jsx");
  for (const name of ["Mission Log", "Transmissions", "Visual Log", "Flight Plan",
    "Chart it", "Signal Boost", "Fuel costs", "Shields", "Where the fuel goes",
    "Planets &amp; thank-yous", "Common questions", "Fuel This Mission", "Donate Now",
    "1. The story", "2. Campaign analytics", "3. Related campaigns",
    "No budget breakdown has been published", "No transmissions yet",
    "Eligible withdrawals start at $10", "2.89% + $0.29", "unchecked by default",
    "sector scenery", "NatureCredits", "milestoneBlooms(progress?.percentage)"]) {
    assert.ok(detail.includes(name), name);
  }
  // Cover takes precedence in a standalone media slot; scenery is explicitly labeled.
  assert.match(detail, /<CampaignVisual key=\{campaign\.id\} campaign=\{campaign\} \/>/);
  assert.doesNotMatch(detail, /ifund-campaign-hero-bg/);
  const card = read("src/components/campaigns/CampaignCard.jsx");
  assert.match(card, /<CampaignVisual campaign=\{campaign\} compact \/>/);
  assert.match(card, /ifund-mission-card/);
  assert.match(card, /role="progressbar"/);
  const funding = read("src/components/campaigns/CampaignFundingCard.jsx");
  assert.match(funding, /Fuel This Mission/);
  assert.match(funding, /ifund-orbit-ring/);
  assert.match(funding, /verifiedFundingProgress\(campaign\)/);
  const share = read("src/components/campaigns/CampaignShareButton.jsx");
  assert.match(share, /Signal Boost/);
  assert.match(share, /Help share this campaign!/);
  assert.match(share, /shareWithImage/); // own image still attached
  const follow = read("src/components/campaigns/CampaignFollowButton.jsx");
  assert.match(follow, /Watch it orbit/);
  assert.match(follow, /Follow this campaign/);
  assert.match(follow, /setCampaignFollow/); // real follow, not a fake toggle
});

test("home and discover wire Missions in Orbit sector filters to real campaigns", () => {
  const home = read("src/components/home/HomeCampaignCards.jsx");
  assert.match(home, /Missions in Orbit/);
  assert.match(home, /filterBySector\(campaigns, sector\)/);
  assert.match(home, /SectorFilter/);
  const discover = read("src/pages/Discover.jsx");
  assert.match(discover, /Star Map — Missions in Orbit/);
  assert.match(discover, /Star Chart sectors/);
  assert.match(discover, /filterBySector\(category === "all"/);
  assert.match(discover, /NatureCredits/);
  const rec = read("src/components/discover/RecommendedCampaigns.jsx");
  assert.match(rec, /Missions in Orbit — trending/);
});

test("phase 2 styles: sector skins, motifs, vine, ring, reduced motion", () => {
  const css = read("src/styles/ifund-next-cosmic.css");
  for (const needle of ['data-sector="care"', 'data-sector="shelter"', 'data-sector="creative"',
    ".ifund-mission-card::before", ".ifund-mission-card::after", ".ifund-vine-fill",
    ".ifund-orbit-ring", ".ifund-campaign-hero", "prefers-reduced-motion: reduce"]) {
    assert.ok(css.includes(needle), needle);
  }
});
