import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { haptic, hapticSelect, hapticSuccess, hapticTap, hapticWarn } from "../src/lib/haptics.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const count = (source, pattern) => (source.match(pattern) || []).length;
// Slice a function body out of a source file so a pin cannot pass by
// matching a call that lives in an unrelated function.
const slice = (source, from, to) => {
  const start = source.indexOf(from);
  assert.ok(start !== -1, `missing ${from}`);
  const end = to ? source.indexOf(to, start) : -1;
  return source.slice(start, end === -1 ? undefined : end);
};

// Repo-audit gap #18 (2026-11-25): haptics.js was a complete library with
// exactly one caller — MobileBottomNav hapticTap — and hapticSelect /
// hapticSuccess / hapticWarn had zero callers. Media Studio never imported
// it, so the tactile experience the consolidation asked for did not exist
// beyond bottom-nav taps. The Studio now wires all three into the actions
// they describe: selections buzz on select, completed work on success,
// failed work on warn. The calls are no-ops on devices without the
// Vibration API, so desktop behaviour is unchanged.

test("haptics library exports all four helpers and no-ops without navigator.vibrate", () => {
  for (const fn of [haptic, hapticTap, hapticSelect, hapticSuccess, hapticWarn]) {
    assert.equal(typeof fn, "function");
  }
  // Node has no navigator: every helper must silently no-op, not throw.
  assert.doesNotThrow(() => {
    haptic();
    hapticTap();
    hapticSelect();
    hapticSuccess();
    hapticWarn();
  });
  const lib = read("src/lib/haptics.js");
  assert.match(lib, /navigator\.vibrate/);
  // Cosmic Humanism patterns: ghost 8, warm 14, milestone [20,60,20,60,40].
  assert.match(lib, /ghost: 8/);
  assert.match(lib, /warm: 14/);
  assert.match(lib, /primary: 18/);
  assert.match(lib, /surface: 10/);
  assert.match(lib, /milestone: Object\.freeze\(\[20, 60, 20, 60, 40\]\)/);
  assert.match(lib, /export const hapticTap = hapticGhost/);
  assert.match(lib, /export const hapticSelect = hapticWarm/);
  assert.match(lib, /export const hapticSuccess = hapticMilestone/);
  assert.match(lib, /export const hapticWarn = \(\) => haptic\(\[20, 40, 20\]\)/);
});

test("Media Studio imports the haptics helpers and buzzes on every selection", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /import \{ hapticSelect, hapticSuccess, hapticWarn \} from "@\/lib\/haptics"/);
  // Tab switch, platform frame, viewing grade, audio preset, tone choice.
  assert.match(page, /const setTab = \(next\) => \{\s*hapticSelect\(\);/);
  assert.ok(page.includes("onClick={() => { hapticSelect(); setFrameId(option.id); }}"), "frame select must buzz");
  assert.ok(page.includes("onClick={() => { hapticSelect(); setViewing((current) => ({ ...current, grade: grade.id })); }}"), "grade select must buzz");
  assert.match(page, /function applyPreset\(preset\) \{\s*hapticSelect\(\);/);
  assert.ok(page.includes("onClick={() => { hapticSelect(); setToneId(tone.id); }}"), "tone select must buzz");
  assert.ok(count(page, /hapticSelect\(\)/g) >= 5, `expected >= 5 hapticSelect() calls, got ${count(page, /hapticSelect\(\)/g)}`);
});

test("Media Studio buzzes success on completed work and warn on failed work", () => {
  const page = read("src/pages/MediaStudio.jsx");
  const save = slice(page, "async function saveItemToCoverStorage", "async function downloadFrameStill");
  assert.ok(save.includes("hapticSuccess()"), "cover save success must buzz");
  assert.ok(save.includes("hapticWarn()"), "cover save failure must buzz");
  const frame = slice(page, "async function downloadFrameStill", "// --- Audio:");
  assert.ok(frame.includes("hapticSuccess()"), "frame still download success must buzz");
  assert.ok(frame.includes("hapticWarn()"), "frame still download failure must buzz");
  const copy = slice(page, "function copyPostText", "return (");
  assert.ok(copy.includes("hapticSuccess()"), "post text copy success must buzz");
  assert.ok(copy.includes("hapticWarn()"), "post text copy failure must buzz");
  assert.ok(count(page, /hapticSuccess\(\)/g) >= 3, `expected >= 3 hapticSuccess() calls, got ${count(page, /hapticSuccess\(\)/g)}`);
  assert.ok(count(page, /hapticWarn\(\)/g) >= 4, `expected >= 4 hapticWarn() calls, got ${count(page, /hapticWarn\(\)/g)}`);
});

test("AI Image Studio buzzes success on generated/saved/copied work and warn on failure", () => {
  const studio = read("src/pages/AIImageStudio.jsx");
  assert.match(studio, /import \{ hapticSuccess, hapticWarn \} from "@\/lib\/haptics"/);
  const generate = slice(studio, "async function generate", "async function save");
  assert.ok(generate.includes("hapticSuccess()"), "generation success must buzz");
  assert.ok(generate.includes("hapticWarn()"), "generation failure must buzz");
  const save = slice(studio, "async function save", "async function copy");
  assert.ok(save.includes("hapticSuccess()"), "artwork save success must buzz");
  assert.ok(save.includes("hapticWarn()"), "artwork save failure must buzz");
  const copy = slice(studio, "async function copy", "return <main");
  assert.ok(copy.includes("hapticSuccess()"), "cover link copy success must buzz");
  assert.ok(copy.includes("hapticWarn()"), "cover link copy failure must buzz");
  assert.ok(count(studio, /hapticSuccess\(\)/g) >= 3, `expected >= 3 hapticSuccess() calls, got ${count(studio, /hapticSuccess\(\)/g)}`);
  assert.ok(count(studio, /hapticWarn\(\)/g) >= 3, `expected >= 3 hapticWarn() calls, got ${count(studio, /hapticWarn\(\)/g)}`);
});

test("every haptic helper now has a real caller beyond its own definition", () => {
  const nav = read("src/components/MobileBottomNav.jsx");
  const page = read("src/pages/MediaStudio.jsx");
  const studio = read("src/pages/AIImageStudio.jsx");
  assert.ok(nav.includes("hapticTap()"), "bottom nav still taps");
  assert.ok(page.includes("hapticSelect()"), "Media Studio must call hapticSelect");
  assert.ok(page.includes("hapticSuccess()") && studio.includes("hapticSuccess()"), "both Studio pages must call hapticSuccess");
  assert.ok(page.includes("hapticWarn()") && studio.includes("hapticWarn()"), "both Studio pages must call hapticWarn");
  // No other page may claim the tactile experience; the wiring stays in the
  // Studio plus the nav tap the audit already recorded.
  const callers = ["src/components/MobileBottomNav.jsx", "src/pages/MediaStudio.jsx", "src/pages/AIImageStudio.jsx"];
  for (const path of callers) {
    assert.match(read(path), /haptic/);
  }
});
