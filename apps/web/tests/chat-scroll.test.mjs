import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHAT_PIN_THRESHOLD_PX,
  chatScrollDecision,
  distanceFromBottom,
  isPinnedToBottom,
  scrollBehaviorFor,
} from "../src/lib/chatScroll.mjs";

const src = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("pin detection uses an 80px threshold from the bottom", () => {
  assert.equal(CHAT_PIN_THRESHOLD_PX, 80);
  const box = { scrollHeight: 1000, clientHeight: 400 };
  assert.equal(distanceFromBottom({ ...box, scrollTop: 600 }), 0);
  assert.equal(isPinnedToBottom({ ...box, scrollTop: 600 }), true);
  assert.equal(isPinnedToBottom({ ...box, scrollTop: 520 }), true); // exactly 80px
  assert.equal(isPinnedToBottom({ ...box, scrollTop: 519 }), false);
  assert.equal(isPinnedToBottom({ ...box, scrollTop: 0 }), false);
  // Content shorter than the box is always pinned.
  assert.equal(isPinnedToBottom({ scrollHeight: 200, scrollTop: 0, clientHeight: 400 }), true);
});

test("first render and conversation switch jump instantly to the newest message", () => {
  assert.deepEqual(
    chatScrollDecision({ resetChanged: true, positioned: false, prevCount: 0, nextCount: 60, pinned: true }),
    { action: "instant", positioned: true },
  );
  assert.deepEqual(
    chatScrollDecision({ resetChanged: true, positioned: true, prevCount: 60, nextCount: 12, pinned: false }),
    { action: "instant", positioned: true },
  );
  // Switching to an empty thread still positions instantly, but the
  // history load that follows must also be instant, not a smooth sweep.
  assert.deepEqual(
    chatScrollDecision({ resetChanged: true, positioned: true, prevCount: 60, nextCount: 0, pinned: false }),
    { action: "instant", positioned: false },
  );
});

test("async history load after an empty first render is instant, never a sweep", () => {
  assert.deepEqual(
    chatScrollDecision({ resetChanged: false, positioned: false, prevCount: 0, nextCount: 60, pinned: true }),
    { action: "instant", positioned: true },
  );
});

test("new messages smooth-follow only while pinned; unpinned readers get the pill", () => {
  assert.deepEqual(
    chatScrollDecision({ resetChanged: false, positioned: true, prevCount: 60, nextCount: 61, pinned: true }),
    { action: "smooth", positioned: true },
  );
  assert.deepEqual(
    chatScrollDecision({ resetChanged: false, positioned: true, prevCount: 60, nextCount: 61, pinned: false }),
    { action: "pill", positioned: true },
  );
});

test("no growth means no scroll movement (busy toggles, removals, re-renders)", () => {
  for (const [prevCount, nextCount] of [[60, 60], [60, 59], [0, 0]]) {
    assert.equal(
      chatScrollDecision({ resetChanged: false, positioned: true, prevCount, nextCount, pinned: false }).action,
      "none",
    );
  }
});

test("history browsers that prepend older items never follow or pill on growth", () => {
  assert.equal(
    chatScrollDecision({
      resetChanged: false, positioned: true, prevCount: 30, nextCount: 60,
      pinned: false, followGrowth: false,
    }).action,
    "none",
  );
  // …but they still open at the newest entry.
  assert.equal(
    chatScrollDecision({
      resetChanged: true, positioned: false, prevCount: 0, nextCount: 30,
      pinned: true, followGrowth: false,
    }).action,
    "instant",
  );
});

test("reduced motion disables smooth scrolling everywhere", () => {
  assert.equal(scrollBehaviorFor({ instant: true, reducedMotion: false }), "auto");
  assert.equal(scrollBehaviorFor({ instant: false, reducedMotion: true }), "auto");
  assert.equal(scrollBehaviorFor({ instant: false, reducedMotion: false }), "smooth");
});

test("every chat surface uses the shared hook and the ↓ New pill", () => {
  const surfaces = [
    "components/agents/MemberAgentChat.jsx",
    "components/agents/AgentSidePanel.jsx",
    "components/agents/AgentOperationsRoom.jsx",
    "components/support/SupportConversation.jsx",
  ];
  for (const surface of surfaces) {
    const body = src(surface);
    assert.match(body, /useChatScroll\(/, surface);
    assert.match(body, /<ChatNewMessagePill show=\{chat\.showNew\} onClick=\{chat\.jumpToBottom\}\/>/, surface);
    assert.match(body, /ref=\{chat\.scrollRef\} \{\.\.\.chat\.scrollProps\}/, surface);
    assert.doesNotMatch(body, /behavior:\s*"smooth"/, surface + " must not hand-roll smooth scrolling");
  }
  // Team history is a prepend-style history browser: hook, bounded box,
  // chronological display, no follow.
  const team = src("components/agents/TeamConversationHistory.jsx");
  assert.match(team, /useChatScroll\(\{[^}]*followGrowth:false\}\)/);
  assert.match(team, /\[\.\.\.state\.items\]\.reverse\(\)\.map/);
  assert.match(team, /max-h-\[32rem\] space-y-3 overflow-y-auto/);
});

test("pill is an obviously clickable 44px target", () => {
  const pill = src("components/chat/ChatNewMessagePill.jsx");
  assert.match(pill, /min-h-11 min-w-11/);
  assert.match(pill, /↓/);
  assert.match(pill, /New/);
  assert.match(pill, /aria-label="Jump to newest message"/);
  assert.match(pill, /bg-cyan-700/);
  assert.match(pill, /focus-visible:ring-2/);
});

test("messaging shell keeps the advisory disclosure in one compact line", () => {
  const page = src("pages/Messaging.jsx");
  assert.match(page, /Advisory only — answers never authorize publishing,\s+payments, account changes, or external messages\./);
  assert.match(page, /to="\/help"/);
  assert.doesNotMatch(page, /min-h-32/); // picker cards are gone
  assert.match(page, /inline-flex min-h-11 items-center gap-2 rounded-full border/);
});

/* WCAG contrast regression (computed 2026-12-15, UX Slice 1).
   Before: input border 1.19:1 light / 1.50:1 dark vs background;
   Messaging cyan-500 links 2.32:1 light; ops-room body 2.72:1 and
   entry field 1.22:1 in light theme; side-panel typed text 1.37:1 in
   light theme (-webkit-text-fill-color). After: every pair below. */
function luminance([r, g, b]) {
  const channel = value => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function ratio(foreground, background) {
  const [hi, lo] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}
const hex = value => [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));

test("chat contrast pairs meet WCAG targets in both themes", () => {
  const bodyText = [
    // [foreground, background, minimum, label]
    ["#1f2937", "#fafcfd", 4.5, "light chat text on log"],
    ["#f7f3ec", "#0b1120", 4.5, "dark chat text on log"],
    ["#58677e", "#ffffff", 4.5, "light muted text on card"],
    ["#a9b8ce", "#131c30", 4.5, "dark muted text on card"],
    ["#58677e", "#f8fafc", 4.5, "light placeholder on background"],
    ["#a9b8ce", "#080c19", 4.5, "dark placeholder on background"],
    ["#ffffff", "#0e7490", 4.5, "pill label on cyan-700"],
    ["#155e75", "#f8fafc", 4.5, "light cyan-800 link on background"],
    ["#a5f3fc", "#080c19", 4.5, "dark remapped cyan link on background"],
    ["#f1f5f9", "#020617", 4.5, "ops-room body (both themes)"],
    ["#f1f5f9", "#0f172a", 4.5, "ops-room entry text (both themes)"],
    ["#94a3b8", "#0f172a", 4.5, "ops-room placeholder (both themes)"],
    ["#ffffff", "#020617", 4.5, "side-panel entry text (both themes)"],
    ["#94a3b8", "#020617", 4.5, "side-panel placeholder (both themes)"],
  ];
  const uiComponents = [
    ["#64748b", "#f8fafc", 3, "light input border vs background"],
    ["#64748b", "#ffffff", 3, "light input border vs card"],
    ["#64748b", "#080c19", 3, "dark input border vs background"],
    ["#64748b", "#131c30", 3, "dark input border vs card"],
    ["#335cff", "#f8fafc", 3, "light focus ring vs background"],
    ["#72e8f3", "#080c19", 3, "dark focus ring vs background"],
    ["#0e7490", "#fafcfd", 3, "pill surface vs light log"],
    ["#0e7490", "#0b1120", 3, "pill surface vs dark log"],
    ["#64748b", "#090f1e", 3, "side-panel entry border vs panel"],
    ["#64748b", "#020617", 3, "ops-room entry border vs room"],
  ];
  for (const [foreground, background, minimum, label] of [...bodyText, ...uiComponents]) {
    assert.ok(
      ratio(hex(foreground), hex(background)) >= minimum,
      `${label}: ${ratio(hex(foreground), hex(background)).toFixed(2)}:1 < ${minimum}:1`,
    );
  }
  // The stronger entry-field boundary is a token change, both themes.
  const css = src("index.css");
  assert.equal((css.match(/--input: 215 16% 47%;/g) || []).length, 2);
  // Always-dark surfaces pin their entry text fill in both themes.
  assert.match(src("styles/agent-companion.css"), /\.ifund-agent-side-panel textarea \{ color:#ffffff; -webkit-text-fill-color:#ffffff; \}/);
  assert.match(src("components/agents/AgentOperationsRoom.jsx"), /bg-slate-950 p-4 space-y-4 text-slate-100/);
});
