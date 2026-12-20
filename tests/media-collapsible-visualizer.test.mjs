// Regression contract for the 2026-12-12 design directive: colorful media
// maker, audio visuals attached to generated videos, collapsible sections,
// and the Discover/Agents history repairs. Source-level assertions only —
// signed-in browser acceptance is still required before claiming live.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("CollapsibleSection is an accessible button/region pair that keeps content mounted", () => {
  const src = read("apps/web/src/components/ui/CollapsibleSection.jsx");
  assert.match(src, /aria-expanded=\{open\}/);
  assert.match(src, /aria-controls=\{panelId\}/);
  assert.match(src, /role="region"/);
  assert.match(src, /hidden=\{!open\}/);
  assert.match(src, /type="button"/);
});

test("AudioVisualizer measures the real clip through an analyser, never fakes levels", () => {
  const src = read("apps/web/src/components/media/AudioVisualizer.jsx");
  assert.match(src, /createMediaElementSource\(audio\)/);
  assert.match(src, /createAnalyser\(\)/);
  assert.match(src, /getByteFrequencyData/);
  assert.match(src, /analyser\.connect\(graph\.ctx\.destination\)/);
  assert.match(src, /aria-hidden="true"/);
});

test("generated-video preview attaches sound visuals and stays honest about the silent file", () => {
  const src = read("apps/web/src/components/media/VideoWithSoundtrack.jsx");
  assert.match(src, /<AudioVisualizer/);
  assert.match(src, /Sound attached:/);
  assert.match(src, /not baked into the video file/); // B8 upload-safe wording
  const studio = read("apps/web/src/pages/AIVideoStudio.jsx");
  assert.match(studio, /<SoundtrackPicker videoMediaId=\{job\.media_id\}/);
  assert.match(studio, /hidden=\{editorTab !== "audio"\}/);
});

test("Media Studio is colorful and its major sections collapse", () => {
  const src = read("apps/web/src/pages/MediaStudio.jsx");
  assert.match(src, /ifund-project-heading/);
  // Hazard yellow/black studio tabs replaced per-tab accent colors (owner directive 2026-12-12/13); the web declutter test forbids TAB_ACCENTS.
  assert.match(src, /ifund-studio-tab/);
  assert.doesNotMatch(src, /TAB_ACCENTS/);
  for (const title of ["1. Tracks", "Library", "Publish"]) {
    assert.match(src, new RegExp(`<CollapsibleSection title="${title}"`));
  }
  const css = read("apps/web/src/styles-ifund-studio.css");
  assert.match(css, /\.ifund-collapsible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.ifund-card-title/);
});

test("Agents and Discover tabs push history; Discover search syncs to ?q=", () => {
  const agents = read("apps/web/src/pages/AgentsTeam.jsx");
  assert.doesNotMatch(agents, /nextParams\.set\("tab",tabFromParam\(next\)\);\s*setParams\(nextParams,\{replace:true\}\)/);
  const discover = read("apps/web/src/pages/Discover.jsx");
  // Search text is local state mirrored into ?q= (useSearchParamInput):
  // binding the input to the URL param ate characters while typing.
  assert.match(discover, /useSearchParamInput\("q"\)/);
  const hook = read("apps/web/src/hooks/useUrlState.js");
  assert.match(hook, /next\.set\(param, value\)/);
  assert.match(hook, /params\.get\(param\)/);
});
