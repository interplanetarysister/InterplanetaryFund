import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHAT_PIN_THRESHOLD_PX,
  chatGrowthCount,
  chatScrollDecision,
  distanceFromBottom,
  hasChatLayout,
  isPinnedToBottom,
  scrollBehaviorFor,
  wasPinnedBeforeGrowth,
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

test("messaging shell keeps the checkpoint disclosure in one compact line", () => {
  const page = src("pages/Messaging.jsx");
  assert.match(page, /publishing, payments, account changes, and external messages always stop for your go-ahead\./);
  assert.match(page, /to="\/help"/);
  assert.doesNotMatch(page, /min-h-32/); // picker cards are gone
  assert.doesNotMatch(page, /Choose an agent/);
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
  assert.match(src("components/agents/AgentOperationsRoom.jsx"), /bg-slate-950 p-3 text-slate-100 sm:p-4/);
});

/* 2026-12-17 signed-in recheck regressions: (1) Messaging "↓ New" pill
   never appeared after scroll-up + reply; (8) /messaging opened at the
   oldest message and the floating Ask panel at its intro. */
test("same-count arrivals still follow while pinned and pill while scrolled up", () => {
  // Capped ops room (80 items, oldest dropped), busy row replaced by the
  // answer, or an error row: count is flat, newest entry changed.
  for (const [pinned, action] of [[true, "smooth"], [false, "pill"]]) {
    assert.deepEqual(
      chatScrollDecision({
        resetChanged: false, positioned: true, prevCount: 80, nextCount: 80,
        pinned, grew: true,
      }),
      { action, positioned: true },
    );
  }
  // No newest-entry change and no count growth: still no movement.
  assert.equal(
    chatScrollDecision({
      resetChanged: false, positioned: true, prevCount: 80, nextCount: 80,
      pinned: false, grew: false,
    }).action,
    "none",
  );
  // History browsers prepending older items never pill, grew or not.
  assert.equal(
    chatScrollDecision({
      resetChanged: false, positioned: true, prevCount: 30, nextCount: 30,
      pinned: false, grew: true, followGrowth: false,
    }).action,
    "none",
  );
});

test("a jump into a hidden or unmounted box does not count as positioned", () => {
  // Reset/open while the box is inside a closed <details>, a hidden
  // panel, or a conditional branch: retry on reveal, do not open at
  // the oldest message.
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: true, positioned: false, prevCount: 0, nextCount: 60,
      pinned: true, hasLayout: false,
    }),
    { action: "instant", positioned: false },
  );
  // Async history arriving while still hidden likewise stays unpositioned.
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: false, positioned: false, prevCount: 0, nextCount: 60,
      pinned: true, hasLayout: false,
    }),
    { action: "instant", positioned: false },
  );
  // Once layout exists the same states position instantly at the newest.
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: false, positioned: false, prevCount: 60, nextCount: 60,
      pinned: true, hasLayout: true,
    }),
    { action: "instant", positioned: true },
  );
});

test("hook retries bottom-start on reveal, remount, and layout settle", () => {
  const hook = src("hooks/useChatScroll.js");
  assert.match(hook, /hasChatLayout\(element\)/);
  assert.match(hook, /element !== previous\.element/); // remounted box = fresh start
  assert.match(hook, /new ResizeObserver/); // reveal/resize reposition
  assert.match(hook, /new MutationObserver/); // settle-window content growth
  assert.match(hook, /settleUntilRef/);
  // User intent cancels the browser smooth animation and stale timers,
  // so a scroll-up during a jump is never overridden by that jump.
  assert.match(hook, /element\.scrollTo\(\{ top: element\.scrollTop, behavior: "auto" \}\)/);
  assert.ok((hook.match(/clearTimeout\(programmaticTimer\.current\)/g) || []).length >= 3);
});

test("every follow surface passes a newest-entry growthKey", () => {
  assert.match(src("components/agents/MemberAgentChat.jsx"), /growthKey: \(messages\[messages\.length - 1\]\?\.id/);
  assert.match(src("components/agents/MemberAgentChat.jsx"), /\(error \? 1 : 0\)/);
  assert.match(src("components/agents/AgentSidePanel.jsx"), /growthKey: \(messages\[messages\.length - 1\]\?\.id/);
  assert.match(src("components/agents/AgentOperationsRoom.jsx"), /growthKey:items\[items\.length-1\]\?\.id/);
  assert.match(src("components/support/SupportConversation.jsx"), /growthKey: state\.replies\[state\.replies\.length - 1\]\?\.reply_id/);
});

/* 2026-12-17 round 2: signed-in acceptance after PR #554/#556 still
   failed — Messaging "↓ New" pill never appeared (view stayed at the
   oldest message, composer overlaying the log) and the inline chat
   opened at the oldest message. The decision math above was sound;
   the failure was structural: the chat mounted inside a closed
   <details> (hidden-box positioning), the log's height depended on a
   max-height flex chain (indefinite height: the box can expand to the
   full history, so distance-from-bottom is always 0, the reader is
   always "pinned", jumps are no-ops and no pill can ever appear),
   and the sticky composer painted over the log/pill when the page
   scrolled. These tests pin the structural contract plus the full
   signed-in long-history sequence. */

test("signed-in long history: open at bottom, scroll up + reply offers pill", () => {
  // 60 saved exchanges grouped into 120 messages, log box 420px tall,
  // full history 9000px. Simulate the hook's decision sequence.
  const box = { clientHeight: 420, scrollHeight: 9000, scrollTop: 0 };
  let positioned = false;
  let prevCount = 0;
  const render = ({ count, pinned, grew = false, layout = true }) => {
    const decision = chatScrollDecision({
      resetChanged: false, positioned, prevCount, nextCount: count,
      pinned, grew, hasLayout: layout,
    });
    positioned = decision.positioned;
    prevCount = count;
    return decision.action;
  };

  // History arrives while the folded chat is still closed: no layout,
  // must stay unpositioned so reveal retries instead of opening oldest.
  assert.equal(hasChatLayout({ clientHeight: 0, scrollHeight: 0 }), false);
  assert.equal(render({ count: chatGrowthCount(120, false), pinned: true, layout: false }), "instant");
  assert.equal(positioned, false);

  // Reveal (details opened / chat mounted with layout): instant jump
  // to the newest message, never a sweep, never the oldest.
  assert.equal(render({ count: chatGrowthCount(120, false), pinned: true }), "instant");
  assert.equal(positioned, true);
  box.scrollTop = box.scrollHeight - box.clientHeight;
  assert.equal(distanceFromBottom(box), 0);

  // Reader sends: own message + busy row follow (force-pin on send).
  box.scrollHeight += 180;
  assert.equal(render({ count: chatGrowthCount(121, true), pinned: true, grew: true }), "smooth");
  box.scrollTop = box.scrollHeight - box.clientHeight;

  // Reader scrolls up to the oldest message while the reply is pending.
  box.scrollTop = 0;
  const prevScrollHeight = box.scrollHeight;
  // Answer lands, busy row replaced: net growth 260px.
  box.scrollHeight += 260;
  const pinned = wasPinnedBeforeGrowth({ metrics: box, prevScrollHeight });
  assert.equal(pinned, false);
  assert.equal(render({ count: chatGrowthCount(122, false), pinned, grew: true }), "pill");

  // Pill click jumps to the newest message.
  box.scrollTop = box.scrollHeight - box.clientHeight;
  assert.equal(isPinnedToBottom(box), true);

  // A further reply while pinned at the bottom smooth-follows, no pill.
  box.scrollHeight += 300;
  const pinnedAgain = wasPinnedBeforeGrowth({
    metrics: box, prevScrollHeight: box.scrollHeight - 300,
  });
  assert.equal(pinnedAgain, true);
  assert.equal(render({ count: chatGrowthCount(123, false), pinned: pinnedAgain, grew: true }), "smooth");
});

test("messaging mounts the chat only after its folded section is opened", () => {
  // Mounting inside a closed <details> made bottom-start depend on
  // hidden-box metrics and a ResizeObserver reveal race. The section
  // stays folded by default (folding acceptance), but the chat itself
  // mounts on first open — with real layout — and stays mounted after.
  const page = src("pages/Messaging.jsx");
  assert.match(page, /1\. Open chat with ZENITH/);
  assert.match(page, /onToggle=/);
  assert.match(page, /chatOpened/);
  assert.match(page, /chatOpened && <MemberAgentChat/);
  assert.match(page, /opsOpened && <AgentOperationsRoom/);
});

test("inline chat log has a definite bounded height; composer cannot overlay it", () => {
  for (const [surface, shell] of [
    ["components/agents/MemberAgentChat.jsx", /h-\[calc\(100dvh-9rem\)\]/],
    ["components/agents/AgentOperationsRoom.jsx", /h-\[calc\(100dvh-8rem\)\]/],
  ]) {
    const body = src(surface);
    // Definite shell height (not max-height): the flex log wrapper and
    // the absolutely-filled scroller always get a real bounded height,
    // so the box actually overflows, jumps land, and distance-from-
    // bottom can exceed the pin threshold (pill can appear).
    assert.match(body, shell, surface);
    assert.doesNotMatch(body, /max-h-\[calc\(100dvh-/, surface);
    assert.match(body, /absolute inset-0[^"]*overflow-y-auto/, surface);
    // Composer is in flow below the log, never sticky over it/pill.
    assert.doesNotMatch(body, /sticky bottom-0/, surface);
  }
  // Pill paints above the composer area.
  assert.match(src("components/chat/ChatNewMessagePill.jsx"), /z-20/);
});

test("hook verifies the instant jump landed and retries reveal paths", () => {
  const hook = src("hooks/useChatScroll.js");
  // A jump that did not land (layout still settling) must not count
  // as positioned; the next render/observer callback retries.
  assert.match(hook, /landed/);
  assert.match(hook, /if \(!landed\) previousRef\.current\.positioned = false/);
  // Reveal via <details> toggle is handled explicitly, not only via
  // ResizeObserver size changes.
  assert.match(hook, /closest\("details"\)/);
  assert.match(hook, /addEventListener\("toggle"/);
  // Reopening/revealing while scrolled up surfaces the pill instead
  // of silently stranding the reader away from the newest message.
  assert.match(hook, /revealed/);
});

test("floating panel first open: history refresh during landing re-lands, never pills", () => {
  // 2026-12-17 acceptance round 2: pill + Story passed, but floating
  // Ask ZENITH first open intermittently stopped at an older message
  // with the ↓ New pill; reopen opened at the newest. Sequence: panel
  // opens with prefetched history (reset -> instant, positioned), then
  // roster/status/compose layout settling shrinks the log box and the
  // on-open history refresh merges newer/taller entries. The reader
  // never scrolled, yet the cached pin reads unpinned — growth inside
  // the landing window must re-land instantly, not offer the pill.
  const box = { clientHeight: 420, scrollHeight: 9000, scrollTop: 9000 - 420 };
  assert.equal(distanceFromBottom(box), 0);
  // Layout settling: box shrinks, content grows, reader untouched.
  box.clientHeight = 340;
  box.scrollHeight += 260;
  assert.ok(distanceFromBottom(box) > CHAT_PIN_THRESHOLD_PX);
  assert.equal(isPinnedToBottom(box), false);
  // Refresh growth (newest id changed) while landing: instant re-land.
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: false, positioned: true,
      prevCount: chatGrowthCount(120, false),
      nextCount: chatGrowthCount(122, false),
      pinned: false, grew: true, hasLayout: true, landing: true,
    }),
    { action: "instant", positioned: true },
  );
  // Same growth after the reader scrolled up (landing ended by user
  // intent): the pill contract is unchanged.
  assert.deepEqual(
    chatScrollDecision({
      resetChanged: false, positioned: true,
      prevCount: chatGrowthCount(122, false),
      nextCount: chatGrowthCount(124, false),
      pinned: false, grew: true, hasLayout: true, landing: false,
    }),
    { action: "pill", positioned: true },
  );
  // Hook wiring: landing window starts on reset/history-arrival and
  // reveal positioning, ends on user scroll intent, and observers
  // re-pin through it (not only the 1s settle window).
  const hook = src("hooks/useChatScroll.js");
  assert.match(hook, /landingUntilRef/);
  assert.match(hook, /landing: !resetChanged && Date\.now\(\) < landingUntilRef\.current/);
  assert.match(hook, /decision\.action === "instant" && \(resetChanged \|\| !wasPositioned\)/);
  assert.match(hook, /landingUntilRef\.current = 0/);
  assert.match(hook, /\(pinnedRef\.current \|\| landing\)/);
});
