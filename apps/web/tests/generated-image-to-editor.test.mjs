// Owner directive 2026-12-20: a generated image must render in the
// media player/editor, not only save to the library — ready to view,
// edit, publish, turn into a video, or add sounds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../src/pages/MediaStudio.jsx", import.meta.url), "utf8");
const imageStudio = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
const videoStudio = readFileSync(new URL("../src/pages/AIVideoStudio.jsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles-ifund-studio.css", import.meta.url), "utf8");

test("generation completion auto-opens the image in the Editor as selected asset", () => {
  const handler = page.slice(page.indexOf("function handleArtworkReady"), page.indexOf("function handleArtworkStored"));
  assert.match(handler, /setSelectedId\(item\.id\)/);
  assert.match(handler, /setTab\("editor"\)/);
  assert.doesNotMatch(handler, /Send it to the Editor when you are ready/);
});

test("generator stays mounted hidden so prompt/settings survive the auto-open", () => {
  assert.match(page, /id="studio-panel-generator"[^>]*hidden=\{editing\|\|mode==="library"\}/);
  assert.match(css, /\.ifund-studio-generator-panel\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(page, /\{tab === "generator" && \(/);
});

test("auto-save receipt hands the private-library row to the unified project", () => {
  assert.match(imageStudio, /const receipt = await autoSaveGeneratedImage/);
  assert.match(imageStudio, /onArtworkStored\?\.\(\{ mediaId: receipt\.id/);
  assert.match(page, /onArtworkStored=\{handleArtworkStored\}/);
  assert.match(page, /setGeneratedImage\(\{ nonce: Date\.now\(\), ownerId: ownerRef.current, mediaId/);
});

test("generated image becomes the video start frame; Turn into a video opens Video tab", () => {
  assert.match(videoStudio, /generatedImage, videoFocusNonce/);
  assert.match(videoStudio, /setStartFrame\(\{ media_id: generatedImage\.mediaId/);
  assert.match(videoStudio, /setEditorTab\("video"\)/);
  assert.match(page, /onClick=\{\(\) => turnIntoVideo\(selected\)\}>\s*Turn into a video/);
  // No fake claim when the still cannot be loaded.
  assert.match(page, /cannot be loaded as a start frame from this session/);
});

test("editor action bar: add sounds and publish retain the selected image", () => {
  assert.match(page, /onClick=\{\(\) => setTab\("audio"\)\}>\s*Add sounds/);
  assert.match(page, /onClick=\{\(\) => setTab\("publish"\)\}>\s*Publish/);
  assert.match(page, /Sounds for \{selected\.name\}/);
  assert.match(page, /is the item that will\s*\n?\s*post, with your caption below/);
});

test("provenance stays IFund-generated and silent-reset fix is not regressed", () => {
  assert.match(page, /provenanceMeta\(provenanceForItem\(selected\)\)\.label/);
  assert.match(videoStudio, /role="group" aria-label="Unified image and video editor"/);
  assert.match(imageStudio, /event\?\.stopPropagation\(\)/);
});
