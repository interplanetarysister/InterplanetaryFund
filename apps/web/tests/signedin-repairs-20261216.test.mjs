import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chatGrowthCount,
  chatScrollDecision,
  wasPinnedBeforeGrowth,
} from "../src/lib/chatScroll.mjs";
import { mediaKindMeta, normalizeMediaKind } from "../src/lib/mediaStudio.mjs";

const src = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// --- 1. Messaging "↓ New" pill -------------------------------------------
test("pin is recomputed from live metrics at append time, minus growth", () => {
  // Reader scrolled up during the reply wait: 600px from bottom before
  // the 200px answer landed (800px live distance). Not pinned -> pill,
  // even if a stale cached flag said pinned.
  const metrics = { scrollHeight: 2000, scrollTop: 800, clientHeight: 400 };
  assert.equal(wasPinnedBeforeGrowth({ metrics, prevScrollHeight: 1800 }), false);
  assert.equal(
    chatScrollDecision({ resetChanged: false, positioned: true, prevCount: 10, nextCount: 11, pinned: false }).action,
    "pill",
  );
  // Reader stayed at the bottom: live distance is only the new answer.
  const pinnedMetrics = { scrollHeight: 2000, scrollTop: 1400, clientHeight: 400 };
  assert.equal(wasPinnedBeforeGrowth({ metrics: pinnedMetrics, prevScrollHeight: 1800 }), true);
  // No growth recorded yet: plain pin check.
  assert.equal(wasPinnedBeforeGrowth({ metrics: pinnedMetrics, prevScrollHeight: null }), false);
});

test("busy row and the answer replacing it both count as growth", () => {
  const sequence = [
    chatGrowthCount(5, false), // before send
    chatGrowthCount(6, true),  // own message + busy row
    chatGrowthCount(7, false), // answer replaces busy row, same render
  ];
  assert.ok(sequence[1] > sequence[0] && sequence[2] > sequence[1], sequence.join(","));
  const chat = src("components/agents/MemberAgentChat.jsx");
  assert.match(chat, /chatGrowthCount\(messages\.length, busy\)/);
  const side = src("components/agents/AgentSidePanel.jsx");
  assert.match(side, /chatGrowthCount\(messages\.length \+ \(error \? 1 : 0\) \+ \(voiceError \? 1 : 0\), busy\)/);
});

test("any user scroll clears programmatic suppression", () => {
  const hook = src("hooks/useChatScroll.js");
  assert.match(hook, /wasPinnedBeforeGrowth\(\{/);
  assert.match(hook, /onPointerDown: handleUserScrollIntent/);
  assert.match(hook, /onTouchMove: handleUserScrollIntent/);
  assert.match(hook, /onKeyDown: handleKeyScrollIntent/);
  // Scrollbar/keyboard takeover mid-jump: distance growing ends it.
  assert.match(hook, /distance > lastDistance \+ 1/);
  assert.match(hook, /forcePinRef/);
});

// --- 2. Builder headings/labels contrast ----------------------------------
function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
function luminance([r, g, b]) {
  const channel = value => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function ratio(fg, bg) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}
function token(css, name, occurrence) {
  const matches = [...css.matchAll(new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%;`, "g"))];
  const m = matches[occurrence];
  assert.ok(m, `--${name} occurrence ${occurrence}`);
  return hslToRgb(Number(m[1]), Number(m[2]), Number(m[3]));
}

test("builder cards pin text-card-foreground on section, headings, labels", () => {
  const review = src("components/agents/BuilderOperationalReview.jsx");
  assert.match(review, /bg-card p-5 text-card-foreground/);
  assert.match(review, /<h2 className="text-xl font-semibold text-card-foreground">/);
  assert.match(review, /<dd className="mt-2 text-2xl font-semibold text-card-foreground">/);
  const panel = src("components/agents/AdminBuilderPanel.jsx");
  assert.match(panel, /bg-card p-5 text-card-foreground/);
  assert.match(panel, /<h2 className="text-xl font-semibold text-card-foreground">Admin Builder Coordinator<\/h2>/);
  assert.match(panel, /<label htmlFor="admin-builder-entry" className="[^"]*text-card-foreground">/);
  assert.match(panel, /<h3 className="mt-5 text-sm font-semibold text-card-foreground">Recent builder tasks<\/h3>/);
});

test("card foreground on card passes AA in both themes", () => {
  const css = src("index.css");
  for (const [occurrence, label] of [[0, "light"], [1, "dark"]]) {
    const value = ratio(token(css, "card-foreground", occurrence), token(css, "card", occurrence));
    assert.ok(value >= 4.5, `${label} card text ${value.toFixed(2)}:1 < 4.5:1`);
  }
});

// --- 3. YouTube contradictory copy -----------------------------------------
test("linked account never hears secure sign-in is not set up", () => {
  const panel = src("components/connections/ConnectionDetailPanel.jsx");
  const linkedAt = panel.indexOf("Reconnect is unavailable right now");
  const notSetUpAt = panel.indexOf("isn&apos;t set up yet");
  assert.ok(linkedAt > 0 && notSetUpAt > linkedAt, "isLinked branch must come first");
  assert.match(panel, /\{isLinked\s*\n?\s*\? <>Your \{selected\.name\} account is already securely connected\./);
  assert.match(panel, /bg-card p-5 text-card-foreground sm:p-7/);
});

// --- 4. Analysis header compaction ------------------------------------------
test("analysis header/nav are compact; stage content sits immediately below", () => {
  const page = src("pages/CampaignAnalysis.jsx");
  assert.match(page, /space-y-3 px-4 py-4 pb-28 sm:px-6 sm:py-5/);
  assert.doesNotMatch(page, /pb-32/);
  assert.match(page, /<h1 className="font-display text-xl font-bold leading-tight sm:text-2xl">/);
  assert.match(page, /<StageJumpNav compact label="Report stages"/);
  assert.match(page, /<StepCard compact n=\{current\.n\}/);
  const kit = src("components/ui/StageKit.jsx");
  // One non-wrapping scroll row at 320/390px: pills never stack and
  // push the stage card down; 44px targets are preserved.
  assert.match(kit, /flex flex-nowrap overflow-x-auto/);
  assert.match(kit, /min-h-11 shrink-0 whitespace-nowrap/);
  assert.match(kit, /compact \? "space-y-3 p-3\.5 sm:p-5"/);
  assert.match(kit, /bg-card text-card-foreground/);
});

// --- 5. Audio icon + library first-load --------------------------------------
test("audio kind maps to a Music glyph, aliases included", () => {
  const comp = src("components/media/MediaLibraryLink.jsx");
  assert.match(comp, /Music,/);
  assert.match(comp, /audio: Music,/);
  assert.doesNotMatch(comp, /AudioLines/);
  assert.match(comp, /KIND_ICONS\[normalizeMediaKind\(kind\)\]/);
  for (const kind of ["audio", "music", "voice", "narration", "sound", "audio/mpeg", "AUDIO"])
    assert.equal(normalizeMediaKind(kind), "audio", kind);
  assert.equal(mediaKindMeta("music").label, "Audio");
  assert.equal(mediaKindMeta("image/png").label, "Image");
  assert.equal(mediaKindMeta("mystery").label, "File");
});

test("library first load retries quietly, never error-first", () => {
  const lib = src("components/media/PrivateMediaLibrary.jsx");
  assert.match(lib, /const delays=\[500,1200\];/);
  assert.match(lib, /attempt<delays\.length/);
  assert.match(lib, /event==="INITIAL_SESSION"\|\|event==="TOKEN_REFRESHED"/);
  assert.match(lib, /\{error&&!loading&&<p role="alert"/);
  assert.match(lib, /bg-card p-5 text-card-foreground sm:p-6/);
  assert.match(lib, /text-red-700 dark:text-red-300/);
});
