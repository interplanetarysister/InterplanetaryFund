import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { campaignTheme, campaignCoverSource, isCampaignVideo } from "../src/lib/campaignTheme.mjs";
import { TEMPLATE_STYLES, TEMPLATE_CATEGORIES } from "../src/lib/campaignTemplates.js";
import { loadComponent } from "./helpers/render.js";
const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("published template and sector are independently resolved for every campaign", () => {
  for (const category of TEMPLATE_CATEGORIES) {
    assert.equal(campaignTheme({ category: category.id }).style, category.style);
    for (const style of TEMPLATE_STYLES) {
      const theme = campaignTheme({ category: category.id, template_style: style.id });
      assert.equal(theme.style, style.id);
      assert.ok(theme.sector);
      assert.ok(theme.scenery);
    }
  }
  assert.deepEqual(campaignTheme({ category: "creative", template_style: "cosmic" }), {
    style: "cosmic", sector: "creative", scenery: "creative"
  });
});

test("a missing cover never becomes a fabricated brand photo", () => {
  assert.equal(campaignCoverSource({ cover_image_url: "" }), "");
  assert.equal(campaignCoverSource({ cover_image_url: " https://example.org/upload.png " }), "https://example.org/upload.png");
  assert.ok(isCampaignVideo("https://example.org/media.mp4?version=2"));
  assert.ok(isCampaignVideo("https://example.org/media.webm#fragment"));
});
let Visual;
test.before(async () => { Visual = (await loadComponent("src/components/campaigns/CampaignVisual.jsx")).default; });
test("real campaign photo is rendered without text or overlay in image element", () => {
  const url = "https://example.org/upload.png";
  for (const compact of [false, true]) {
    const html = renderToStaticMarkup(createElement(Visual, { campaign: { title: "Test mission", cover_image_url: url }, compact }));
    assert.match(html, /data-media-role="campaign"/);
    assert.ok(html.includes(url));
    assert.match(html, /alt="Test mission"/);
    assert.doesNotMatch(html, /No campaign image published|ifund-logo|background-image/);
  }
});
test("absent cover renders labeled scenery state, not IFund logo", () => {
  const html = renderToStaticMarkup(createElement(Visual, { campaign: { title: "Hera", category: "creative", cover_image_url: "" } }));
  assert.match(html, /data-media-role="scenery"/);
  assert.match(html, /No campaign image published/);
  assert.doesNotMatch(html, /ifund-logo/);
});
test("video roles stay accessible and no compact video controls nest in card links", () => {
  const campaign = { title: "Mission", cover_image_url: "https://example.org/video.mp4" };
  const full = renderToStaticMarkup(createElement(Visual, { campaign }));
  const compact = renderToStaticMarkup(createElement(Visual, { campaign, compact: true }));
  assert.match(full, /controls=""[^>]*aria-label="Video for Mission"/);
  assert.match(compact, /aria-hidden="true" tabindex="-1"/);
  assert.doesNotMatch(compact, /controls=""/);
});
test("theme spans current campaign shell, titles, reading cards, sidebars and section tabs", () => {
  const page = read("pages/CampaignDetail.jsx");
  const theme = read("styles/campaign-theme.css");
  const events = read("styles-cosmic-events.css");
  assert.ok(page.indexOf("ifund-campaign-hero") < page.indexOf("<CampaignVisual"));
  assert.match(page, /data-campaign-style=\{theme\.style\} data-campaign-sector=\{theme\.sector\}/);
  for (const name of ["ifund-campaign-page", "ifund-sidebar", "ifund-campaign-surface", "ifund-campaign-side", "ifund-campaign-tabs", "ifund-mission-card"]) assert.ok(theme.includes(name), name);
  assert.match(theme, /object-fit: contain/);
  assert.doesNotMatch(page, /ifund-campaign-hero-bg|FALLBACK_IMAGE|ifund-sticky-fuel/);
  assert.match(page, /ifund-campaign-fuel lg:hidden/);
  assert.match(theme, /ifund-workspace-bar[^}]*flex-wrap: wrap/);
  assert.match(events, /\.ce-eclipse-disc \{\s*bottom: -6vmin;\s*left: -3vmin/);
  assert.match(theme, /cosmic-symmetry-light\.svg/);
  assert.match(theme, /prefers-contrast: more/);
  assert.match(read("main.jsx"), /styles\/campaign-theme\.css/);
});
