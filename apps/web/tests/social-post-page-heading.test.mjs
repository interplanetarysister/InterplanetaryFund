import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const page = read("../src/pages/SocialPostPage.jsx");
const list = read("../src/components/SocialPostList.jsx");

// /social/post/:id renders inside Layout, which supplies no heading, and
// SocialPostPage itself had no <h1> in any phase (loading / missing /
// error / ready) — the post card's first heading is the discussion <h3>
// (or a featured-campaign <h2>). Screen-reader heading navigation landed
// on a page with no top-level heading. The page now carries exactly one
// visible <h1> above every phase, so the card headings nest under it.
test("social post page carries exactly one h1 inside its main", () => {
  assert.match(app, /<Route path="\/social\/post\/:id" element={<SocialPostPage \/>} \/>/);
  assert.equal(page.match(/<h1[\s>]/g)?.length, 1, "one <h1>");
  assert.equal(page.match(/<main[\s>]/g)?.length, 1, "one <main>");
  const mainStart = page.search(/<main[\s>]/);
  const h1 = page.search(/<h1[\s>]/);
  const mainEnd = page.indexOf("</main>");
  assert.ok(mainStart < h1 && h1 < mainEnd, "h1 sits inside <main>");
  assert.match(page, /<h1[^>]*>Community post<\/h1>/);
});

test("h1 renders before every phase so loading/missing/error keep it", () => {
  const h1 = page.search(/<h1[\s>]/);
  for (const phase of ["loading", "missing", "error", "ready"]) {
    const branch = page.indexOf(`phase === "${phase}"`);
    assert.ok(branch > h1, `${phase} branch follows the h1`);
  }
});

test("post card headings stay below h1 level", () => {
  assert.doesNotMatch(list, /<h1[\s>]/, "SocialPostList adds no second h1");
});
