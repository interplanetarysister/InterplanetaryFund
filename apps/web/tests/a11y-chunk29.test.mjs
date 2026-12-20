import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 29: video/audio/canvas focus visibility and naming.
//
// Trace of all 16 JSX media elements (11 video, 3 audio, 2 canvas;
// MediaStudio's document.createElement("canvas") export/recorder
// surfaces are never inserted into the page):
// - 7 controlled videos (PostAccessibilityEditor, VideoWithSoundtrack,
//   MediaStudio preview, OrbitShorts, PublicationArticle,
//   CampaignDetail hero + gallery) and 2 controlled audios
//   (SoundtrackPicker previews) all carry controls + aria-label, but
//   matched no global focus-visible ring — same gap chunk 28 closed
//   for iframes. Several sit in overflow-hidden wrappers (MediaStudio
//   preview frame, OrbitShorts card), so the ring is inset.
// - 4 decorative muted previews (CampaignCard, CampaignPickerRow,
//   MediaLibraryLink thumb, Blogs publication cover) are aria-hidden inside links whose text
//   names the destination; the first three also carry tabIndex={-1} so
//   they can never become unlabeled focus stops — Blogs did not.
// - VideoWithSoundtrack's synced soundtrack <audio> is display:none
//   with no controls: not focusable, removed from the a11y tree, and
//   its state is carried by the visible sound pill + status text.
// - AudioVisualizer's canvas is decorative: aria-hidden, state in the
//   adjacent role="status" text. MediaStudio's spectrum canvas is
//   informative and aria-labeled, but a bare <canvas> has no implicit
//   role for the label to attach to, so it needs role="img".

test("controlled video/audio get an inset focus-visible ring (overflow-hidden wrappers cannot clip it)", () => {
  const css = src("index.css");
  assert.match(
    css,
    /video\[controls\]:focus-visible,\s*audio\[controls\]:focus-visible \{\s*outline: 2px solid hsl\(var\(--ring\)\);\s*outline-offset: -2px;\s*\}/,
  );
});

test("decorative preview videos are aria-hidden and out of the tab order", () => {
  for (const path of [
    "components/campaigns/CampaignPickerRow.jsx",
    "components/media/MediaLibraryLink.jsx",
    "pages/Blogs.jsx",
  ]) {
    const text = src(path);
    assert.match(text, /<video[^>]*aria-hidden="true"[^>]*tabIndex=\{-1\}/, path);
    assert.doesNotMatch(text, /<video[^>]*\bcontrols\b/, path);
  }
  const visual = src("components/campaigns/CampaignVisual.jsx");
  const decorative = visual.match(/<video[^>]*aria-hidden="true"[^>]*>/s)?.[0];
  assert.ok(decorative);
  assert.match(decorative, /tabIndex=\{-1\}/);
  assert.doesNotMatch(decorative, /\bcontrols\b/);
});

test("spectrum canvas label is exposed via role=img; visualizer canvas stays decorative", () => {
  assert.match(
    src("pages/MediaStudio.jsx"),
    /<canvas ref=\{spectrumRef\}[^>]*role="img"[^>]*aria-label="Live sound spectrum of the playing mix"/,
  );
  assert.match(src("components/media/AudioVisualizer.jsx"), /<canvas[\s\S]*?aria-hidden="true"/);
});

test("controlled media remain labeled and counts hold (coverage is load-bearing)", () => {
  const counts = { video: 0, audio: 0, canvas: 0 };
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url);
      else if (entry.name.endsWith(".jsx")) {
        const text = readFileSync(url, "utf8");
        for (const tag of Object.keys(counts)) {
          counts[tag] += (text.match(new RegExp(`<${tag}[\\s>]`, "g")) || []).length;
        }
      }
    }
  };
  walk(srcRoot);
  assert.deepEqual(counts, { video: 12, audio: 4, canvas: 2 }); // +1 workspace cover preview video (controls + aria-label, fit pass)
  for (const path of [
    "components/media/PostAccessibilityEditor.jsx",
    "components/media/VideoWithSoundtrack.jsx",
    "pages/MediaStudio.jsx",
    "pages/OrbitShorts.jsx",
    "pages/PublicationArticle.jsx",
    "pages/CampaignDetail.jsx",
    "components/campaigns/CampaignVisual.jsx",
    "components/media/SoundtrackPicker.jsx",
    "pages/CampaignWorkspace.jsx",
  ]) {
    const text = src(path);
    assert.match(text, /\bcontrols\b/, path);
    assert.match(text, /aria-label=/, path);
  }
  // The synced soundtrack element stays hidden and control-free.
  assert.match(
    src("components/media/VideoWithSoundtrack.jsx"),
    /<audio ref=\{audioRef\}[^>]*className="hidden" \/>/,
  );
});

test("no rule suppresses focus outlines for video/audio/canvas", () => {
  const css = src("index.css");
  assert.doesNotMatch(css, /(^|\s)(video|audio|canvas)[^{]*\{[^}]*outline:\s*none/);
});
