import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { mergeRedirectTarget } from "../src/lib/pageMeta.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Links audit 2026-12-14: /blogs is a bare <Navigate to="/social?tab=stories">
// in App.jsx, which drops the incoming search string. Author-filtered story
// links therefore pointed at /blogs?author=<id> and silently lost the filter
// Blogs reads from ?author=. They must link straight to the stories tab,
// where SocialFeedPage preserves other query params and Blogs applies them.
test("author story links keep the author filter through the stories tab", () => {
  const campaign = read("src/pages/CampaignDetail.jsx");
  assert.match(
    campaign,
    /to=\{`\/social\?tab=stories&author=\$\{encodeURIComponent\(blogAuthor\)\}`\}/,
  );
  const profile = read("src/pages/PublicMemberProfile.jsx");
  assert.match(
    profile,
    /to=\{`\/social\?tab=stories&author=\$\{encodeURIComponent\(profile\.id\)\}`\}/,
  );
  for (const page of [campaign, profile]) {
    assert.doesNotMatch(page, /\/blogs\?author=/);
  }
  // The destination really consumes the parameter.
  const blogs = read("src/pages/Blogs.jsx");
  assert.match(blogs, /const author = news \? "" : params\.get\("author"\) \|\| "";/);
  assert.match(blogs, /listPublishedStories\(\{ author \}\)/);
});

// Bookmarked /blogs?author=<id> links must also keep the filter: the route
// uses the merge-preserving LegacyRedirect, destination tab wins.
test("bookmarked /blogs?author= keeps author through redirect", () => {
  const app = read("src/App.jsx");
  assert.match(app, /path="\/blogs" element=\{<LegacyRedirect to="\/social\?tab=stories" \/>\}/);
  assert.equal(
    mergeRedirectTarget("/social?tab=stories", "?author=abc-123", ""),
    "/social?tab=stories&author=abc-123",
  );
});
