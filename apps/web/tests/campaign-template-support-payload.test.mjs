import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { campaignSetupPayload } from "../src/api/campaignSetup.js";
import { buildCampaignPayload } from "../src/lib/campaignLifecycle.js";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the draft setup payload stores support types, look and parameters — validated", () => {
  const setup = campaignSetupPayload({
    writing_brief: {
      details: "Help a family",
      support_types: ["money", "transport", "groceries", "clothing"],
      template_style: "bogus-style",
      template_params: {
        urgency: "Today", immediate_need: "Rent",
        household_size: 4, unknown_key: "dropped",
      },
    },
  });
  const brief = setup.ai_profile.writing_brief;
  // Max three, legacy transport resolves to vehicle, style fails closed.
  assert.deepEqual(brief.support_types, ["money", "vehicle", "groceries"]);
  assert.equal(brief.support_type, "money");
  assert.equal(brief.template_style, null);
  assert.deepEqual(brief.template_params, { urgency: "Today", immediate_need: "Rent", household_size: 4 });

  const styled = campaignSetupPayload({
    writing_brief: { support_types: ["crypto"], template_style: "editorial", template_params: { phase: "Recovery" } },
  });
  assert.deepEqual(styled.ai_profile.writing_brief.support_types, ["crypto"]);
  assert.equal(styled.ai_profile.writing_brief.template_style, "editorial");
  assert.deepEqual(styled.ai_profile.writing_brief.template_params, { phase: "Recovery" });

  // Empty input stays unanswered, never an invented selection: the legacy
  // single value is null, not an upgraded "unspecified".
  const empty = campaignSetupPayload({});
  assert.deepEqual(empty.ai_profile.writing_brief.support_types, []);
  assert.equal(empty.ai_profile.writing_brief.support_type, null);
  assert.equal(empty.ai_profile.writing_brief.template_style, null);
  assert.deepEqual(empty.ai_profile.writing_brief.template_params, {});
});

test("buildCampaignPayload copies the validated design and support onto the campaign record", () => {
  const payload = buildCampaignPayload({
    title: "Help", summary: "S", story: "Story", category: "emergency",
    goal_amount: "100", cover_image_url: "", map_opt_in: false,
    support_types: ["money", "bogus", "vehicle", "clothing"],
    template_style: "bold",
    template_params: { urgency: "This week", immediate_need: "Food", nope: 1 },
  }, "draft");
  assert.deepEqual(payload.support_types, ["money", "vehicle", "clothing"]);
  assert.equal(payload.template_style, "bold");
  assert.deepEqual(payload.template_params, { urgency: "This week", immediate_need: "Food" });
  assert.equal(payload.status, "draft");

  const defaults = buildCampaignPayload({
    title: "Help", summary: "S", story: "Story", category: "other",
    goal_amount: "100", cover_image_url: "", map_opt_in: false,
  }, "draft");
  assert.deepEqual(defaults.support_types, []);
  assert.equal(defaults.template_style, null);
  assert.deepEqual(defaults.template_params, {});
});

test("the editor carries the design and support into the save that publishes", () => {
  const editor = source("../src/pages/CreateCampaign.jsx");
  // Step 0: only the current category's parameter fields, plus its one choice.
  assert.match(editor, /templateParams\(form\.category\)\.map/);
  assert.match(editor, /What would help most\? Choose up to 3/);
  assert.match(editor, /groupedSupportNeeds\(\)\.map/);
  assert.match(editor, /supportTypes\.includes\("groceries"\)/);
  assert.match(editor, /Grocery list \(optional\)/);
  // Step 3 preview uses the category design with the owner's parameters.
  assert.match(editor, /CampaignTemplatePreview template=\{previewStyle\} category=\{form\.category\} content=\{form\} params=\{templateParamsValue\}/);
  // The save attaches the validated copies to the campaign record.
  assert.match(editor, /support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue/);
  // Draft restore reads the brief first, the campaign row second.
  assert.match(editor, /brief\.support_types \?\? brief\.support_type \?\? data\.support_types/);
  assert.match(editor, /validateTemplateStyle\(brief\.template_style\) \|\| validateTemplateStyle\(data\.template_style\)/);
  // Non-cash-only selections keep the Mission hint.
  assert.match(editor, /!supportTypes\.includes\("money"\)/);
});

test("public reads select and map the new columns through the same validators", () => {
  const api = source("../src/api/publicData.js");
  assert.match(api, /support_types,template_style,template_params/);
  assert.match(api, /support_types: normalizeSupportTypes\(row\.support_types\)/);
  assert.match(api, /template_style: validateTemplateStyle\(row\.template_style\)/);
  assert.match(api, /template_params: validateTemplateParams\(row\.template_params\)/);
  const owner = source("../src/api/ownerCampaigns.js");
  assert.match(owner, /support_types,template_style,template_params/);
});

test("CampaignDetail renders Ways to help only from stored support_types", () => {
  const detail = source("../src/pages/CampaignDetail.jsx");
  // Guarded on the stored array: no section when nothing was chosen.
  assert.match(detail, /Array\.isArray\(campaign\.support_types\) && campaign\.support_types\.length > 0/);
  assert.match(detail, /<WaysToHelp supportTypes=\{campaign\.support_types\} groceryList=\{campaign\.template_params\?\.grocery_list \|\| ""\} \/>/);
  // The chosen look renders on the published page (signature by default).
  assert.match(detail, /templateStyle\(campaign\.template_style \|\| templateCategory\(campaign\.category\)\.style\)/);
  // The callout renders only when it has owner-entered lines.
  assert.match(detail, /detailCallout && !detailCallout\.empty/);
  // No invented fallback: the page never claims a support type or value.
  assert.doesNotMatch(detail, /Ways to help: \{?"?Money/);
  const ways = source("../src/components/campaigns/WaysToHelp.jsx");
  assert.match(ways, /if \(!ids\.length\) return null/);
  assert.match(ways, /Requested items/);
  assert.doesNotMatch(ways, /toLocaleString/);
  assert.doesNotMatch(ways, /\$\d/);
});

test("CampaignCard shows the compact version and the workspace shows the full list", () => {
  const card = source("../src/components/campaigns/CampaignCard.jsx");
  assert.match(card, /<WaysToHelp variant="compact" supportTypes=\{campaign\.support_types\} \/>/);
  const ways = source("../src/components/campaigns/WaysToHelp.jsx");
  assert.match(ways, /Ways to help: \{first\.label\}\{ids\.length > 1 \? ` \+\$\{ids\.length - 1\} more` : ""\}/);
  const workspace = source("../src/pages/CampaignWorkspace.jsx");
  assert.match(workspace, /<WaysToHelp supportTypes=\{form\.support_types\} groceryList=\{form\.template_params\?\.grocery_list \|\| ""\} \/>/);
  assert.match(workspace, /Edit support, template details and look in Step 0 of the campaign editor/);
  assert.match(workspace, /\/create\?draft=\$\{encodeURIComponent\(id\)\}/);
  assert.match(workspace, /Template look: \{templateStyle\(form\.template_style/);
});

test("an empty support answer stays unanswered in the private brief, never upgraded", () => {
  const empty = campaignSetupPayload({ writing_brief: { details: "Help" } });
  assert.equal(empty.ai_profile.writing_brief.support_type, null);
  assert.deepEqual(empty.ai_profile.writing_brief.support_types, []);
  // An explicit "Not sure yet" still stores as unspecified.
  const unsure = campaignSetupPayload({
    writing_brief: { details: "Help", support_types: ["unspecified"] },
  });
  assert.equal(unsure.ai_profile.writing_brief.support_type, "unspecified");
  assert.deepEqual(unsure.ai_profile.writing_brief.support_types, ["unspecified"]);
});

test("workspace load normalises support, style and parameters like the editor", () => {
  const workspace = source("../src/pages/CampaignWorkspace.jsx");
  assert.match(workspace, /support_types: normalizeSupportTypes\(campaign\.support_types\)/);
  assert.match(workspace, /template_style: validateTemplateStyle\(campaign\.template_style\) \|\| ""/);
  assert.match(workspace, /template_params: validateTemplateParams\(campaign\.template_params\)/);
});
