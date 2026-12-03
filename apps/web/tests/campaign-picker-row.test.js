import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { loadComponent } from "./helpers/render.js";

// A campaign-picker selection row shows JUST the campaign image and title.
// Status, check counts, story length, goals, categories and summaries live on
// the campaign's own detail/edit page, never in the picker list. The row stays
// tappable: a button selects the campaign, a link navigates to it.
const ID = "44444444-4444-4444-8444-444444444444";
const COVER = "https://example.com/cover.jpg";
const campaign = {
  id: ID, title: "Plaza lights", status: "draft", category: "community",
  goal_amount: 5000, summary: "Light the plaza for winter evenings.",
  story: "A long story about the plaza.",
  cover_image_url: COVER,
};
let CampaignPickerRow;
test.before(async () => {
  CampaignPickerRow = (await loadComponent("src/components/campaigns/CampaignPickerRow.jsx")).default;
});
const render = (props) => renderToStaticMarkup(
  createElement(MemoryRouter, null, createElement(CampaignPickerRow, props)));
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("picker row (button) shows the campaign image and title", () => {
  const html = render({ campaign });
  assert.match(html, /Plaza lights/);
  assert.match(html, new RegExp(COVER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(html, /<img[^>]*alt=""/);
  assert.match(html, /<button[^>]*type="button"/);
});

test("picker row shows no metadata: no status, category, goal, summary or story", () => {
  const html = render({ campaign });
  assert.doesNotMatch(html, /draft/i);
  assert.doesNotMatch(html, /community/i);
  assert.doesNotMatch(html, /\$5,000|5000/);
  assert.doesNotMatch(html, /Light the plaza for winter evenings/);
  assert.doesNotMatch(html, /A long story about the plaza/);
  assert.doesNotMatch(html, /checks met/i);
  assert.doesNotMatch(html, /Story length/i);
});

test("picker row marks the selected campaign and leaves the rest unselected", () => {
  assert.match(render({ campaign, selected: true }), /aria-expanded="true"/);
  assert.match(render({ campaign, selected: false }), /aria-expanded="false"/);
});

test("picker row (link) navigates and still shows only image and title", () => {
  const html = render({ campaign, to: `/campaign/${ID}` });
  assert.ok(html.includes(`href="/campaign/${ID}"`), html.slice(0, 300));
  assert.match(html, /Plaza lights/);
  assert.match(html, /<img[^>]*alt=""/);
  assert.doesNotMatch(html, /draft/i);
  assert.doesNotMatch(html, /Light the plaza for winter evenings/);
});

test("picker row without a cover falls back to the brand image", () => {
  const html = render({ campaign: { ...campaign, cover_image_url: "" } });
  assert.match(html, /ifund-logo\.jpg/);
  assert.match(html, /Plaza lights/);
});

test("picker row shows a video cover as video, still with only the title", () => {
  const html = render({ campaign: { ...campaign, cover_image_url: "https://example.com/cover.mp4" } });
  assert.match(html, /<video[^>]*src="https:\/\/example\.com\/cover\.mp4"/);
  assert.match(html, /Plaza lights/);
  assert.doesNotMatch(html, /draft/i);
});

test("the campaign-picker lists use the image-and-title row", () => {
  const strategy = read("../src/pages/CampaignStrategy.jsx");
  assert.match(strategy, /import CampaignPickerRow from "@\/components\/campaigns\/CampaignPickerRow"/);
  assert.match(strategy, /<CampaignPickerRow campaign=\{entry\.ownerCampaign\}/);
  // The picker itself carries no metadata: status, checks and story length
  // render only in the selected campaign's detail panel below the list.
  assert.match(strategy, /aria-label="Choose a campaign to work on"/);
  assert.match(strategy, /agentWorkspaceHref\("story", item\.campaign_id\)/);
  assert.match(strategy, /Edit story with the Story Agent/);

  const myCampaigns = read("../src/pages/MyCampaigns.jsx");
  assert.match(myCampaigns, /import CampaignPickerRow from "@\/components\/campaigns\/CampaignPickerRow"/);
  assert.match(myCampaigns, /<CampaignPickerRow campaign=\{campaign\} selected=\{isSelected\}/);
  // Management detail (status, goal, publish/pause/delete, documents,
  // sharing) stays available for the selected campaign only.
  assert.match(myCampaigns, /<CampaignShareButton campaign=\{campaign\} ownerView \/>/);
  assert.match(myCampaigns, /Manage private campaign documents/);

  const mobile = read("../src/mobile/MobileMyCampaigns.jsx");
  assert.match(mobile, /import CampaignPickerRow from "@\/components\/campaigns\/CampaignPickerRow"/);
  assert.match(mobile, /<CampaignPickerRow campaign=\{c\} selected=\{selected\?\.id===c\.id\}/);

  const dashboard = read("../src/pages/Dashboard.jsx");
  assert.match(dashboard, /import CampaignPickerRow from "@\/components\/campaigns\/CampaignPickerRow"/);
  assert.match(dashboard, /<CampaignPickerRow campaign=\{c\} to=\{campaignCardHref\(c\)\} \/>/);
  // The public Discover grid keeps the full campaign card; only the owner's
  // saved-campaigns picker becomes image-and-title rows.
  assert.match(dashboard, /Discover active campaigns/);
  assert.match(dashboard, /<CampaignCard key=\{c\.id\} campaign=\{c\} \/>/);
});

test("picker row video cover autoplays with metadata preloaded, never a blank thumb", () => {
  const videoCampaign = { ...campaign, cover_image_url: "https://example.com/cover.mp4" };
  const html = render({ campaign: videoCampaign });
  assert.match(html, /<video[^>]*autoplay/i);
  assert.match(html, /<video[^>]*preload="metadata"/);
});

test("picker row disclosure button names its detail panel, and only when one is given", () => {
  const withPanel = render({ campaign, controlsId: "campaign-detail" });
  assert.match(withPanel, /aria-controls="campaign-detail"/);
  assert.match(withPanel, /aria-expanded="false"/);
  const withoutPanel = render({ campaign });
  assert.doesNotMatch(withoutPanel, /aria-controls/);
});

test("paused campaigns link to their editor, never back to the list itself", async () => {
  const cardModule = await loadComponent("src/components/campaigns/CampaignCard.jsx");
  const { campaignCardHref } = cardModule;
  assert.equal(campaignCardHref({ id: ID, status: "draft" }), `/create?draft=${ID}`);
  assert.equal(campaignCardHref({ id: ID, status: "paused" }), `/campaigns/${ID}/edit`);
  assert.equal(campaignCardHref({ id: ID, status: "active" }), `/campaign/${ID}`);
});
