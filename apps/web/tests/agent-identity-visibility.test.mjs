import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const panel = read("../src/components/agents/AgentSidePanel.jsx");
const history = read("../src/components/agents/TeamConversationHistory.jsx");
const team = read("../src/pages/AgentsTeam.jsx");
const launcher = read("../src/components/agents/AgentFeatureLauncher.jsx");
const specialist = read("../src/components/agents/SpecialistServiceWorkspace.jsx");
const editorial = read("../src/components/agents/EditorialAgentQueue.jsx");
const nexusBrief = read("../src/components/agents/NexusBrief.jsx");
const companion = read("../src/styles/agent-companion.css");

test("agent answers show the original icon for the responding identity", () => {
  assert.match(panel, /message\.kind === "answer"/);
  assert.match(panel, /<AgentIdentityIcon (?:decorative )?identity=\{message\.agent\}/);
});

test("shared team history shows icons for participating agents", () => {
  assert.match(history, /AgentIdentityIcon/);
  assert.match(history, /<AgentIdentityIcon (?:decorative )?identity=\{item\.agent_id\}/);
});

test("team recommendations show the target specialist icon", () => {
  assert.match(team, /<AgentIdentityIcon (?:decorative )?identity=\{recommendation\.target\}/);
  assert.match(team, /Specialists ZENITH will consult:/);
});

test("campaign agent launcher shows each original agent icon", () => {
  assert.match(launcher, /AgentIdentityIcon/);
  assert.match(launcher, /<AgentIdentityIcon (?:decorative )?identity=\{agent\.identity\}/);
});

test("specialist workspaces show their original agent icons", () => {
  assert.match(specialist, /identity=\{growth \? "forge" : "polaris"\}/);
  assert.match(specialist, /identity="echo"/);
  assert.match(specialist, /identity="link"/);
});

test("editorial queue and ZENITH brief show original agent icons", () => {
  assert.match(editorial, /AgentIdentityIcon/);
  assert.match(nexusBrief, /<AgentIdentityIcon (?:decorative )?identity="nexus"/);
});

test("mobile agent panel manages focus, Escape and background scroll", () => {
  assert.match(panel, /max-width: 767px/);
  assert.match(panel, /aria-modal=\{compact \? "true" : undefined\}/);
  assert.match(panel, /event\.key === "Escape"/);
  assert.match(panel, /document\.body\.style\.overflow = "hidden"/);
  assert.match(panel, /previousFocus\.focus/);
  assert.match(companion, /ifund-agent-panel-choices button\s*\{[^}]*min-height:58px/);
  assert.match(companion, /ifund-agent-panel-close,\.ifund-agent-panel-tool,\.ifund-agent-panel-send/);
});

test("agent messaging keeps external-action checkpoints", () => {
  assert.match(panel, /One chat with ZENITH while you browse/);
  assert.match(team, /aria-label="Ask the IFund agent team"/);
  assert.doesNotMatch(panel, /Hands-free questions send the completed dictation/);
  assert.match(panel, /interpretVoiceSiteCommand\(final,/);
  assert.match(panel, /!availability\.enabled \|\| busy/);
  assert.match(panel, /do not speak passwords or account codes/);
  assert.match(team, /Nothing here sends messages, moves money or publishes content without your go-ahead/);
  assert.doesNotMatch(launcher, /fetch\(/);
  assert.doesNotMatch(editorial, /fetch\(/);
  assert.doesNotMatch(nexusBrief, /fetch\(/);
});
