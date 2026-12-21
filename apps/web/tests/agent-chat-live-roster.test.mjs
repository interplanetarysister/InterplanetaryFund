import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAT_AGENT_IDS, agentLiveState } from "../src/lib/agentRoster.mjs";
import { AGENT_MESSAGING_IDS, agentFromParam, messagingHref } from "../src/lib/agentsPage.mjs";
import { TRAINING_ROLES } from "../src/lib/agentTrainingDirectory.mjs";
import { groupMemberAgentHistory } from "../src/lib/memberAgentHistory.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("single ZENITH chat with the specialist roster visible as the team behind it", () => {
  assert.deepEqual([...CHAT_AGENT_IDS], [
    "nexus", "reach", "story", "polaris", "orbit",
    "echo", "pulse", "forge", "link", "discover",
  ]);
  assert.deepEqual([...AGENT_MESSAGING_IDS], [...CHAT_AGENT_IDS]);
  for (const id of CHAT_AGENT_IDS) {
    assert.equal(agentFromParam(id), id);
    assert.equal(messagingHref(id), `/messaging?agent=${id}`);
    assert.ok(TRAINING_ROLES[id]?.skill, `${id} needs a training role`);
  }
  // History is the single ZENITH thread; attribution stays on the item.
  const grouped = groupMemberAgentHistory([{
    agent_id: "reach", speaker: "agent", content: "Hello",
    event_key: "11111111-1111-4111-8111-111111111111",
  }]);
  assert.equal(grouped.nexus?.length, 1);
  assert.equal(grouped.nexus[0].agent, "reach");

  const panel = read("../src/components/agents/AgentSidePanel.jsx");
  assert.match(panel, /const identity = "nexus"/);
  assert.doesNotMatch(panel, /Switch agent/);
  const messaging = read("../src/pages/Messaging.jsx");
  assert.match(messaging, /agent="nexus"/);
  assert.doesNotMatch(messaging, /Choose an agent/);
  const board = read("../src/pages/AgentsTeam.jsx");
  assert.doesNotMatch(board, /Who should answer/);
  assert.match(board, /Your team behind ZENITH/);
});

test("live state is honest: live only when configured and named", () => {
  assert.equal(agentLiveState(null), "unknown");
  assert.equal(agentLiveState({ configured: false, agents: [] }, "echo"), "unavailable");
  assert.equal(agentLiveState({ configured: true, agents: ["nexus"] }, "echo"), "unavailable");
  assert.equal(agentLiveState({ configured: true, agents: [...CHAT_AGENT_IDS] }, "echo"), "live");
  assert.equal(agentLiveState({ configured: true }, "echo"), "live");
  for (const surface of [
    "../src/components/agents/AgentSidePanel.jsx",
    "../src/components/agents/MemberAgentChat.jsx",
    "../src/pages/AgentsTeam.jsx",
  ]) {
    const source = read(surface);
    assert.match(source, /AGENT_LIVE_LABELS/, surface);
    assert.match(source, /liveState==="unavailable"|gateway\.status==="unavailable"/, surface);
  }
});

test("agent answers require verified live inference, never a silent fallback", () => {
  const gateway = read("../src/lib/agentQuestions.js");
  assert.match(gateway, /result\.inference_completed!==true/);
  assert.match(gateway, /live:true/);
});

test("agents tab and agent selection push history so Back works", () => {
  const board = read("../src/pages/AgentsTeam.jsx");
  assert.match(board, /useEnumParam\(\{param:"tab"/); // B4 shared URL-state pattern pushes history
  assert.match(board, /setParams\(next,\{replace\}\);/);
  // Only the programmatic post-reply selection replaces.
  assert.match(board, /setSelected\(result\.agent,\{replace:true\}\)/);
});
