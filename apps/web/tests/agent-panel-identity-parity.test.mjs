import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const panel = readFileSync(new URL("../src/components/agents/AgentSidePanel.jsx", import.meta.url), "utf8");
const identities = readFileSync(new URL("../src/components/agents/AgentIdentityIcon.jsx", import.meta.url), "utf8");

test("persistent panel is the single ZENITH chat with the full team roster", () => {
  assert.match(panel, /const identity = "nexus"/);
  assert.match(panel, /AgentTeamRoster/);
  assert.doesNotMatch(panel, /Switch agent/);
  assert.match(identities, /discover:\s*\{\s*name: "ASTROLABE"/);
});
