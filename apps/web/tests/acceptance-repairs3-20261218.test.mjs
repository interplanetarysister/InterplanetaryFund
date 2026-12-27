// Repair round 3 (retest 2026-12-18): Fix-first Preview/Apply was absent
// on a real generated draft. Round 2's test used a 57-char story, which
// masked the root cause: expandStory added nothing once the story was
// already >=1000 chars, dedupe could fall under the apply floor, and
// proof/cover/CTA/social-proof findings carried no suggested value or
// needs-input label at all.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAnalysisReport } from "../src/lib/campaignAnalysisReport.mjs";
import { applyableRecommendation } from "../src/lib/groundedAnalysisApply.mjs";

const PARAS = [
  "Our neighborhood garden has fed local families for three seasons, and this year we want to grow even more fresh food for the people who live nearby.",
  "Volunteers plant, water, weed and harvest together, sharing tools, seeds and knowledge so that anyone who wants to help can take part.",
  "The beds need new soil, replacement tools and a repaired watering system before the next planting season begins in earnest.",
  "Every contribution helps us buy seeds and supplies, keep the paths safe and accessible, and share the harvest fairly with neighbors.",
  "We post regular updates with photos so supporters can see the beds filling in and know exactly how their generosity is being used.",
  "Thank you for caring about fresh food, strong neighbors and a greener block for everyone who calls this place home.",
  "The garden gate is open to everyone on the block, and new volunteers are paired with experienced growers so nobody has to figure it out alone.",
];
const draft = story => ({
  id: "f153c91f-0000-4000-8000-000000000000", owner_id: "owner", status: "draft",
  title: "Acceptance Test Garden", category: "community", goal_amount: 100,
  summary: "A community garden bringing fresh food to local families nearby.",
  story, cover_image_url: "",
});

test("Fix first: every finding is Preview+Apply or labeled needs-input", () => {
  for (const story of [PARAS.join(" "), PARAS.join("\n\n"),
      PARAS.join(" ") + " We are guaranteed to succeed 100% of the time."]) {
    const report = buildAnalysisReport(draft(story));
    assert.ok(report.fixFirst.findings.length >= 4);
    for (const finding of report.fixFirst.findings) {
      const applyable = applyableRecommendation(finding);
      assert.ok(applyable || finding.needsInput,
        finding.id + " has neither Apply nor needs-input: " + JSON.stringify(finding));
      if (applyable) assert.ok(String(applyable.value).length > 0);
    }
    const byId = Object.fromEntries(report.fixFirst.findings.map(f => [f.id, f]));
    // The six retest finding types.
    assert.ok(applyableRecommendation(byId.budget_clarity), "funding use applyable");
    assert.ok(applyableRecommendation(byId.story_paragraph_format), "story structure applyable");
    assert.ok(applyableRecommendation(byId.call_to_action), "CTA applyable");
    assert.equal(byId.cover_image.needsInput, true, "first image needs-input");
    if (byId.claim_evidence) assert.equal(byId.claim_evidence.needsInput, true, "proof needs-input");
    if (byId.social_proof) assert.ok(applyableRecommendation(byId.social_proof), "social proof applyable");
  }
});

test("analysis page renders Preview, Apply and needs-input label", () => {
  const page = readFileSync(new URL("../src/pages/CampaignAnalysis.jsx", import.meta.url), "utf8");
  assert.match(page, /Preview suggested \{applyable\.field\}/);
  assert.match(page, /aria-label=\{"Apply suggestion: " \+ finding\.title\}/);
  assert.match(page, /finding\.needsInputReason/);
});

test("cover tool avoids same-zone self-fetch and retries 522", () => {
  const tool = readFileSync(new URL("../../../worker/agents/campaignCoverTool.mjs", import.meta.url), "utf8");
  assert.match(tool, /IFUND_IMAGE_STUDIO\?\.fetch/);
  assert.match(tool, /routeImageStudio\(request/);
  // The current isolated worker writes R2 directly and registers through
  // the owner RPC; the old helper attempted same-zone upload.
  assert.match(tool, /uploadRoute="in-process-r2"/);
  assert.match(tool, /bucket.put\(key,bytes/);
  assert.match(tool, /api.rpc\("ifund_register_public_cover_object"/);
  assert.match(tool, /attached=await readAttached\(\)/);
  // Round 4: 502 (lettering exhausted) is definitive — no allowance-burning retry.
  assert.match(tool, /\[503,504,522\]/);
  assert.match(tool, /route="in-process"/);
});

test("sidebar nav cannot overflow horizontally", () => {
  const nav = readFileSync(new URL("../src/components/ScrollableNav.jsx", import.meta.url), "utf8");
  assert.match(nav, /overflow-x-hidden/);
  const css = readFileSync(new URL("../src/styles/nav-stage.css", import.meta.url), "utf8");
  assert.match(css, /\.ifund-sidebar-nav \{ overflow-x: hidden;/);
});
