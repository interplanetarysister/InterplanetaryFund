// Acceptance repairs round 4, item 3: Grounded Analysis "Fix first"
// findings of types CTA (call_to_action), social proof (social_proof) and
// proof (claim_evidence) must render Apply-with-preview or a needs-input
// label exactly like title/summary/story/cover findings do. Synthetic
// subjects only — no findings are fabricated in production code.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAnalysisReport } from "../src/lib/campaignAnalysisReport.mjs";
import { applyableRecommendation } from "../src/lib/groundedAnalysisApply.mjs";

const base = {
  id: "f153c91f-0000-4000-8000-000000000000", owner_id: "owner", status: "draft",
  title: "Acceptance Test Garden", category: "community", goal_amount: 500,
  summary: "A community garden bringing fresh food to local families nearby.",
  cover_image_url: "https://example.invalid/cover.jpg",
};
const byId = report => Object.fromEntries(report.fixFirst.findings.map(f => [f.id, f]));
// Long, clean story with neither a CTA nor a supporter invitation.
const PLAIN = [
  "Our neighborhood garden has fed local families for three seasons, and this year the beds need new soil, replacement tools and a repaired watering system before planting begins.",
  "Volunteers plant, water, weed and harvest together through the spring and summer, sharing tools and seeds so anyone on the block can take part in the work.",
  "The budget covers soil, lumber for two raised beds, a hose reel and seeds for tomatoes, beans, greens and herbs that grow well in this climate.",
  "Harvests are weighed at the gate each Saturday morning and recorded in a notebook that any neighbor can read during open hours at the garden.",
  "The gate is open every day, paths are kept clear for wheelchairs and strollers, and experienced growers pair with newcomers for their first season.",
  "By autumn the beds are covered for winter, tools are cleaned and stored, and the crew plans next year over soup made from the last harvest.",
].join("\n\n");

test("CTA finding is Preview+Apply with a concrete story value", () => {
  // Social-proof words present, CTA words absent -> only CTA of the three.
  const story = PLAIN + "\n\nSupporters follow along here, and updates will be posted as each milestone is reached.";
  const finding = byId(buildAnalysisReport({ ...base, story })).call_to_action;
  assert.ok(finding, "call_to_action present");
  const applyable = applyableRecommendation(finding);
  assert.ok(applyable, "CTA applyable: " + JSON.stringify(finding));
  assert.equal(applyable.field, "story");
  assert.ok(applyable.value.length >= 1000 && applyable.value.length <= 15000);
  assert.match(applyable.value, /Please help today: give what you can, share this page/);
  assert.ok(applyable.value.startsWith(story), "preview keeps the owner's story verbatim");
  assert.equal(finding.needsInput, undefined);
});

test("social-proof finding is Preview+Apply and invents no proof", () => {
  // CTA words present, social-proof words absent -> only social of the three.
  const story = PLAIN + "\n\nPlease help today: give what you can and share this page with people who care.";
  const finding = byId(buildAnalysisReport({ ...base, story })).social_proof;
  assert.ok(finding, "social_proof present");
  const applyable = applyableRecommendation(finding);
  assert.ok(applyable, "social proof applyable: " + JSON.stringify(finding));
  assert.equal(applyable.field, "story");
  assert.ok(applyable.value.length >= 1000 && applyable.value.length <= 15000);
  assert.ok(applyable.value.startsWith(story));
  // The only "proof" offered is an explicit edit-me placeholder.
  assert.match(applyable.value, /\[Edit to add a real quote or milestone from a supporter, with their permission\.\]/);
  assert.equal(finding.needsInput, undefined);
});

test("proof (claim_evidence) finding is needs-input, never Apply", () => {
  const story = PLAIN + "\n\nPlease help today: give what you can and share this page. Supporters follow along, and updates will mark each milestone. We are guaranteed to succeed 100% of the time.";
  const finding = byId(buildAnalysisReport({ ...base, story })).claim_evidence;
  assert.ok(finding, "claim_evidence present");
  assert.equal(applyableRecommendation(finding), null);
  assert.equal(finding.suggestedValue, undefined);
  assert.equal(finding.needsInput, true);
  assert.match(finding.needsInputReason, /^Needs your input: only you can verify or remove/);
});

test("all three together: CTA + social Apply, proof needs-input", () => {
  const story = PLAIN + "\n\nWe are guaranteed to succeed 100% of the time.";
  const found = byId(buildAnalysisReport({ ...base, story }));
  assert.ok(applyableRecommendation(found.call_to_action), "CTA applyable");
  assert.ok(applyableRecommendation(found.social_proof), "social applyable");
  assert.equal(found.claim_evidence.needsInput, true, "proof needs-input");
  assert.equal(applyableRecommendation(found.claim_evidence), null);
});

test("short story: CTA/social still applyable (padded to the story floor)", () => {
  const found = byId(buildAnalysisReport({ ...base,
    story: "Our garden grows food for the block and needs new soil this spring." }));
  for (const id of ["call_to_action", "social_proof"]) {
    const applyable = applyableRecommendation(found[id]);
    assert.ok(applyable, id + " applyable on a short story");
    assert.ok(applyable.value.length >= 1000 && applyable.value.length <= 15000);
  }
});

test("near-limit story: CTA/social are Apply within limits or labeled needs-input, never bare", () => {
  const story = ("The garden beds need soil, water and steady care from the neighborhood crew each week. ".repeat(175)).slice(0, 14950);
  const found = byId(buildAnalysisReport({ ...base, story }));
  for (const id of ["call_to_action", "social_proof"]) {
    assert.ok(found[id], id + " present");
    const applyable = applyableRecommendation(found[id]);
    assert.ok(applyable || found[id].needsInput, id + " labeled");
    if (applyable) assert.ok(applyable.value.length <= 15000);
  }
});

test("crowded report: cap never slices off CTA, social proof, proof or cover", () => {
  // Many editorial/wide findings at once; extras used to be appended last
  // and dropped by the 8-finding cap.
  const messy = { ...base, title: "  garden  garden fund!!",
    summary: "Fresh food for neighbors nearby. Fresh food for neighbors nearby.",
    cover_image_url: "",
    story: "Fresh food for neighbors nearby. " + "word ".repeat(300) +
      "We are guaranteed 100% success!!!  Double  spaces here. ".repeat(3) };
  const report = buildAnalysisReport(messy);
  assert.ok(report.fixFirst.findings.length <= 8);
  const found = byId(report);
  assert.ok(applyableRecommendation(found.call_to_action), "CTA survives the cap, applyable");
  assert.ok(applyableRecommendation(found.social_proof), "social proof survives the cap, applyable");
  assert.equal(found.claim_evidence?.needsInput, true, "proof survives the cap, needs-input");
  assert.equal(found.cover_image?.needsInput, true, "cover survives the cap, needs-input");
  for (const finding of report.fixFirst.findings)
    assert.ok(applyableRecommendation(finding) || finding.needsInput,
      finding.id + " has neither Apply nor needs-input");
});

test("mission subject: same mapping (page gates Apply to draft campaigns)", () => {
  const story = PLAIN + "\n\nWe are guaranteed to succeed 100% of the time.";
  const found = byId(buildAnalysisReport({ ...base, story }, { kind: "mission" }));
  assert.ok(applyableRecommendation(found.call_to_action));
  assert.ok(applyableRecommendation(found.social_proof));
  assert.equal(found.claim_evidence.needsInput, true);
  assert.equal(found.cover_image, undefined, "missions have no cover finding");
});

test("analysis page renders the mapping generically for every finding type", () => {
  const page = readFileSync(new URL("../src/pages/CampaignAnalysis.jsx", import.meta.url), "utf8");
  // One shared render path, no per-type switch that could skip these types.
  assert.match(page, /report\.fixFirst\.findings\.map\(finding => \{/);
  assert.match(page, /const applyable = canApply \? applyableRecommendation\(finding\) : null;/);
  assert.match(page, /Preview suggested \{applyable\.field\}/);
  assert.match(page, /aria-label=\{"Apply suggestion: " \+ finding\.title\}/);
  assert.match(page, /\{!applyable && finding\.needsInput && <p[^>]*>\{finding\.needsInputReason/);
  assert.match(page, /Preview and Apply are available to the owner on a draft campaign\./);
  assert.doesNotMatch(page, /call_to_action|social_proof|claim_evidence/);
});
