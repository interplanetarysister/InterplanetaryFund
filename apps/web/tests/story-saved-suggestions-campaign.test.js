import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const story = readFileSync(new URL("../src/pages/StoryAgent.jsx", import.meta.url), "utf8");
const agents = readFileSync(new URL("../src/pages/AgentsTeam.jsx", import.meta.url), "utf8");

// Follow-up to the 2026-12-02 live check: on /agents?agent=story&campaign=<id>
// the main combobox preselected the campaign, but inside "Your saved
// suggestions" the "Campaign for this wording" selector defaulted to
// "Start a new campaign", Save was disabled, and the shown suggestion
// belonged to a different campaign.

test("the saved-suggestions section is scoped to the agent's selected campaign", () => {
  assert.match(agents, /<StoryAgent[^>]*initialCampaignId=\{selection\.campaignId\}/);
  assert.match(story, /const visibleDrafts = campaignId/);
  assert.match(story, /\.filter\(d => !d\.campaign_id \|\| d\.campaign_id === campaignId\)/);
  assert.match(story, /\.sort\(\(a, b\) => Number\(\(b\.campaign_id \|\| ""\) === campaignId\) - Number\(\(a\.campaign_id \|\| ""\) === campaignId\)\)/);
  assert.match(story, /\{visibleDrafts\.map\(\(d\) => \(/);
  assert.doesNotMatch(story, /\{drafts\.map\(\(d\) => \(/);
  // A scoped-empty section says so instead of hiding the reason.
  assert.match(story, /No saved suggestions for this campaign yet\. Clear the campaign above to see suggestions for your other campaigns\./);
  assert.match(story, /No saved suggestions yet\./);
});

test("an unassigned draft defaults its wording campaign to the selected campaign", () => {
  assert.match(story, /selectedCampaignId=\{campaignId\}/);
  assert.match(story, /selectedCampaignId = "",/);
  assert.match(story, /useState\(draft\.campaign_id \|\| selectedCampaignId \|\| ""\)/);
  // It keeps following the selection when the main combobox changes — both
  // ways, so clearing the selection clears the target too.
  assert.match(story, /if \(!draft\.campaign_id\) setTarget\(selectedCampaignId\);/);
  // A draft that already has its own campaign keeps it: the selector stays
  // locked to it and the save button only needs a target and a revision.
  assert.match(story, /disabled=\{busy \|\| Boolean\(draft\.campaign_id\)\}/);
  assert.match(story, /disabled=\{busy \|\| !target \|\| !draft\.updated_at\}/);
});

test("clearing the main campaign clears an unassigned draft's target too", () => {
  // The target follows the selection both ways: with no truthiness guard
  // on selectedCampaignId, clearing the combobox back to "Start a new
  // campaign idea" clears the target, so Save cannot keep pointing at a
  // campaign the agent no longer has selected. Assigned drafts stay locked.
  assert.match(story, /if \(!draft\.campaign_id\) setTarget\(selectedCampaignId\);/);
  assert.doesNotMatch(story, /if \(!draft\.campaign_id && selectedCampaignId\) setTarget\(selectedCampaignId\);/);
});
