import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("What If launched: the prompt-first route is always live, with member gating", () => {
  const dashboard = source("../src/pages/Dashboard.jsx");
  const layout = source("../src/components/Layout.jsx");
  const app = source("../src/App.jsx");
  assert.match(dashboard, /to="\/what-if"/);
  assert.match(dashboard, /to="\/register\?returnTo=%2Fwhat-if"/);
  assert.doesNotMatch(dashboard, /whatIfEnabled/);
  assert.match(layout, /to: "\/what-if", label: "What If\? Engine"/);
  assert.match(layout, /to: "\/missions", label: "My Missions"/);
  assert.doesNotMatch(layout, /WHAT_IF_LAUNCHED/);
  assert.match(app, /path="\/what-if" element=\{<MemberAccess><WhatIfStart\/><\/MemberAccess>\}/);
  assert.match(app, /path="\/missions" element=\{<MemberAccess><MyMissions\/><\/MemberAccess>\}/);
  assert.match(app, /path="\/missions\/:id" element=\{<MemberAccess><MissionWorkspace\/><\/MemberAccess>\}/);
  assert.doesNotMatch(app, /WHAT_IF_ENABLED/);
});

test("manual and draft campaign editor routes are preserved", () => {
  const app = source("../src/App.jsx");
  assert.match(app, /path="\/create" element=\{<MemberAccess><CreateCampaign \/><\/MemberAccess>\}/);
  assert.match(app, /path="\/campaigns\/:id\/edit"/);
  assert.match(app, /path="\/missions\/:id"/);
});
