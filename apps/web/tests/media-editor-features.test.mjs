import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  SUBJECT_ANCHOR_X,
  SUBJECT_ANCHOR_Y,
  anchorForId,
  anchorObjectPosition,
  cropOffsets,
  gradedExportFilename,
  pickRecorderMimeType,
  platformNotesForFrame,
} from "../src/lib/mediaStudio.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Media Studio Editor features (workstream 3, branch A): per-platform
// safe-zone notes, manual subject anchor, graded video export, and
// video URL import. All free, in-browser, and honest — no AI reframe,
// no tracking percentage, no compliance claim, no invented result.

test("per-platform safe-zone notes name the platforms for each frame without claiming a check", () => {
  const vertical = platformNotesForFrame("9:16");
  assert.match(vertical.platforms, /TikTok/);
  assert.match(vertical.platforms, /Reels/);
  assert.match(vertical.platforms, /Shorts/);
  assert.match(vertical.note, /safe zone/);
  assert.match(vertical.note, /right edge with buttons/);
  const square = platformNotesForFrame("1:1");
  assert.match(square.platforms, /Instagram feed/);
  assert.match(square.platforms, /Facebook feed/);
  const portrait = platformNotesForFrame("4:5");
  assert.match(portrait.platforms, /LinkedIn/);
  const wide = platformNotesForFrame("16:9");
  assert.match(wide.platforms, /X/);
  assert.match(wide.platforms, /YouTube/);
  assert.equal(platformNotesForFrame("nope").id, "9:16");
  const lib = read("src/lib/mediaStudio.mjs");
  assert.doesNotMatch(lib, /100% Pass/i);
  assert.doesNotMatch(lib, /passed/i);
  assert.match(lib, /Text guidance only: the Studio cannot measure/);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /platformNotesForFrame\(frameId\)/);
  assert.match(page, /frameNotes\.platforms/);
  assert.match(page, /frameNotes\.note/);
});

test("manual subject anchor crops to the chosen edge; centre matches the old behaviour", () => {
  // Wide source into a vertical frame: the crop is horizontal.
  const centre = cropOffsets({ sourceWidth: 1920, sourceHeight: 1080, targetAspect: 9 / 16, anchorX: "center", anchorY: "center" });
  assert.equal(centre.sw, 607.5);
  assert.equal(centre.sx, (1920 - 607.5) / 2);
  assert.equal(centre.sy, 0);
  assert.equal(centre.sh, 1080);
  const left = cropOffsets({ sourceWidth: 1920, sourceHeight: 1080, targetAspect: 9 / 16, anchorX: "left", anchorY: "center" });
  assert.equal(left.sx, 0);
  assert.equal(left.sw, 607.5);
  const right = cropOffsets({ sourceWidth: 1920, sourceHeight: 1080, targetAspect: 9 / 16, anchorX: "right", anchorY: "center" });
  assert.equal(right.sx, 1920 - 607.5);
  // Tall source into a wide frame: the crop is vertical.
  const top = cropOffsets({ sourceWidth: 1080, sourceHeight: 1920, targetAspect: 16 / 9, anchorX: "center", anchorY: "top" });
  assert.equal(top.sy, 0);
  assert.equal(top.sh, 607.5);
  const bottom = cropOffsets({ sourceWidth: 1080, sourceHeight: 1920, targetAspect: 16 / 9, anchorX: "center", anchorY: "bottom" });
  assert.equal(bottom.sy, 1920 - 607.5);
  // Matching aspect: no crop at all, whatever the anchor.
  assert.deepEqual(
    cropOffsets({ sourceWidth: 1080, sourceHeight: 1080, targetAspect: 1, anchorX: "left", anchorY: "bottom" }),
    { sx: 0, sy: 0, sw: 1080, sh: 1080 },
  );
  assert.deepEqual(cropOffsets({ sourceWidth: 0, sourceHeight: 0, targetAspect: 1 }), { sx: 0, sy: 0, sw: 0, sh: 0 });
  assert.equal(anchorObjectPosition("left", "top"), "left top");
  assert.equal(anchorObjectPosition("right", "bottom"), "right bottom");
  assert.equal(anchorObjectPosition(), "center center");
  assert.deepEqual(SUBJECT_ANCHOR_X.map((entry) => entry.id), ["left", "center", "right"]);
  assert.deepEqual(SUBJECT_ANCHOR_Y.map((entry) => entry.id), ["top", "center", "bottom"]);
  assert.equal(anchorForId(SUBJECT_ANCHOR_X, "nope").id, "center");
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /SUBJECT IN FRAME/);
  assert.match(page, /No tracking and no score/);
  assert.match(page, /cropOffsets\(\{/);
  assert.match(page, /objectPosition: anchorPosition/);
  assert.match(page, /PREVIEW CHECK — frame \{frame\.label\} · safe zone \{safeZone \? "on" : "off"\} · subject \{anchorX\}\/\{anchorY\}/);
  assert.doesNotMatch(page, /subject lock/i);
  assert.doesNotMatch(page, /Subject Lock/);
});

test("graded video export records the preview with its sound and refuses honestly when it cannot", () => {
  assert.equal(gradedExportFilename("9:16"), "ifund-graded-9x16.webm");
  assert.equal(gradedExportFilename("16:9"), "ifund-graded-16x9.webm");
  assert.equal(pickRecorderMimeType((type) => type === "video/webm"), "video/webm");
  assert.equal(pickRecorderMimeType(() => false), "");
  assert.equal(pickRecorderMimeType(undefined), "");
  assert.equal(pickRecorderMimeType((type) => type.startsWith("video/webm;codecs=vp9")), "video/webm;codecs=vp9,opus");
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /function downloadGradedVideo\(\)/);
  assert.match(page, /Download graded video \(current look \+ frame\)/);
  assert.match(page, /canvas\.captureStream\(30\)/);
  assert.match(page, /createMediaElementSource\(video\)/);
  assert.match(page, /createMediaStreamDestination\(\)/);
  assert.match(page, /new MediaRecorder\(stream, \{ mimeType \}\)/);
  assert.match(page, /context\.filter = filter/);
  assert.match(page, /Clips longer than 2 minutes cannot be exported/);
  assert.match(page, /This browser cannot record a graded video/);
  assert.match(page, /This browser cannot bake the viewing settings into a video/);
  assert.match(page, /records the clip in real time with sound from the original file, not a separately attached soundtrack/);
  assert.match(page, /The original file is unchanged/);
  // A natural end pauses the element too — only a real mid-clip pause
  // may fail the export.
  assert.match(page, /if \(video\.ended\) return;/);
  // Linked videos have no playable file here, so they get no export.
  assert.match(page, /selected\.kind === "video" && !selected\.embed/);
});

test("video URL import accepts approved links for preview and never fetches an unapproved one", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /import \{ publicMediaDirectSources, videoFromUrl \} from "@\/lib\/videoLinks\.js"/);
  assert.match(page, /function importVideoFromLink\(\)/);
  assert.match(page, /Import a video from a link/);
  assert.match(page, /videoFromUrl\(value, \{ directSources: publicMediaDirectSources\(window\.location\.origin\) \}\)/);
  assert.match(page, /That link is not a YouTube, Vimeo or IFund public video link/);
  assert.match(page, /<iframe src=\{selected\.url\}/);
  assert.match(page, /Open on \{selected\.provider/);
  assert.match(page, /Linked videos stay in this session and cannot be frame-stilled or graded-exported/);
  assert.match(page, /embed: found\.type !== "direct"/);
  assert.doesNotMatch(page, /fetch\(value\)/);
});
