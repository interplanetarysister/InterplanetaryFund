// ZENITH rename (owner directive 2026-12-20): chief of staff display
// name is ZENITH everywhere member-facing; internal id stays "nexus".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentDisplayName as webName, AGENT_DISPLAY_NAMES, CHAT_AGENT_IDS }
  from "../apps/web/src/lib/agentRoster.mjs";
import { agentDisplayName as workerName }
  from "../worker/agents/agentDisplayName.mjs";

test("ZENITH is the unique chief-of-staff display name", () => {
  assert.equal(webName("nexus"), "ZENITH");
  assert.equal(workerName("nexus"), "ZENITH");
  const names = Object.values(AGENT_DISPLAY_NAMES);
  assert.equal(new Set(names).size, names.length, "no shared agent names");
  assert.ok(CHAT_AGENT_IDS.includes("nexus"), "internal id preserved");
});

test("key member surfaces say ZENITH, never NEXUS", () => {
  for (const path of [
    "apps/web/src/components/agents/AgentIdentityIcon.jsx",
    "apps/web/src/lib/helpArticles.js",
    "worker/agents/teamQuestion.js",
    "worker/agents/teamOrchestration.js",
  ]) {
    const text = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    assert.match(text, /ZENITH/, path);
    assert.doesNotMatch(text, /\bNEXUS\b|\bNexus\b/, path);
  }
});
