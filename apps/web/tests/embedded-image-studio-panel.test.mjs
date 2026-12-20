import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const media = read("../src/pages/MediaStudio.jsx");
const source = read("../src/pages/AIImageStudio.jsx");

// AIImageStudio has no standalone route — it renders only as a tab panel
// inside MediaStudio (/media-studio), under the host page's <main> and
// <h1> "Media Studio". It must therefore be a <section> with an <h2>
// title and subsections one level deeper, never a nested main or a
// second h1 (same class as the embedded social/admin panels).
test("AIImageStudio is an embedded section with h2 title, no main/h1", () => {
  assert.doesNotMatch(source, /<main[\s>]/);
  assert.doesNotMatch(source, /<h1[\s>]/);
  assert.match(source, /<section aria-label="AI Image Studio"/);
  assert.match(source, /<h2 className="text-3xl font-bold">AI Image Studio<\/h2>/);
});

test("AIImageStudio subsections sit below the panel h2", () => {
  assert.match(source, /<h3 className="text-xl font-semibold">Illustrate your cause<\/h3>/);
  assert.match(source, /<h3 className="text-xl font-semibold">Review \{artworkKind/);
  assert.match(source, /<h4 className="font-semibold">Words on the illustration \(optional\)<\/h4>/);
  assert.match(source, /<h4 className="font-semibold">Improve an image you already have \(optional\)<\/h4>/);
});

test("AIImageStudio stays embedded-only (no standalone route)", () => {
  // If a standalone route is ever added, the demotion must be revisited.
  assert.doesNotMatch(app, /AIImageStudio/);
  assert.match(app, /path="\/media-studio" element=\{<MemberAccess><MediaStudio \/><\/MemberAccess>\}/);
  assert.match(media, /<AIImageStudio/);
  assert.match(media, /<h1 className="text-xl font-bold leading-tight sm:text-3xl">Media Studio<\/h1>/);
});
