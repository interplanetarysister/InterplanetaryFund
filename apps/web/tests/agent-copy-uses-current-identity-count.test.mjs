import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("agent source comments do not claim the obsolete seven-identity team", () => {
  const board = read("../src/pages/AgentsTeam.jsx");
  const layout = read("../src/components/Layout.jsx");
  const identities = read("../src/components/agents/AgentIdentityIcon.jsx");

  assert.doesNotMatch(board, /seven[- ](?:agent|specialist)/i);
  assert.doesNotMatch(layout, /seven[- ](?:agent|specialist)/i);
  assert.match(identities, /nexus:[\s\S]*discover:/);
  assert.match(board, /specialists are the functioning team behind ZENITH/);
});

test("visible agent copy describes the single ZENITH chat and its team", () => {
  const board = read("../src/pages/AgentsTeam.jsx");
  const panel = read("../src/components/agents/AgentSidePanel.jsx");

  assert.match(board, /one chat with ZENITH, a whole specialist team behind it/);
  assert.match(board, /publishing, sending, submissions and money always stop for your go-ahead/);
  assert.doesNotMatch(board, /Pick a specialist|Who should answer/);
  assert.doesNotMatch(board, /open a conversation that stays visible/);
  assert.doesNotMatch(board, /chat in a side panel/);

  assert.match(panel, /aria-label="Chat with ZENITH"/);
  assert.match(panel, /specialist team works behind ZENITH/);
  assert.doesNotMatch(panel, /Switch agent/);
  assert.doesNotMatch(panel, /Talk to " \+/);
});
