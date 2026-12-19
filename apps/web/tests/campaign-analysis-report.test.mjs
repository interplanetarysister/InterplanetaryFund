import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANALYSIS_STAGES, analysisHref, buildAnalysisReport, missionToAnalysisSubject } from "../src/lib/campaignAnalysisReport.mjs";
import { calculateCampaignReadiness } from "../src/lib/campaignReadinessScore.mjs";
import { pageTitle } from "../src/lib/pageMeta.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
const fixture = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Help the neighborhood kids build a lemonade stand",
  summary: "Children in our neighborhood want to sell lemonade this summer and learn how a small business works, with adult supervision and a simple budget for supplies and permits.",
  story: "Our kids asked to run a lemonade stand this summer because they want to learn how earning money works. The budget covers lemons, cups and a permit, and funds will be tracked by a parent.\n\nWe will post an update every week on progress and costs. Any extra money goes to school supplies for the group, and supporters can see the timeline before the first sale day arrives.",
  category: "business",
  goal_amount: 250,
  cover_image_url: "",
  status: "draft",
};

test("report has six named+numbered stages in order", () => {
  assert.deepEqual(ANALYSIS_STAGES.map(s => [s.n, s.name]), [
    [1, "Ratings"], [2, "Fix first"], [3, "Funding options"],
    [4, "Your next steps"], [5, "Groups & accounts"], [6, "Ask NEXUS"],
  ]);
});

test("ratings match the readiness scorer exactly, with disclosure", () => {
  const report = buildAnalysisReport(fixture);
  const scorer = calculateCampaignReadiness(fixture, { sharingPlan: false });
  assert.equal(report.ratings.total, scorer.total);
  assert.equal(report.ratings.max, 100);
  assert.equal(report.ratings.rows.length, 7);
  assert.deepEqual(report.ratings.rows.map(r => [r.key, r.earned, r.max]),
    scorer.rows.map(r => [r.key, r.earned, r.max]));
  assert.match(report.ratings.disclosure, /not a statistically validated chance/);
  assert.ok(report.ratings.rows.every(r => r.pct >= 0 && r.pct <= 100));
  // Sharing plan is self-declared and moves only the sharing category.
  const shared = buildAnalysisReport(fixture, { sharingPlan: true });
  assert.equal(shared.ratings.total, report.ratings.total + 10);
});

test("fix-first carries editorial findings + strategy checks with field deep links", () => {
  const strategyRow = { campaign_id: fixture.id, has_clear_title: true, has_summary: true, has_story: true, has_goal: true, has_cover_reference: false };
  const report = buildAnalysisReport(fixture, { strategyRow });
  assert.equal(report.fixFirst.checks.length, 5);
  assert.equal(report.fixFirst.checks.find(c => c.key === "has_cover_reference").present, false);
  assert.equal(report.fixFirst.checksUnavailable, false);
  for (const finding of report.fixFirst.findings)
    assert.match(finding.field, /^campaign-(title|summary|story|goal|cover|category|sharing-plan)$/);
  // Missing RPC row is reported, never fabricated.
  const noRpc = buildAnalysisReport(fixture);
  assert.equal(noRpc.fixFirst.checks, null);
  assert.equal(noRpc.fixFirst.checksUnavailable, true);
});

test("funding stage reuses all 8 goal channels without invented money", () => {
  const report = buildAnalysisReport(fixture);
  assert.equal(report.funding.channels.length, 8);
  assert.ok(report.funding.channels.every(c => c.confirmedAmount === 0));
  assert.match(report.funding.disclaimer, /not vetted matches, eligibility decisions/);
  assert.equal(report.target, 250);
});

test("next steps are a numbered checklist from tips + channels", () => {
  const report = buildAnalysisReport(fixture);
  assert.ok(report.steps.length >= 3 && report.steps.length <= 8);
  assert.deepEqual(report.steps.map(s => s.n), report.steps.map((_, i) => i + 1));
  assert.ok(report.steps.some(s => s.stage === 3 && s.route));
  assert.equal(report.steps.at(-1).stage, 5);
});

test("mission variant reuses the shell without scoring cover/goal as zero", () => {
  const subject = missionToAnalysisSubject({
    id: fixture.id, title: "Learn to bake for the market", goal_type: "business",
    desired_outcome: "Sell baked goods at the weekend market.", original_prompt: "I want to start small.",
    summary: "",
  });
  const report = buildAnalysisReport(subject, { kind: "mission" });
  assert.deepEqual(report.ratings.rows.map(r => r.key), ["title", "summary", "story", "purpose", "category"]);
  assert.equal(report.ratings.max, 75);
  assert.equal(report.fixFirst.checksUnavailable, false);
  assert.equal(report.funding.channels.length, 8);
});

test("routes are member-gated, owner-loaded, and titled", () => {
  const app = read("../src/App.jsx");
  assert.match(app, /path="\/campaigns\/:id\/analysis" element=\{<MemberAccess><CampaignAnalysis \/><\/MemberAccess>\}/);
  assert.match(app, /path="\/missions\/:id\/analysis" element=\{<MemberAccess><CampaignAnalysis kind="mission" \/><\/MemberAccess>\}/);
  const page = read("../src/pages/CampaignAnalysis.jsx");
  assert.match(page, /loadOwnerCampaign\(client, id\)/);
  assert.match(page, /loadMission\(client, id\)/);
  assert.match(page, /ifund_owner_campaign_strategy_readiness/);
  assert.match(page, /\/api\/public\/opportunity-sources/);
  assert.match(page, /listPublicCommunities\(\)/);
  assert.match(page, /connectionCapabilityReadiness/);
  assert.match(page, /Nothing is auto-joined/);
  assert.doesNotMatch(page, /joinGroup|autoJoin|postToProvider/);
  assert.equal(pageTitle("/campaigns/abc/analysis"), "Analysis Report");
  assert.equal(pageTitle("/missions/abc/analysis"), "Analysis Report");
  assert.equal(analysisHref("campaign", "a b"), "/campaigns/a%20b/analysis");
  assert.equal(analysisHref("mission", "x"), "/missions/x/analysis");
});

test("Analyze entry points exist on My Campaigns, Workspace, Dashboard, Mission, Strategy", () => {
  for (const file of ["../src/pages/MyCampaigns.jsx", "../src/pages/CampaignWorkspace.jsx",
    "../src/pages/Dashboard.jsx", "../src/pages/MissionWorkspace.jsx", "../src/pages/CampaignStrategy.jsx"])
    assert.match(read(file), /<AnalyzeButton/, file);
  const button = read("../src/components/campaigns/AnalyzeButton.jsx");
  assert.match(button, /min-h-11/);
  assert.match(button, /analysis-analyze-button/);
});

test("stage colors meet contrast in both themes (computed)", () => {
  // Slice 3: stage tokens moved to the stage kit stylesheet; entry-field
  // rules remain in analysis-report.css (checked below via fieldCss).
  const css = read("../src/styles/nav-stage.css");
  const fieldCss = read("../src/styles/analysis-report.css");
  const lum = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const light = [...css.matchAll(/^\.ifund-stage-(\d) \{ --stage: (#[0-9a-f]{6}); \}/gm)];
  const dark = [...css.matchAll(/\.dark \.ifund-stage-(\d)[^{]*\{ --stage: (#[0-9a-f]{6}); \}/g)];
  assert.equal(light.length, 6);
  assert.equal(dark.length, 6);
  for (const [, , hex] of light) {
    assert.ok(ratio("#ffffff", hex) >= 4.5, `light badge text on ${hex}`);
    assert.ok(ratio(hex, "#ffffff") >= 3, `light outline ${hex} vs card`);
  }
  for (const [, , hex] of dark) {
    assert.ok(ratio("#080c19", hex) >= 4.5, `dark badge text on ${hex}`);
    assert.ok(ratio(hex, "#131c30") >= 3, `dark outline ${hex} vs card`);
  }
  // Entry fields reuse the strengthened --input boundary + theme tokens.
  assert.match(fieldCss, /\.analysis-field \{[^}]*border: 2px solid hsl\(var\(--input\)\)/);
  assert.match(fieldCss, /\.analysis-field::placeholder \{ color: hsl\(var\(--muted-foreground\)\)/);
});

test("overview gives actionable prioritized evidence and ignores mismatched strategy rows", () => {
  const r=buildAnalysisReport(fixture,{strategyRow:{campaign_id:"another-campaign",has_story:true}});
  assert.equal(r.overview.completenessPct,Math.round(r.ratings.total*100/r.ratings.max));
  assert.equal(r.overview.priority.field,r.ratings.tips[0].field);
  assert.match(r.overview.fundingEvidence,/not verified/);
  assert.equal(r.fixFirst.checks,null);
  assert.equal(r.fixFirst.checksUnavailable,true);
});
