import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

// CampaignStrategy, Atlas and CommunicationsWorkspace render only
// embedded (AgentsTeam strategy/communications panels, AnalyticsCenter
// analysis/atlas views, Discover Atlas section) under a host heading,
// so their titles are h2 and subsections one level deeper — never a
// second h1 (same class as the embedded story panel).
const panels = [
  ["CampaignStrategy", /<h2 className="text-3xl font-bold">Strategy workspace<\/h2>/],
  ["Atlas", /<h2 className="font-display text-3xl font-bold sm:text-4xl">Your campaigns across America and beyond<\/h2>/],
  ["CommunicationsWorkspace", /<h2 className="text-3xl font-bold">RESONANCE · Communications workspace<\/h2>/],
];

for (const [name, title] of panels) {
  test(`${name} is an embedded panel with h2 title, no main/h1`, () => {
    const source = read(`../src/pages/${name}.jsx`);
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.doesNotMatch(source, /<h1[\s>]/);
    assert.match(source, title);
  });
}

test("panel subsections sit below the panel h2", () => {
  const strategy = read("../src/pages/CampaignStrategy.jsx");
  assert.match(strategy, /<h3 className="text-lg font-semibold">/);
  assert.match(strategy, /<h4 className="font-semibold">MERIDIAN · Writing improvements<\/h4>/);
  const atlas = read("../src/pages/Atlas.jsx");
  assert.match(atlas, /<h3>Where campaigns are located<\/h3>/);
  assert.match(atlas, /<h3 className="text-xl font-semibold">Campaign locations<\/h3>/);
  const comms = read("../src/pages/CommunicationsWorkspace.jsx");
  assert.match(comms, /<h3 className="text-lg font-semibold">Review & approvals<\/h3>/);
  assert.match(comms, /<h3 className="text-xl font-semibold">Saved messages and in-app delivery<\/h3>/);
});

test("panels stay embedded-only (no standalone route)", () => {
  // If a standalone route is ever added, the demotion must be revisited.
  assert.doesNotMatch(app, /element=\{<CampaignStrategy/);
  assert.doesNotMatch(app, /element=\{<CommunicationsWorkspace/);
  assert.doesNotMatch(app, /element=\{<Atlas/);
  assert.match(read("../src/pages/AgentsTeam.jsx"), /memberTabPanel\("strategy", <CampaignStrategy \/>\)/);
  assert.match(read("../src/pages/AgentsTeam.jsx"), /memberTabPanel\("communications", <CommunicationsWorkspace \/>\)/);
  assert.match(read("../src/pages/AnalyticsCenter.jsx"), /<Atlas\/>/);
  assert.match(read("../src/pages/Discover.jsx"), /<Atlas \/>/);
});
