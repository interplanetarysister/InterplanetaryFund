import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { NATURE_CREDITS } from "../src/lib/sectorThemes.mjs";

// Fit-to-size retina pass: every nature backdrop ships a 1600w variant
// so retina placements (fueling strip ~656 CSS px, card/detail frames)
// never upscale the 800w source. Five re-sourced from Wikimedia
// originals; three AI-recreated adaptations, labeled in credits.
const KEYS = ["canopy", "seedling", "aurora", "milky", "garden", "harvest", "shelter", "creative"];

test("every nature key has a 1600w retina module", () => {
  for (const key of KEYS) {
    const path = new URL(`../src/lib/nature/${key}-1600.mjs`, import.meta.url);
    assert.ok(existsSync(path), `${key}-1600.mjs exists`);
    const head = readFileSync(path, "utf8").slice(0, 600);
    assert.match(head, /1600x\d+ WebP/, `${key} retina dims recorded`);
    assert.match(head, /sha256 [0-9a-f]{64}/, `${key} sha256 recorded`);
  }
});

test("hook loads retina variant only on retina/large viewports, with 800 fallback", () => {
  const hook = readFileSync(new URL("../src/lib/useNatureImage.js", import.meta.url), "utf8");
  for (const key of KEYS) {
    assert.match(hook, new RegExp(`import\\("\\./nature/${key}\\.mjs"\\)`), `${key} 800 loader`);
    assert.match(hook, new RegExp(`import\\("\\./nature/${key}-1600\\.mjs"\\)`), `${key} 1600 loader`);
  }
  assert.match(hook, /devicePixelRatio/);
  assert.match(hook, /innerWidth \* dpr > 900/);
});

test("credits record retina provenance; AI adaptations labeled, never passed off as photos", () => {
  assert.equal(NATURE_CREDITS.length, 8);
  const ai = NATURE_CREDITS.filter((c) => c.retina?.includes("AI-recreated"));
  assert.deepEqual(ai.map((c) => c.key).sort(), ["creative", "seedling", "shelter"]);
  for (const credit of NATURE_CREDITS) {
    assert.ok(credit.retina?.startsWith("1600x"), `${credit.key} retina dims in credit`);
    assert.ok(credit.author && credit.license && credit.source.startsWith("https://"), `${credit.key} credit complete`);
  }
  const sector = readFileSync(new URL("../src/components/campaigns/SectorFilter.jsx", import.meta.url), "utf8");
  assert.match(sector, /Retina variant:/);
  const dialog = readFileSync(new URL("../src/components/payments/CampaignDonationDialog.jsx", import.meta.url), "utf8");
  assert.match(dialog, /AI-recreated adaptation/);
});

test("wide banners and story hero meet retina width for largest placement", async () => {
  const { FIT_VARIANTS } = await import("../src/lib/hubbleArt.mjs");
  const needs = { "dashboard-wide": 1216, "discover-wide": 1056, "nexus-wide": 1124, "community-wide": 1088 };
  for (const [key, css] of Object.entries(needs)) {
    assert.ok(FIT_VARIANTS[key].width >= css * 2, `${key} ${FIT_VARIANTS[key].width} >= ${css * 2}`);
  }
  const story = readFileSync(new URL("../src/pages/OurStory.jsx", import.meta.url), "utf8");
  assert.match(story, /max-w-\[1600px\]/); // 3200w source, retina cap
  assert.doesNotMatch(story, /useState\(HERO_IMAGE\)/); // no square fallback upscale
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /LOADING_ICON = "\/icon-192\.png"/);
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(index, /og-image\.jpg/);
  assert.match(index, /og:image:width" content="2400"/);
});
