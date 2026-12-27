import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// UX Slice 4a — MediaStudio + CreateCampaign declutter. Copy is folded,
// never deleted; stages are numbered AND named; controls are >=44px;
// touched contrast pairs pass AA text / 3:1 boundaries in both themes.

function luminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("media studio tabs name the media modes plainly, without old stage numbering", () => {
  const studio = read("src/pages/MediaStudio.jsx");
  assert.match(studio, /PROJECT_TABS\.map/);
  assert.match(studio, /aria-selected=\{mode===item\.id\}/);
  assert.match(studio, /\{item\.label\}<\/button>/);
  assert.doesNotMatch(studio, /Stage \$\{index \+ 1\}/);
});

test("editor detail folds into numbered stage cards, copy preserved", () => {
  const studio = read("src/pages/MediaStudio.jsx");
  for (const stage of ["1. Platform framing", "2. Subject in frame", "3. Viewing controls",
    "Import a video from a link (optional)", "What editing changes"]) {
    assert.match(studio, new RegExp(stage.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  // Honest copy survives the fold.
  assert.match(studio, /They do not change the original file\. Saving is optional/);
  assert.match(studio, /Linked videos stay in this session and cannot be frame-stilled/);
  assert.match(studio, /VIEWING CONTROLS — UNDER THE VIDEO, LIVE AS CHANGED/);
  // Edit button opens the folded framing card before focusing it.
  assert.match(studio, /fieldset\.closest\("details"\)/);
});

test("audio splits into four numbered stages, only tracks open by default", () => {
  const studio = read("src/pages/MediaStudio.jsx");
  for (const title of ["1. Tracks", "2. Voice & presets", "3. Play & download", "4. Sound check"]) {
    assert.ok(studio.includes(`title="${title}"`), title);
  }
  assert.match(studio, /title="2\. Voice & presets"[^>]*defaultOpen=\{false\}/);
  // Video is no longer a folded section: the unified editor is the
  // Generator tab itself (owner no-scroll repair 2026-12-20).
  assert.doesNotMatch(studio, /title="Make a video"/);
  assert.match(studio, /<AIVideoStudio[\s\S]*?imageStudio=\{/);
  // Required audio honesty copy preserved.
  assert.match(studio, /Music-softening under voice is live playback only and is not baked into the file/);
});

test("create summaries are 44px and optional help folds behind ZENITH cards", () => {
  const create = read("src/pages/CreateCampaign.jsx");
  assert.doesNotMatch(create, /<summary className="cursor-pointer py-2/);
  assert.doesNotMatch(create, /min-h-10 items-center gap-2/);
  for (const label of ["Name help from ZENITH (optional)", "Story help from ZENITH (optional)",
    "More AI creations (optional)", "Talk through it with ZENITH (optional)"]) {
    assert.ok(create.includes(label), label);
  }
  // Trial balance (quota honesty) and publish authorization stay visible.
  assert.match(create, /<TrialCreationBalance compact \/>/);
  assert.match(create, /"Publish campaign"/);
  assert.match(create, /Publishing does not need an AI review or a story-length target/);
});

test("touched contrast pairs pass in both themes", () => {
  // Media hero eyebrow: cyan-700 on light bg, cyan-300 on dark bg.
  assert.ok(ratio("#0e7490", "#f8fafc") >= 4.5);
  assert.ok(ratio("#67e8f9", "#080c19") >= 4.5);
  // Editor dark card text/borders.
  assert.ok(ratio("#cbd5e1", "#0b0f1e") >= 4.5);
  assert.ok(ratio("#94a3b8", "#0b0f1e") >= 4.5);
  assert.ok(ratio("#fde047", "#0b0f1e") >= 4.5);
  assert.ok(ratio("#64748b", "#0b0f1e") >= 3); // slate-500 borders
  assert.ok(ratio("#000000", "#facc15") >= 4.5); // hazard buttons
  // Input/button borders (hsl 215 16% 47% = #65758b) both themes.
  assert.ok(ratio("#65758b", "#ffffff") >= 3);
  assert.ok(ratio("#65758b", "#131c30") >= 3);
  // Muted text both themes.
  assert.ok(ratio("#58677e", "#f8fafc") >= 4.5);
  assert.ok(ratio("#a9b8ce", "#131c30") >= 4.5);
  // Create dark card: white text, slate-300, cyan-100, amber-200,
  // slate-950 on cyan-300 primary, white/50 button border composite.
  assert.ok(ratio("#ffffff", "#020617") >= 4.5);
  assert.ok(ratio("#cbd5e1", "#020617") >= 4.5);
  assert.ok(ratio("#cffafe", "#020617") >= 4.5);
  assert.ok(ratio("#fde68a", "#020617") >= 4.5);
  assert.ok(ratio("#020617", "#67e8f9") >= 4.5);
  assert.ok(ratio("#80828b", "#020617") >= 3);
  assert.ok(ratio("#94a3b8", "#020617") >= 3); // field border slate-400
});

test("glassy stage-card layer is motion-safe", () => {
  const css = read("src/styles/nav-stage.css");
  assert.match(css, /\.ifund-stage-card \{/);
  assert.match(css, /backdrop-filter: blur\(10px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.ifund-stage-card/);
});
