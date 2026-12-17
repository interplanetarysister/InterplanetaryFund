import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAGE_TITLES, SAFE_REDIRECTS } from "../src/lib/pageMeta.mjs";
import { isKnownSpaPath } from "../functions/[[path]].js";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const blogs = readFileSync(new URL("../src/pages/Blogs.jsx", import.meta.url), "utf8");

/* Signed-out verification (2026-12-15, loop run 876th) found /newscaster
   rendering the real 404 page even though "IFund Newscaster" is the News
   tab's public name, the News tab announcing "Loading stories…", and the
   editorial nav linking through the /blogs and /news redirect hops. */

test("/newscaster aliases to the News tab instead of 404ing", () => {
  assert.equal(SAFE_REDIRECTS["/newscaster"], "/social?tab=news");
  assert.match(
    app,
    /<Route path="\/newscaster" element=\{<LegacyRedirect to="\/social\?tab=news" \/>} \/>/,
  );
  assert.equal(isKnownSpaPath("/newscaster"), true);
  assert.equal(PAGE_TITLES["/newscaster"], "IFund Newscaster");
});

test("News tab loading copy names news, not stories", () => {
  assert.match(blogs, /news \? "Loading news…" : "Loading stories…"/);
});

test("editorial nav links straight to the social tabs, no redirect hop", () => {
  assert.match(blogs, /to="\/social\?tab=stories"[^>]*>Stories &amp; Blogs</);
  assert.match(blogs, /to="\/social\?tab=news"[^>]*>Newscaster</);
  assert.doesNotMatch(blogs, /to="\/blogs" aria-current/);
  assert.doesNotMatch(blogs, /to="\/news" aria-current/);
});
