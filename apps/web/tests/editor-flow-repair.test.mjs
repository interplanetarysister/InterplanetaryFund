// 2026-12-20 signed-in verification defects in the generated-image
// to Editor flow: session-expiry state loss, provenance relabelled
// Uploaded, duplicate library copy, Editor clearing, start frame
// without thumbnail, prompt lost, stale notice, 1-item picker.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dedupeStudioItems, editorPickerOptions, motionPromptForImage,
  parseProjectSnapshot, provenanceForItem, serializeProjectSnapshot,
} from "../src/lib/studioProjectState.mjs";

const page = readFileSync(new URL("../src/pages/MediaStudio.jsx", import.meta.url), "utf8");
const imageStudio = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
const videoStudio = readFileSync(new URL("../src/pages/AIVideoStudio.jsx", import.meta.url), "utf8");
const library = readFileSync(new URL("../src/components/media/PrivateMediaLibrary.jsx", import.meta.url), "utf8");

test("provenance carries through Library -> Editor -> start frame, never Uploaded", () => {
  assert.equal(provenanceForItem({ provenance: "ifund-image", source: "cloud-library" }), "ifund-image");
  assert.equal(provenanceForItem({ source: "generated", kind: "image" }), "ifund-image");
  assert.equal(provenanceForItem({ source: "uploaded", kind: "image" }), "uploaded");
  assert.match(library, /onOpenMedia\(file,item\)/);
  assert.match(page, /provenance: row\.provenance \|\| "uploaded"/);
  assert.match(page, /provenance: provenanceForItem\(item\)/);
  assert.doesNotMatch(page, /addUpload\(file,"cloud-library"\)\s*;\s*if\(item\)\{setSelectedId/);
});

test("loading a library row references it; no duplicate copy", () => {
  const items = dedupeStudioItems([
    { id: "a", mediaId: "m1", provenance: "uploaded", name: "x.jpg" },
    { id: "b", mediaId: "m1", provenance: "ifund-image", name: "x.jpg", file: {},provenanceVerified:true },
    { id: "c", mediaId: "m2", provenance: "uploaded", name: "y.jpg" },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].provenance, "ifund-image");
  const conflict=dedupeStudioItems([{id:"old",mediaId:"m1",provenance:"ifund-image"},{id:"verified",mediaId:"m1",provenance:"uploaded",provenanceVerified:true}]);
  assert.equal(conflict[0].provenance,"uploaded");
  assert.equal(dedupeStudioItems([{id:"old",mediaId:"m1",provenance:"ifund-image"},{id:"unverified",mediaId:"m1",provenance:"uploaded"}])[0].provenance,"uploaded");
  assert.match(page, /const existing = itemsRef\.current\.find\(\(entry\) => entry\.mediaId === mediaId\)/);
  assert.match(page, /async function openLibraryRow\(row\)/);
});

test("same-owner auth events never clear Editor state; snapshot restores project", () => {
  assert.match(page, /if \(ownerRef\.current === ownerId\) return;/);
  assert.doesNotMatch(page, /setItems\(loadPersistedLibrary\(ownerId\)\);\s*setSelectedId\(""\);/);
  const raw = serializeProjectSnapshot({
    selected: { mediaId: "m1", name: "ifund-generated-cover.jpg", kind: "image", provenance: "ifund-image" },
    prompt: { title: "Editor render test artwork", description: "A glowing planet", style: "interstellar", exactCaption: "" },
    caption: "hi",
  });
  const restored = parseProjectSnapshot(raw);
  assert.equal(restored.selected.mediaId, "m1");
  assert.equal(restored.selected.provenance, "ifund-image");
  assert.equal(restored.prompt.title, "Editor render test artwork");
  assert.equal(parseProjectSnapshot("not json"), null);
  assert.match(page, /studioProjectKey\(ownerId\)/);
  assert.match(imageStudio, /refreshSession\(\)/);
});

test("generator prompt is controlled and persists across round-trips", () => {
  assert.match(page, /promptValue=\{imagePrompt\}/);
  assert.match(page, /onPromptChange=\{setImagePrompt\}/);
  assert.match(imageStudio, /const prompt = promptValue \|\| localPrompt;/);
});

test("start frame renders thumbnail + provenance; motion prompt from description", () => {
  assert.match(videoStudio, /function FrameThumb/);
  assert.match(videoStudio, /thumb_url: generatedImage\.url/);
  assert.match(videoStudio, /<FrameThumb frame=\{startFrame\}/);
  assert.equal(motionPromptForImage("A glowing planet at dawn"),
    "Animate this image: A glowing planet at dawn");
  assert.equal(motionPromptForImage(""), "");
  assert.match(videoStudio, /motionPromptForImage\(generatedImage\.description\)/);
  assert.doesNotMatch(videoStudio, /slow sunrise over a community garden/);
  // Draft restore cannot overwrite the generated frame/prompt.
  assert.match(videoStudio, /draft\.startFrame && !appliedGeneratedNonce\.current/);
});

test("notices clear on tab change in both tab bars", () => {
  assert.match(page, /const setTab = \(next\) => \{[\s\S]*?setNotice\(""\);/);
  assert.match(videoStudio, /setEditorTab\(id\); setMessage\(""\); setError\(""\);/);
});

test("editor picker lists device items plus the private library", () => {
  const options = editorPickerOptions(
    [{ id: "a", mediaId: "m1", kind: "image", name: "open.jpg", provenance: "ifund-image" }],
    [
      { id: "m1", file_name: "open.jpg", content_kind: "image", provenance: "ifund-image" },
      { id: "m2", file_name: "other.jpg", content_kind: "image", provenance: "uploaded" },
      { id: "m3", file_name: "song.mp3", content_kind: "audio", provenance: "uploaded" },
    ]);
  assert.deepEqual(options.map((o) => o.value), ["item:a", "library:m2"]);
  assert.match(page, /editorPickerOptions\(items, libraryRows\)/);
});

test("silent-reset fix preserved", () => {
  assert.match(videoStudio, /role="group" aria-label="Unified image and video editor"/);
  assert.match(imageStudio, /event\?\.stopPropagation\(\);/);
});
