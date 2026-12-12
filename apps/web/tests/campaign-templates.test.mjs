import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TEMPLATE_CATEGORIES, TEMPLATE_SECTIONS, TEMPLATE_STYLES, applyTemplateToForm, categoryDesign,
  isTemplateCategory, isTemplateStyle, outlineToStory, pruneTemplateParams, recommendedTemplates,
  resolveDesignChoice, resolveTemplateStyle, templateCallout, templateCategory,
  templateOutline, templateParamField, templateParams, templateStyle,
  validateTemplateParams, validateTemplateStyle, visibleTemplateSections,
} from "../src/lib/campaignTemplates.js";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

// These ids are the only values the canonical campaign schema accepts. A
// template must never widen the stored category set from the UI.
const CANONICAL_CATEGORIES = [
  "medical", "emergency", "education", "community", "animals", "business",
  "memorial", "disaster_relief", "creative", "environment", "other",
];

test("template categories stay within the campaign schema", () => {
  const ids = TEMPLATE_CATEGORIES.map(category => category.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate category id");
  assert.deepEqual([...ids].sort(), [...CANONICAL_CATEGORIES].sort());
  for (const category of TEMPLATE_CATEGORIES) {
    assert.ok(category.label && category.blurb, "category needs readable copy");
    assert.ok(isTemplateStyle(category.style), category.id + " maps to an unknown style");
  }
});

test("template styles are distinct and every category has a suggestion", () => {
  const ids = TEMPLATE_STYLES.map(style => style.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate style id");
  for (const style of TEMPLATE_STYLES) {
    assert.ok(style.name && style.short && style.description);
    assert.ok(style.surface && style.surfaceDark && style.ring && style.accentBg);
  }
  for (const category of TEMPLATE_CATEGORIES) {
    assert.equal(recommendedTemplates(category.id)[0].id, category.style);
  }
});

test("unknown template values fail closed without changing the form", () => {
  const form = { title: "My own words", summary: "", story: "", category: "medical", goal_amount: "500" };
  assert.equal(isTemplateCategory("not-a-category"), false);
  assert.equal(isTemplateStyle("not-a-style"), false);
  assert.equal(templateCategory("not-a-category").id, "other");
  assert.equal(templateStyle("not-a-style").id, "clean");
  assert.deepEqual(applyTemplateToForm(form, { category: "not-a-category", template: "nope" }), {
    form: { ...form }, style: "clean",
  });
});

test("a template prefill selects a category but never overwrites typed content", () => {
  const typed = applyTemplateToForm(
    { title: "A real title", summary: "Real summary", story: "Real story", category: "community" },
    { category: "medical" },
  );
  assert.equal(typed.form.category, "medical");
  assert.equal(typed.form.title, "A real title");
  assert.equal(typed.form.summary, "Real summary");
  assert.equal(typed.form.story, "Real story");

  const blank = applyTemplateToForm(
    { title: "", summary: "", story: "", category: "community" },
    { category: "education", withOutline: true },
  );
  assert.equal(blank.form.category, "education");
  assert.match(blank.form.story, /What this is for/);
  assert.match(blank.form.story, /your own words/i);
});

test("writing outlines ask for facts instead of inventing them", () => {
  for (const category of TEMPLATE_CATEGORIES) {
    const outline = templateOutline(category.id);
    assert.ok(outline.length >= 4);
    for (const section of outline) {
      assert.ok(section.heading && section.prompt);
      assert.doesNotMatch(section.prompt, /\$\d|raised|donors|supporters have/i);
    }
    assert.equal(outlineToStory(category.id).split("\n\n").length, outline.length);
  }
});

test("every category has one signature design with a full section order and one choice", () => {
  for (const category of TEMPLATE_CATEGORIES) {
    const design = categoryDesign(category.id);
    assert.ok(design.hero, category.id + " needs a hero treatment");
    assert.ok(design.heroNote, category.id + " needs a hero note");
    // The section order is a permutation of the ten template sections.
    assert.deepEqual([...design.sectionOrder].sort(), [...TEMPLATE_SECTIONS.map((section) => section.id)].sort());
    assert.ok(design.callout?.id && design.callout?.label, category.id + " needs a callout");
    assert.ok(Array.isArray(design.callout.paramKeys) && design.callout.paramKeys.length >= 2);
    for (const key of design.callout.paramKeys) {
      assert.ok(templateParamField(key), category.id + " callout references unknown param " + key);
      assert.equal(templateParamField(key).category, category.id);
    }
    assert.ok(design.choice?.id && design.choice?.label, category.id + " needs one design choice");
    assert.equal(design.choice.options.length, 2, category.id + " has exactly two choice options");
    assert.ok(design.choice.options.every((option) => option.id && option.label));
    assert.equal(resolveDesignChoice(category.id, {}), design.choice.options[0].id, "first option is the default");
    assert.equal(resolveDesignChoice(category.id, { design_choice: { [design.choice.id]: "bogus" } }), design.choice.options[0].id);
  }
  // Unknown categories fail closed to the "other" signature.
  assert.equal(categoryDesign("not-a-category").hero, categoryDesign("other").hero);
  assert.deepEqual(templateParams("not-a-category").map((field) => field.id), templateParams("other").map((field) => field.id));
});

test("per-category parameters are optional, capped, and unique to their category", () => {
  const seen = new Set();
  for (const category of TEMPLATE_CATEGORIES) {
    const fields = templateParams(category.id);
    assert.ok(fields.length >= 2 && fields.length <= 4, category.id + " has 2–4 parameters");
    for (const field of fields) {
      assert.ok(!seen.has(field.id), "duplicate param id " + field.id);
      seen.add(field.id);
      assert.ok(field.label, field.id + " needs a label");
      assert.ok(["text", "select", "number", "yesno", "list"].includes(field.kind), field.id + " has an unknown kind");
      if (field.kind === "text") assert.ok(field.maxLength <= 150, field.id + " is capped");
      if (field.kind === "select") assert.ok(field.options.length >= 2, field.id + " needs options");
      if (field.kind === "list") assert.ok(field.maxItems <= 3 && field.maxLength <= 60, field.id + " list is capped");
    }
  }
  assert.deepEqual(templateParams("emergency").map((field) => field.id), ["urgency", "immediate_need", "household_size"]);
  assert.deepEqual(templateParams("environment").map((field) => field.id), ["project_site", "impact_metric_label", "impact_metric_value", "timeline"]);
  assert.deepEqual(templateParams("disaster_relief").map((field) => field.id), ["disaster_type", "phase", "affected_area"]);
});

test("validateTemplateParams caps, rejects and drops — never invents a parameter", () => {
  assert.deepEqual(validateTemplateParams(null), {});
  assert.deepEqual(validateTemplateParams("nope"), {});
  assert.deepEqual(validateTemplateParams({
    immediate_need: "  " + "x".repeat(150),
    urgency: "Next year",
    household_size: 250,
    volunteers_needed: "yes",
    unknown_key: "injected",
  }), { immediate_need: "x".repeat(100) });
  assert.deepEqual(validateTemplateParams({
    urgency: "Today", household_size: 3, volunteers_needed: true,
    use_of_funds: ["  Rent  ", "", "x".repeat(80), "Fourth", "Fifth"],
    funding_use: "Tuition",
  }), {
    urgency: "Today", household_size: 3, volunteers_needed: true,
    use_of_funds: ["Rent", "x".repeat(60), "Fourth"], funding_use: "Tuition",
  });
  assert.deepEqual(validateTemplateParams({
    grocery_list: "  Milk\nBread  ",
    design_choice: { hero_emphasis: "banner", timeline: "bogus", phase: "Recovery" },
  }), { grocery_list: "Milk\nBread", design_choice: { hero_emphasis: "banner", phase: "Recovery" } });
  assert.deepEqual(validateTemplateParams({ grocery_list: "x".repeat(600) }), { grocery_list: "x".repeat(500) });
});

test("templateCallout renders only owner-entered values, with an honest empty state", () => {
  const empty = templateCallout("emergency", {});
  assert.equal(empty.heading, "What help is needed right now");
  assert.equal(empty.empty, true);
  assert.deepEqual(empty.lines, []);
  const filled = templateCallout("emergency", { urgency: "Today", immediate_need: "Rent", household_size: 4 });
  assert.equal(filled.empty, false);
  assert.deepEqual(filled.lines.map((line) => line.key), ["urgency", "immediate_need", "household_size"]);
  assert.deepEqual(filled.lines.map((line) => line.value), ["Today", "Rent", "4"]);
  // A hidden callout returns null; a hidden line drops just that line.
  assert.equal(templateCallout("animals", { animal_name: "Biscuit", design_choice: { profile_card: "off" } }), null);
  const medicalOff = templateCallout("medical", { care_for: "Mum", recovery_milestone: "Walking", design_choice: { timeline: "off" } });
  assert.deepEqual(medicalOff.lines.map((line) => line.key), ["care_for"]);
  const medicalOn = templateCallout("medical", { care_for: "Mum", recovery_milestone: "Walking", design_choice: { timeline: "on" } });
  assert.deepEqual(medicalOn.lines.map((line) => line.key), ["care_for", "recovery_milestone"]);
  // The disaster phase choice is answered by the phase parameter itself.
  assert.equal(resolveDesignChoice("disaster_relief", { phase: "Recovery" }), "Recovery");
  assert.equal(resolveDesignChoice("disaster_relief", {}), "Immediate response");
  // The business milestone choice hides only that section.
  assert.ok(visibleTemplateSections("business", {}).includes("milestones"));
  assert.ok(!visibleTemplateSections("business", { design_choice: { milestones: "off" } }).includes("milestones"));
  assert.equal(visibleTemplateSections("business", { design_choice: { milestones: "off" } }).length, 9);
});

test("resolveTemplateStyle keeps the signature default unless a look is deliberately picked", () => {
  assert.equal(resolveTemplateStyle("emergency", undefined), "bold");
  assert.equal(resolveTemplateStyle("medical", null), "warm");
  assert.equal(resolveTemplateStyle("other", "editorial"), "editorial");
  assert.equal(resolveTemplateStyle("other", "bogus"), "cosmic");
  assert.equal(validateTemplateStyle("cosmic"), "cosmic");
  assert.equal(validateTemplateStyle("bogus"), null);
});

test("the gallery and editor are linked without publishing anything", () => {
  const app = source("../src/App.jsx");
  const gallery = source("../src/pages/CampaignTemplates.jsx");
  const editor = source("../src/pages/CreateCampaign.jsx");
  assert.match(app, /path="\/templates" element=\{<MemberAccess><CampaignTemplates \/><\/MemberAccess>\}/);
  assert.match(gallery, /\/create\?manual=1&category=\$\{category\}&template=\$\{style\}/);
  assert.match(gallery, /Nothing is published until you decide/);
  assert.match(gallery, /never create donations or testimonials/i);
  assert.match(editor, /isTemplateCategory\(requestedCategory\)/);
  assert.match(editor, /previous\.title \|\| previous\.summary \|\| previous\.story/);
});

test("the homepage and dashboard use the shared prompt and real campaign data", () => {
  const home = source("../src/pages/Home.jsx");
  const dashboard = source("../src/pages/Dashboard.jsx");
  const preview = source("../src/components/campaigns/CampaignTemplatePreview.jsx");
  for (const page of [home, dashboard]) {
    assert.match(page, /PromptComposer/);
    assert.match(page, /min-h-12|ifund-tap|min-h-\[44px\]/);
  }
  // Sprint 3 (2026-11-25): Our Story no longer duplicates the homepage's
  // campaign browsing — real campaign data renders on Discover, and the
  // category grid lives on the campaign templates page. The story page
  // keeps the story copy, hero artwork and platform-support block.
  const discover = source("../src/pages/Discover.jsx");
  assert.match(discover, /listActiveCampaigns/);
  assert.match(discover, /CampaignCard/);
  const templates = source("../src/pages/CampaignTemplates.jsx");
  assert.match(templates, /CampaignCategoryGrid/);
  assert.match(home, /to="\/our-story"/);
  assert.match(dashboard, /AGENT_WORKSPACES\.map/);
  assert.match(dashboard, /AgentIdentityIcon/);
  assert.match(dashboard, /agentToolHref\(role\.identity\)/);
  // Financial areas are placeholders for verified data, never invented values.
  assert.match(preview, /Verified donations appear here once the payment provider confirms them/);
  assert.doesNotMatch(preview, /\$\s?\d[\d,]*\s*(raised|donated)/i);
});

test("pruneTemplateParams drops stale cross-category values and an unpicked grocery list", () => {
  // Emergency fields survive on an emergency campaign; medical fields do not.
  assert.deepEqual(
    pruneTemplateParams(
      { urgency: "Today", immediate_need: "Rent", care_for: "Mum", grocery_list: "Rice" },
      "emergency", ["money"],
    ),
    { urgency: "Today", immediate_need: "Rent" },
  );
  // The grocery list survives only while "groceries" is selected.
  assert.deepEqual(
    pruneTemplateParams({ grocery_list: "Rice, beans" }, "community", ["groceries", "money"]),
    { grocery_list: "Rice, beans" },
  );
  assert.deepEqual(
    pruneTemplateParams({ grocery_list: "Rice, beans" }, "community", ["money"]),
    {},
  );
  // Design choices survive only for the current category's own choice.
  assert.deepEqual(
    pruneTemplateParams({ design_choice: { hero_style: "clean", hero_emphasis: "banner" } }, "other", []),
    { design_choice: { hero_style: "clean" } },
  );
  assert.deepEqual(pruneTemplateParams(null, "community", []), {});
});

test("resolveTemplateStyle falls back to the category signature, never clean", () => {
  for (const category of TEMPLATE_CATEGORIES) {
    assert.equal(resolveTemplateStyle(category.id, ""), category.style);
    assert.equal(resolveTemplateStyle(category.id, "bogus"), category.style);
    assert.equal(resolveTemplateStyle(category.id, category.style), category.style);
  }
});

test("published detail honours the callout layout and the emergency hero banner", () => {
  const detail = source("../src/pages/CampaignDetail.jsx");
  // Paragraph layout renders as a paragraph, not a list.
  assert.match(detail, /detailCallout\.layout === "paragraph"/);
  // The emergency banner renders when the stored choice is "banner".
  assert.match(detail, /showUrgentBanner/);
  assert.match(detail, /Urgent · Emergency assistance/);
  assert.match(detail, /detailDesign\.choice\.id === "hero_emphasis" && detailChoice === "banner"/);
  // The preview falls back to the category signature when no look is picked.
  const preview = source("../src/components/campaigns/CampaignTemplatePreview.jsx");
  assert.match(preview, /templateStyle\(resolveTemplateStyle\(category, template\)\)/);
});

test("a hero design choice changes the rendered look, not just a stored parameter", () => {
  const editor = source("../src/pages/CreateCampaign.jsx");
  // Choosing the "other" category's hero (cosmic/clean) also sets the preview style.
  assert.match(editor, /if\(choice\.effect==="hero" && isTemplateStyle\(optionId\)\)setPreviewStyle\(optionId\);/);
  // A template link that picks a hero style records the matching design choice.
  assert.match(editor, /if\(heroChoice\.effect==="hero" && heroChoice\.options\.some\(option=>option\.id===templateParam\)\)/);
});
