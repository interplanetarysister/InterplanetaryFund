import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

// Blogs (Stories/Newscaster) and OrbitShorts render only as tabs inside
// SocialFeedPage — /blogs, /news, /stories and /shorts all redirect to
// /social?tab=… — under the host page's <main> and <h1>. Each panel must
// therefore be a <section> with an <h2> title and subsections one level
// deeper, never a nested main or a second h1.
for (const name of ["Blogs", "OrbitShorts"]) {
  const source = read(`../src/pages/${name}.jsx`);
  test(`${name} is an embedded section with h2 title, no main/h1`, () => {
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.doesNotMatch(source, /<h1[\s>]/);
    assert.match(source, /<section className=/);
    assert.match(source, /<h2[\s>]/);
  });
}

test("Blogs subsections sit below the panel h2", () => {
  const source = read("../src/pages/Blogs.jsx");
  // StorySection + Official publications headings are h3, cards h4.
  assert.doesNotMatch(source, /<h2 className="flex items-center gap-2 text-xl/);
  assert.match(source, /<h3 className="flex items-center gap-2 text-xl/);
  assert.match(source, /<h3 id="publications-heading"/);
  assert.doesNotMatch(source, /<h3 className="mt-2 break-words/);
  assert.match(source, /<h4 className="mt-2 break-words/);
  assert.match(source, /<h4 className="break-words text-lg/);
});

test("OrbitShorts card and empty headings sit below the panel h2", () => {
  const source = read("../src/pages/OrbitShorts.jsx");
  assert.match(source, /<h3 className="text-xl font-semibold">\{item\.title\}<\/h3>/);
  assert.match(source, /<h3 className="text-lg font-semibold">No Orbit Shorts yet<\/h3>/);
});

test("social panel routes stay redirects into the Social tabs", () => {
  assert.match(app, /path="\/blogs" element=\{<Navigate to="\/social\?tab=stories" replace \/>\}/);
  assert.match(app, /path="\/news" element=\{<Navigate to="\/social\?tab=news" replace \/>\}/);
  assert.match(app, /path="\/shorts" element=\{<Navigate to="\/social\?tab=shorts" replace \/>\}/);
  // Article pages stay standalone.
  assert.match(app, /path="\/blogs\/:id" element=\{<BlogArticle \/>\}/);
});
