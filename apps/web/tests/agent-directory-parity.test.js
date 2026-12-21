import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_WORKSPACES } from "../src/lib/agentWorkspaces.mjs";
import { AGENT_DISPLAY_NAMES, CHAT_AGENT_IDS, agentDisplayName } from "../src/lib/agentRoster.mjs";
const read = path => readFileSync(new URL(path,import.meta.url),"utf8");
const cards = read("../src/pages/AgentsTeam.jsx");
const identities = read("../src/components/agents/AgentIdentityIcon.jsx");
const contract = JSON.parse(read("../../../worker/services/position-contracts.json"));

test("nine specialist roles plus the BEACON front desk remain, with backends consolidated on the member board", () => {
  assert.equal(AGENT_WORKSPACES.length, 10);
  assert.equal(new Set(AGENT_WORKSPACES.map(a=>a.service)).size, 10);
  assert.equal(new Set(AGENT_WORKSPACES.map(a=>a.identity)).size, 10);
  assert.ok(!AGENT_WORKSPACES.some(a=>a.service==="admin_builder_agent"));
  const publicRoles=AGENT_WORKSPACES.filter(a=>!a.consolidatedInto);
  assert.equal(publicRoles.length,5);
  assert.deepEqual(publicRoles.map(a=>a.identity).sort(), ["nexus","orbit","polaris","reach","story"]);
  assert.equal(AGENT_WORKSPACES.find(a=>a.identity==="discover")?.consolidatedInto,"link");
  for (const backend of ["echo","pulse","link","forge"]) {
    assert.equal(AGENT_WORKSPACES.find(a=>a.identity===backend)?.consolidatedInto,"reach");
  }
  assert.match(cards,/filter\(agent => !agent\.consolidatedInto\)/);
  for (const workspace of AGENT_WORKSPACES) {
    assert.match(workspace.service,/^[a-z_]+$/);
    assert.match(workspace.path,/^\/[a-z-]+$/);
    assert.ok(workspace.evidence.length>35);
  }
});

test("Story opens existing authenticated AI workspace instead of fake specialist chat", () => {
  assert.match(cards, /selected === "story"/);
  assert.match(cards, /setShowWriting\(true\)/);
  assert.match(cards, /<StoryAgent[^>]*initialCampaignId=\{selection\.campaignId\}/);
  assert.match(cards, /optional shortcut — asking ZENITH does the same work in one chat/);
});

test("misleading 'builder' and 'financial growth' member labels are corrected", () => {
  assert.match(identities, /orbit: \{ name: "PERIGEE", role: "Finance"/);
  assert.match(identities, /forge: \{ name: "CRUCIBLE", role: "Growth"/);
  assert.match(identities, /story: \{ name: "SAGA", role: "Campaign Writing"/);
  assert.match(identities, /discover: \{ name: "ASTROLABE", role: "Connection Discovery"/);
});

test("display names are renamed while internal agent ids stay unchanged", () => {
  assert.deepEqual(CHAT_AGENT_IDS, ["nexus","reach","story","polaris","orbit","echo","pulse","forge","link","discover"]);
  assert.deepEqual(AGENT_DISPLAY_NAMES, {
    nexus:"ZENITH", reach:"BEACON", story:"SAGA", polaris:"MERIDIAN",
    orbit:"PERIGEE", echo:"RESONANCE", pulse:"AURORA", forge:"CRUCIBLE",
    link:"TETHER", discover:"ASTROLABE",
  });
  for (const [id,name] of Object.entries(AGENT_DISPLAY_NAMES)) {
    assert.equal(agentDisplayName(id), name);
    assert.match(identities, new RegExp(id + ': \\{ name: "' + name + '"'));
  }
  assert.equal(agentDisplayName("unknown"), "a specialist");
});
