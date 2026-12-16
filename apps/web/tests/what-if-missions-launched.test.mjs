import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const srcRoot = fileURLToPath(new URL("../src/", import.meta.url));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(jsx?|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

// 2026-12-02: What If? / Missions launched by removing the compile-time
// gate. The flag was a build-time inline no production build set, so
// /what-if and /missions redirected away while the workspace, the voice
// assistant and the campaign wizard still linked to them. These tests pin
// the launched state: no gate left anywhere, every link resolves to a real
// route, and the Agents-page copy no longer promises the disabled shared
// team context.

test("no What If? build-time gate remains anywhere in the web source", () => {
  const offenders = [];
  for (const file of walk(srcRoot)) {
    const text = readFileSync(file, "utf8");
    if (/VITE_IFUND_WHAT_IF_ENABLED/.test(text)) offenders.push(path.relative(srcRoot, file));
    if (/WHAT_IF_ENABLED|WHAT_IF_LAUNCHED|whatIfEnabled/.test(text)) offenders.push(path.relative(srcRoot, file));
  }
  assert.deepEqual(offenders, []);
});

test("What If and Missions routes render the real pages with member gating, never a redirect", () => {
  const app = read("../src/App.jsx");
  assert.match(app, /path="\/what-if" element=\{<MemberAccess><WhatIfStart\/><\/MemberAccess>\} \/>/);
  assert.match(app, /path="\/missions" element=\{<MemberAccess><MyMissions\/><\/MemberAccess>\} \/>/);
  assert.match(app, /path="\/missions\/:id" element=\{<MemberAccess><MissionWorkspace\/><\/MemberAccess>\} \/>/);
  const routeLines = app.split("\n").filter((line) => /path="\/(?:what-if|missions(?:\/:id)?)"/.test(line));
  assert.equal(routeLines.length, 3);
  for (const line of routeLines) assert.doesNotMatch(line, /Navigate/);
});

test("every in-app link into What If / Missions resolves to a declared live route", () => {
  const app = read("../src/App.jsx");
  const declared = new Set([...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((row) => row[1]));
  assert.ok(declared.has("/what-if"));
  assert.ok(declared.has("/missions"));
  assert.ok(declared.has("/missions/:id"));
  const workspace = read("../src/pages/CampaignWorkspace.jsx");
  assert.match(workspace, /to="\/missions"/);
  assert.match(workspace, /to="\/what-if"/);
  assert.match(workspace, /to=\{`\/missions\/\$\{encodeURIComponent\(mission\.id\)\}`\}/);
  const panel = read("../src/components/agents/AgentSidePanel.jsx");
  assert.match(panel, /navigate\("\/what-if",\{state:\{prompt:goal,source:"nexus-voice"\}\}\)/);
  const creator = read("../src/pages/CreateCampaign.jsx");
  assert.match(creator, /to="\/what-if"/);
  const layout = read("../src/components/Layout.jsx");
  assert.match(readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8"), /to: "\/what-if", label: "What If\?"/); // Slice 3: plain label, nav model
  assert.match(readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8"), /to: "\/missions", label: "My Missions"/); // Slice 3 nav model
  const dashboard = read("../src/pages/Dashboard.jsx");
  assert.match(dashboard, /to="\/what-if"/);
  assert.match(dashboard, /to="\/missions"/);
  const fund = read("../src/pages/FundYourMission.jsx");
  assert.match(fund, /to="\/what-if"/);
  assert.match(fund, /to="\/missions"/);
});

test("What If and Missions pages call the live missions API", () => {
  const start = read("../src/pages/WhatIfStart.jsx");
  assert.match(start, /from "@\/api\/missions"/);
  assert.match(start, /exploreMission|createMission/);
  const list = read("../src/pages/MyMissions.jsx");
  assert.match(list, /from "@\/api\/missions"/);
  assert.match(list, /listMissions/);
  const workspace = read("../src/pages/MissionWorkspace.jsx");
  assert.match(workspace, /from "@\/api\/missions"/);
  const api = read("../src/api/missions.js");
  assert.match(api, /\/api\/missions\/explore/);
  assert.match(api, /\/api\/missions\/plan/);
});

test("bare campaign creation still enters through the What If prompt flow", () => {
  const creator = read("../src/pages/CreateCampaign.jsx");
  assert.match(creator, /if \(!draftId && params\.get\("manual"\) !== "1" && !params\.has\("mission"\) && !params\.has\("agentAdvice"\)\)/);
  assert.match(creator, /return <Navigate to="\/what-if" replace \/>/);
  assert.doesNotMatch(creator, /VITE_IFUND_WHAT_IF_ENABLED/);
});

test("Agents page shared-context copy matches the live team-context runtime", () => {
  // Team context is live at runtime since 2026-11-26 (see
  // TEAM_CONTEXT_POLICY.availableAtRuntime and
  // docs/operations/20261126_live_agent_autonomy_checkpoint.md), so the
  // page promises shared context again instead of the stale
  // "not enabled yet" copy.
  const page = read("../src/pages/AgentsTeam.jsx");
  assert.match(page, /every agent on your team can use the shared context/);
  assert.doesNotMatch(page, /Shared team context not enabled yet/);
  assert.doesNotMatch(page, /each conversation stays with the agent you asked/);
});
