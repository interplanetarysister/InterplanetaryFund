// Repair round 2 (retest 2026-12-18): Apply visibility, Groups parity,
// Connections skeleton counts, sidebar label wrap.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAnalysisReport } from "../src/lib/campaignAnalysisReport.mjs";
import { applyableRecommendation } from "../src/lib/groundedAnalysisApply.mjs";
import { CONNECTION_PLATFORMS } from "../src/lib/connectionCatalog.mjs";

test("analysis findings carry an applyable suggested value", () => {
  const report = buildAnalysisReport({
    id: "c1", title: "Acceptance Retest — delete me",
    summary: "Acceptance testing agent tools.",
    story: "Acceptance testing agent tools for the campaign workspace.",
    category: "other", goal_amount: 100, status: "draft",
  });
  const applyable = report.fixFirst.findings
    .map(f => applyableRecommendation(f)).filter(Boolean);
  assert.ok(applyable.length >= 1,
    "no applyable finding in " + JSON.stringify(report.fixFirst.findings));
});

test("groups stage list includes Slack and Discord secure platforms", () => {
  const secure = CONNECTION_PLATFORMS.filter(p => p.method === "secure")
    .map(p => p.id);
  assert.ok(secure.includes("slack") && secure.includes("discord"));
  const page = readFileSync(new URL("../src/pages/CampaignAnalysis.jsx", import.meta.url), "utf8");
  assert.match(page, /filter\(p => p\.method === "secure"\)/);
  assert.ok(!page.includes(".slice(0, 8)"));
});

test("connections counts skeleton while loading; nav labels wrap", () => {
  const conn = readFileSync(new URL("../src/pages/Connections.jsx", import.meta.url), "utf8");
  assert.equal((conn.match(/aria-busy=\{loading\}/g) || []).length, 4);
  const layout = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
  assert.ok(!layout.includes("ifund-nav-link flex min-h-11 items-center gap-2.5 px-3 py-2.5 text-sm font-semibold whitespace-nowrap"));
});
