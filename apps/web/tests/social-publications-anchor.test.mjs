import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

// The legacy ?tab=publications deep link folds into the News tab, where
// Official publications is a section below the Reporter stories. Both
// entry points must anchor to that section (#publications), and Blogs
// scrolls to it once its async load renders it (ScrollToTop's hash timer
// fires before the section exists). The article back link goes straight
// to the anchored News tab instead of bouncing through the legacy fold.
test("publications entry points anchor to the Official publications section", () => {
  const app = read("../src/App.jsx");
  assert.match(app, /<Navigate to="\/social\?tab=news#publications" replace \/>/);
  const article = read("../src/pages/PublicationArticle.jsx");
  assert.match(article, /<Link to="\/social\?tab=news#publications"/);
  assert.doesNotMatch(article, /tab=publications/);
});

test("Blogs scrolls to the publications anchor after loading settles", () => {
  const blogs = read("../src/pages/Blogs.jsx");
  assert.match(blogs, /<section id="publications"/);
  assert.match(blogs, /hash !== "#publications"/);
  assert.match(blogs, /document\.getElementById\("publications"\)/);
  assert.match(blogs, /prefers-reduced-motion: reduce/);
});
