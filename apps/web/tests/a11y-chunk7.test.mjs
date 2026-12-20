import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 7: label-wrapped file-upload controls. MediaStudio (x2) and
// SocialFeedPage wrapped their <input type="file"> in a clickable <label>
// but gave the input className="hidden" (display:none), which removes it
// from the tab order — keyboard users could not reach the upload at all,
// and the label itself is not focusable. PrivateMediaLibrary already used
// sr-only (focusable) but its label showed no focus indicator, so focus
// landed invisibly. Fix mirrors the sr-only pattern (and the
// peer-focus-visible outline used by the AI Assistance switches): inputs
// become sr-only and each label outlines when its input is focus-visible.
// No copy, layout, accept list, or upload behaviour change.

const FOCUS = /has-\[:focus-visible\]:outline\b[^"]*has-\[:focus-visible\]:outline-2/;

const UPLOADS = [
  ["components/media/ProjectEntry.jsx", "Upload <small>", 'accept="image/*,video/*,audio/*"'],
  ["pages/MediaStudio.jsx", "Upload video or image", 'accept="video/*,image/*"'],
  ["pages/MediaStudio.jsx", "Upload media", 'accept="video/*,image/*,audio/*"'],
  ["pages/SocialFeedPage.jsx", "Upload a video, image, or audio", 'accept="video/mp4,video/webm,image/png,image/jpeg,image/webp,image/gif,audio/mpeg,audio/wav,audio/ogg,audio/mp4"'],
  ["components/media/PrivateMediaLibrary.jsx", "Upload to private library", 'accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mp3,.wav,.ogg,.m4a'],
];

for (const [path, label, accept] of UPLOADS) {
  test(`${path} "${label}" upload is keyboard reachable with visible focus`, () => {
    const page = src(path);
    const at = page.indexOf(label);
    assert.ok(at > 0, `label text present: ${label}`);
    // The enclosing <label ...> opens before the text; its file input follows.
    const labelOpen = page.lastIndexOf("<label", at);
    const inputAt = page.indexOf('<input', at);
    assert.ok(labelOpen >= 0 && inputAt > at, "label wraps its file input");
    const labelTag = page.slice(labelOpen, at);
    const inputTag = page.slice(inputAt, page.indexOf(">", inputAt));
    assert.match(labelTag, FOCUS, "label outlines on input focus-visible");
    assert.match(inputTag, /type="file"/);
    assert.match(inputTag, /className="sr-only"/, "input is sr-only, not display:none");
    assert.ok(!/className="hidden"/.test(inputTag), "input is not hidden");
    assert.ok(inputTag.includes(accept), "accept list unchanged");
  });
}

test("no file input anywhere in src is display:none", () => {
  const root = new URL("../src/", import.meta.url);
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(new URL(entry.name + "/", dir)) : [new URL(entry.name, dir)]);
  for (const file of walk(root)) {
    if (!file.pathname.endsWith(".jsx")) continue;
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(/<input\b[^>]*type="file"[^>]*>/g)) {
      assert.ok(!/className="hidden"/.test(match[0]),
        `${file.pathname}: hidden file input is keyboard-unreachable`);
    }
  }
});

test("upload behaviour is unchanged", () => {
  assert.match(src("pages/MediaStudio.jsx"), /await addUpload\(file\)/);
  assert.match(src("pages/MediaStudio.jsx"), /await addUpload\(file\);/);
  assert.match(src("pages/SocialFeedPage.jsx"),
    /disabled=\{attachBusy \|\| busy\} onChange=\{attachFile\}/);
  assert.match(src("components/media/PrivateMediaLibrary.jsx"),
    /disabled=\{!verified\|\|loading\|\|!!busy\|\|rows\.length>=50\} onChange=\{e=>void upload\(e\)\}/);
});
