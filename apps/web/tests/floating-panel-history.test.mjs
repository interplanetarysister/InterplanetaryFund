import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupMemberAgentHistory } from "../src/lib/memberAgentHistory.mjs";
import { mergePanelHistory } from "../src/lib/agentSidePanelHistory.mjs";
import { chatScrollDecision } from "../src/lib/chatScroll.mjs";

const panel = () =>
  readFileSync(new URL("../src/components/agents/AgentSidePanel.jsx", import.meta.url), "utf8");

// RPC shape: ifund_team_recent returns newest first. Simulate a signed-in
// member with a long saved conversation (60 rows = the panel's limit).
function savedRows(count = 60) {
  return Array.from({ length: count }, (_, index) => {
    const n = count - index; // newest row first
    return {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      event_key: `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
      speaker: n % 2 ? "user" : "agent",
      agent_id: n % 2 ? "nexus" : "story",
      content: `saved message ${n}`,
      recorded_at: new Date(Date.UTC(2026, 11, 17, 0, n)).toISOString(),
    };
  });
}

test("signed-in long history loads into the floating panel, newest last", () => {
  const saved = groupMemberAgentHistory(savedRows()).nexus;
  const merged = mergePanelHistory(saved, []);
  assert.equal(merged.length, 60);
  assert.equal(merged[0].text, "saved message 1");
  assert.equal(merged[merged.length - 1].text, "saved message 60");
  assert.ok(merged.every(message => message.saved === true));
});

test("opening the panel with long history positions instantly at the newest", () => {
  // History prefetched before the first open: the open/reset render jumps
  // instantly (never a sweep from the intro/oldest message).
  assert.deepEqual(
    chatScrollDecision({ resetChanged: true, positioned: false, prevCount: 0, nextCount: 120, pinned: true, hasLayout: true }),
    { action: "instant", positioned: true },
  );
  // History still in flight at open (empty box), then arriving: the empty
  // open must not count as positioned, and arrival jumps instantly.
  const openedEmpty = chatScrollDecision({
    resetChanged: true, positioned: false, prevCount: 0, nextCount: 0, pinned: true, hasLayout: true,
  });
  assert.deepEqual(openedEmpty, { action: "instant", positioned: false });
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: false, positioned: openedEmpty.positioned,
      prevCount: 0, nextCount: 120, pinned: true, hasLayout: true,
    }),
    { action: "instant", positioned: true },
  );
});

test("history refresh dedups recorded locals and keeps unsaved ones", () => {
  const saved = groupMemberAgentHistory(savedRows(4)).nexus;
  const current = [
    ...saved,
    // Sent in-session and already recorded server-side as "saved message 4"
    // under a saved id: the refresh must not show it twice.
    { id: "local-recorded", kind: "answer", agent: "nexus", text: "saved message 4" },
    // Sent in-session but not (yet) recorded, e.g. a failed send: keep it.
    { id: "local-unsaved", kind: "user", text: "not recorded yet" },
  ];
  const merged = mergePanelHistory(saved, current);
  assert.deepEqual(merged.map(message => message.text), [
    "saved message 1", "saved message 2", "saved message 3",
    "saved message 4", "not recorded yet",
  ]);
});

test("repeated identical messages are matched one-to-one, not collapsed", () => {
  const rows = savedRows(2).map(row => ({ ...row, speaker: "user", agent_id: "nexus", content: "hi" }));
  const saved = groupMemberAgentHistory(rows).nexus;
  const merged = mergePanelHistory(saved, [
    { id: "local-1", kind: "user", text: "hi" },
    { id: "local-2", kind: "user", text: "hi" },
    { id: "local-3", kind: "user", text: "hi" },
  ]);
  // Two recorded copies absorb two locals; the third is genuinely new.
  assert.equal(merged.length, 3);
  assert.equal(merged[2].id, "local-3");
});

test("recorded in-session exchanges yield to the saved rendering", () => {
  // Dispatch/structured answers render differently from their saved
  // history text, so text matching alone would duplicate them on reopen.
  // A successfully answered exchange is marked recorded and replaced by
  // the server version; a failed send stays.
  const saved = groupMemberAgentHistory(savedRows(2)).nexus;
  const merged = mergePanelHistory(saved, [
    { id: "local-user", kind: "user", text: "saved message 1", recorded: true },
    { id: "local-answer", kind: "answer", agent: "nexus", text: "Done — receipt below.", recorded: true },
    { id: "local-failed", kind: "user", text: "never delivered" },
  ]);
  assert.deepEqual(merged.map(message => message.text), [
    "saved message 1", "saved message 2", "never delivered",
  ]);
  const ui = panel();
  assert.match(ui, /recorded: true/);
});

test("stale saved entries erased elsewhere do not reappear on refresh", () => {
  const saved = groupMemberAgentHistory(savedRows(2)).nexus;
  const erased = { id: "saved:erased-elsewhere", kind: "user", text: "gone", saved: true };
  const merged = mergePanelHistory(saved, [erased, ...saved]);
  assert.deepEqual(merged.map(message => message.text), ["saved message 1", "saved message 2"]);
});

test("floating panel actually loads owner-scoped saved history", () => {
  const ui = panel();
  assert.match(ui, /loadTeamHistory\(authClient\(\), \{ limit: 60 \}\)/);
  assert.match(ui, /groupMemberAgentHistory\(saved\)/);
  assert.match(ui, /mergePanelHistory\(/);
  // Loads for a signed-in member and refreshes when the panel opens, so
  // exchanges from inline Messaging appear without a page reload.
  assert.match(ui, /historyOwnerRef|historyGeneration/);
  assert.match(ui, /\[agent, user\?\.id/);
  // A pending read for a previous owner can never repopulate the panel.
  assert.match(ui, /owner !== user\?\.id|historyOwnerRef\.current !== owner/);
  // History is not gated on AI-assistance permission: saved exchanges stay
  // readable even when sending is disabled (same as inline Messaging).
  const historyEffect = ui.slice(ui.indexOf("loadTeamHistory") - 1200, ui.indexOf("loadTeamHistory"));
  assert.doesNotMatch(historyEffect, /availability\.enabled/);
});

test("panel shows loading, not the intro, while history is in flight", () => {
  const ui = panel();
  assert.match(ui, /Loading your conversation/);
  assert.match(ui, /messages\.length === 0 && historyState\.status === "loading"/);
  assert.match(ui, /messages\.length === 0 && historyState\.status !== "loading"/);
  // A failed history read never blocks sending a new message.
  assert.match(ui, /Saved history could not be loaded\. You can still send a new message\./);
});
