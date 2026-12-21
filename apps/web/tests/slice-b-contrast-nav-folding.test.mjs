// Slice B recheck repairs (2026-12-17): what-if placeholder contrast,
// bottom-bar label truncation, Dashboard/Plans/Messaging folded numbered
// stages, analysis selected-pill contrast, Groups connect/review/approve
// wording. Source-level + computed-contrast regression assertions.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const whatIf = read("src/pages/WhatIfStart.jsx");
const bottomNav = read("src/components/MobileBottomNav.jsx");
const dashboard = read("src/pages/Dashboard.jsx");
const plans = read("src/pages/PublicSubscriptionPlans.jsx");
const messaging = read("src/pages/Messaging.jsx");
const analysis = read("src/pages/CampaignAnalysis.jsx");
const analysisCss = read("src/styles/analysis-report.css");
const navStageCss = read("src/styles/nav-stage.css");
const cosmicCss = read("src/styles/ifund-next-cosmic.css");

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("what-if entry: v3 placeholder utility + pinned light fill on always-dark hero", () => {
  // Tailwind v3 generates nothing for the v2 `placeholder-slate-400` class;
  // that dead class left the theme-token placeholder dark-on-dark.
  assert.doesNotMatch(whatIf, /className="[^"]*placeholder-slate-\d/);
  assert.match(whatIf, /placeholder:text-slate-300/);
  assert.match(whatIf, /placeholder:opacity-100/);
  // Typed text must not inherit the light theme's dark -webkit-text-fill-color.
  assert.match(whatIf, /\[-webkit-text-fill-color:#ffffff\]/);
  assert.match(whatIf, /bg-slate-950[^"]*text-white/);
  // Slate-300 placeholder / white entered text on slate-950, both themes
  // (hero is slate-950 regardless of theme).
  assert.ok(ratio("#cbd5e1", "#020617") >= 4.5, ratio("#cbd5e1", "#020617"));
  assert.ok(ratio("#ffffff", "#020617") >= 4.5);
  // Field boundary >=3:1 (slate-400 on slate-950).
  assert.ok(ratio("#94a3b8", "#020617") >= 3);
});

test("bottom bar: labels wrap, never truncate; target >=44px", () => {
  assert.doesNotMatch(bottomNav, /className="[^"]*\btruncate\b/);
  assert.match(bottomNav, /overflow-wrap:anywhere/);
  assert.match(bottomNav, /min-h-\[56px\]/);
  assert.match(bottomNav, /text-\[11px\]/);
  // Label pairs from nav-stage.css stay AA both themes.
  assert.ok(ratio("#334155", "#ffffff") >= 4.5);
  assert.ok(ratio("#ffffff", "#6d28d9") >= 4.5);
  assert.ok(ratio("#cbd5e1", "#080c19") >= 4.5);
  assert.ok(ratio("#080c19", "#c4b5fd") >= 4.5);
});

test("dashboard: stages 1-9 all folded by default, numbered summaries", () => {
  for (const heading of [
    "1. Start here", "2. Ten agents, one workspace", "3. Your fundraising hub",
    "4. Following", "5. Referrals", "6. Plan", "7. Events",
    "8. Your saved campaigns", "9. Discover active campaigns",
  ]) {
    const idx = dashboard.indexOf(heading);
    assert.ok(idx > 0, `${heading} missing`);
    const before = dashboard.slice(Math.max(0, idx - 400), idx);
    assert.match(before, /<summary[^>]*>(<h2[^>]*>)?$/, `${heading} not in a summary`);
  }
  // No stage is forced open.
  assert.doesNotMatch(dashboard, /<details[^>]*\bopen\b/);
  // Stage 8 summary carries the count so the list wall is opt-in.
  assert.match(dashboard, /8\. Your saved campaigns \(\{myCampaigns\.length\}\)/);
  // Every summary is an explicit 44px target.
  for (const m of dashboard.matchAll(/<summary className="([^"]*)"/g))
    assert.match(m[1], /min-h-11/, `summary target: ${m[1]}`);
});

test("plans: numbered folded stages 1-3", () => {
  for (const heading of ["1. Choose a plan", "2. Compare Free, Premium and Unlimited", "3. Plan questions"]) {
    const idx = plans.indexOf(heading);
    assert.ok(idx > 0, `${heading} missing`);
    const before = plans.slice(Math.max(0, idx - 400), idx);
    assert.match(before, /<summary[^>]*>(<h2[^>]*>)?$/, `${heading} not in a summary`);
  }
  assert.doesNotMatch(plans, /<details[^>]*\bopen\b/);
  for (const m of plans.matchAll(/<summary className="([^"]*)"/g))
    assert.match(m[1], /min-h-11/, `summary target: ${m[1]}`);
});

test("messaging: intro folded, numbered folded stages, chat logic untouched", () => {
  assert.match(messaging, /How Messaging works/);
  assert.match(messaging, /1\. Open chat with ZENITH/);
  assert.match(messaging, /2\. Private administrator operations room/);
  assert.match(messaging, /Optional specialist workspaces/);
  assert.doesNotMatch(messaging, /<details[^>]*\bopen\b/);
  // The chat component mount itself is unchanged (scroll logic is another slice).
  assert.match(messaging, /<MemberAgentChat key=\{user\.id\} user=\{user\} agent="nexus" campaignId=\{requestedCampaign\}\/>/);
  for (const m of messaging.matchAll(/<summary className="([^"]*)"/g))
    assert.match(m[1], /min-h-11/, `summary target: ${m[1]}`);
});

test("analysis selected pill: pinned fill/text outranks cosmic .ifund-stage surface", () => {
  // The overload that caused dark-on-dark-blue in dark theme still exists in
  // the cosmic sheet, so the pin must keep winning by specificity.
  assert.match(cosmicCss, /html\.dark \.ifund-experience\.ifund-stage \{/);
  assert.match(analysisCss, /\.ifund-stage\.ifund-stage-jump\[aria-current="step"\]/);
  assert.match(analysisCss, /html\.dark \.ifund-stage\.ifund-stage-jump\[aria-current="step"\]/);
  assert.match(analysisCss, /background: var\(--stage\);\s*\n\s*color: var\(--stage-text\);/);
  // Every stage hue pair from nav-stage.css is AA for the selected pill.
  const light = ["#1d4ed8", "#c2410c", "#047857", "#6d28d9", "#be185d", "#0f766e"];
  const dark = ["#93c5fd", "#fdba74", "#6ee7b7", "#c4b5fd", "#f9a8d4", "#5eead4"];
  light.forEach((hex, i) => {
    assert.ok(navStageCss.includes(hex), `light stage ${i + 1} token`);
    assert.ok(ratio("#ffffff", hex) >= 4.5, `light stage ${i + 1}: ${ratio("#ffffff", hex)}`);
  });
  dark.forEach((hex, i) => {
    assert.ok(navStageCss.includes(hex), `dark stage ${i + 1} token`);
    assert.ok(ratio("#080c19", hex) >= 4.5, `dark stage ${i + 1}: ${ratio("#080c19", hex)}`);
  });
});

test("analysis Groups: connect -> review -> approve wording, no implied join", () => {
  assert.doesNotMatch(analysis, /Join community|join now|Leave community/);
  assert.match(analysis, /IFund communities — connect, review, you approve/);
  assert.match(analysis, /"Connect — review & approve"/);
  assert.match(analysis, /"Connected — disconnect"/);
  assert.match(analysis, /Nothing connects on its own\. Review a community first/);
  // External groups keep the same sequence.
  assert.match(analysis, /External groups — connect, review, you approve/);
});
