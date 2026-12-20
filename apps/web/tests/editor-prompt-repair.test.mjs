// 2026-12-20 continuation verification after PR #621: core Editor
// flow passed, but (1) Turn into a video motion prompt was empty via
// Library-Edit/fresh browser and (2) Back to Generator prompt was
// empty. Root causes: prompt metadata lived only in localStorage
// snapshot + live generator state; library rows/items carried no
// description, and turnIntoVideo read the live prompt instead of the
// image's own metadata.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  descriptionForTurnIntoVideo, mergePromptRestore, motionPromptForImage,
  parseProjectSnapshot, promptForSnapshotWrite, promptMetadataFromRow,
  serializeProjectSnapshot,
} from "../src/lib/studioProjectState.mjs";

const page = readFileSync(new URL("../src/pages/MediaStudio.jsx", import.meta.url), "utf8");
const imageStudio = readFileSync(new URL("../src/pages/AIImageStudio.jsx", import.meta.url), "utf8");
const videoStudio = readFileSync(new URL("../src/pages/AIVideoStudio.jsx", import.meta.url), "utf8");
const memberClient = readFileSync(new URL("../src/api/memberMedia.js", import.meta.url), "utf8");
const memberWorker = readFileSync(new URL("../../../worker/media/memberMedia.js", import.meta.url), "utf8");
const migration = readFileSync(new URL(
  "../../../supabase/migrations/20261220060000_ifund_member_media_prompt_metadata.sql",
  import.meta.url), "utf8");

test("motion prompt prefills from the image's own stored description", () => {
  const row = { prompt_title: "Editor render test artwork",
    prompt_description: "A glowing ringed planet rising over a hopeful valley",
    prompt_style: "interstellar" };
  const meta = promptMetadataFromRow(row);
  assert.equal(meta.description, row.prompt_description);
  assert.equal(motionPromptForImage(meta.description),
    "Animate this image: A glowing ringed planet rising over a hopeful valley");
  // No metadata: honest empty, filename never becomes a description.
  assert.equal(promptMetadataFromRow({ file_name: "ifund-generated-cover.jpg" }).description, "");
  assert.equal(motionPromptForImage(""), "");
});

test("turn into video uses item metadata, not whatever prompt is typed now", () => {
  const item = { id: "a", promptDescription: "Its own description" };
  assert.equal(descriptionForTurnIntoVideo(item, { description: "Unrelated typed prompt" }, "b"),
    "Its own description");
  // Live prompt only as fallback for the just-generated image.
  assert.equal(descriptionForTurnIntoVideo({ id: "b" }, { description: "Fresh prompt" }, "b"),
    "Fresh prompt");
  assert.equal(descriptionForTurnIntoVideo({ id: "c" }, { description: "Fresh prompt" }, "b"), "");
  assert.match(page, /description: descriptionForTurnIntoVideo\(item, imagePrompt, lastGeneratedRef\.current\?\.id\)/);
  assert.doesNotMatch(page, /url: item\.dataUrl \|\| item\.url \|\| "",\s*\n\s*description: imagePrompt\.description/);
});

test("generation stores prompt metadata on the library row", () => {
  assert.match(migration, /add column if not exists prompt_description/);
  assert.match(imageStudio, /prompt: \{ title: title\.trim\(\), description: description\.trim\(\), style \}/);
  assert.match(memberClient, /x-ifund-prompt-description/);
  assert.match(memberWorker, /cleanPromptMetadata/);
  assert.match(memberWorker, /prompt_title,prompt_description,prompt_style/);
  // Metadata is images-only and bounded server-side.
  assert.match(memberWorker, /rule\[0\]==="image"\?promptMetadata:null/);
});

test("library open restores generator prompt fill-empty, never wipes typed prompt", () => {
  const typed = { title: "Typed title", description: "Typed description", style: "cyberpunk", exactCaption: "" };
  const restored = { title: "Stored title", description: "Stored description", style: "interstellar" };
  assert.deepEqual(mergePromptRestore(typed, restored), typed);
  const filled = mergePromptRestore(
    { title: "", description: "", style: "interstellar", exactCaption: "" }, restored);
  assert.equal(filled.title, "Stored title");
  assert.equal(filled.description, "Stored description");
  assert.match(page, /async function openLibraryRow\(row\) \{[\s\S]*?mergePromptRestore\(current, rowPrompt\)/);
  assert.match(page, /promptDescription: rowPrompt\.description/);
});

test("snapshot write never clobbers a saved prompt with an empty one", () => {
  const existing = parseProjectSnapshot(serializeProjectSnapshot({
    selected: { mediaId: "m1", name: "x.jpg", kind: "image", provenance: "ifund-image",
      promptTitle: "T", promptDescription: "D", promptStyle: "interstellar" },
    prompt: { title: "Saved title", description: "Saved description", style: "interstellar" },
    caption: "",
  }));
  assert.equal(existing.selected.promptDescription, "D");
  const written = promptForSnapshotWrite(
    { title: "", description: "", style: "interstellar", exactCaption: "" }, existing);
  assert.equal(written.title, "Saved title");
  assert.equal(written.description, "Saved description");
  assert.match(page, /prompt: promptForSnapshotWrite\(imagePrompt, existing\)/);
});

test("user-edited motion prompt is never overwritten by prefill", () => {
  assert.match(videoStudio, /promptEditedRef\.current = true;\s*\n\s*setPrompt\(draft\.prompt\)/);
  assert.match(videoStudio, /if \(!promptEditedRef\.current && generatedImage\.description\)/);
  assert.match(videoStudio, /label === "Start frame" && !promptEditedRef\.current && row\.prompt_description/);
  assert.match(videoStudio, /onChange=\{\(e\) => \{ promptEditedRef\.current = true;/);
});
