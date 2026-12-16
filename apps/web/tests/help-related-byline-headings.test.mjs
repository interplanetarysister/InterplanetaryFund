import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { helpArticles, helpArticleBySlug, splitHelpAnswer } from "../src/lib/helpArticles.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Dec 14 audit leftovers (verified still present on origin/main 0c0d915d7):
// help answers rendered their trailing "Related: /help/<slug>" line as raw
// paths, /our-story never named the founder, and the Mission ready phase
// plus Profile/PublicMemberProfile loading phases had no <h1>.

test("splitHelpAnswer strips the raw Related line and returns slugs", () => {
  const { body, relatedSlugs } = splitHelpAnswer(
    "Body text.\n\nRelated: /help/discover-campaigns and /help/download-and-install.",
  );
  assert.equal(body, "Body text.");
  assert.deepEqual(relatedSlugs, ["discover-campaigns", "download-and-install"]);
});

test("splitHelpAnswer leaves answers without a Related line untouched", () => {
  const { body, relatedSlugs } = splitHelpAnswer("Read /terms and /privacy.");
  assert.equal(body, "Read /terms and /privacy.");
  assert.deepEqual(relatedSlugs, []);
});

test("every bundled Related slug resolves to a titled article", () => {
  let checked = 0;
  for (const article of helpArticles) {
    const { body, relatedSlugs } = splitHelpAnswer(article.answer);
    assert.doesNotMatch(body, /Related: \/help\//, `${article.slug} body keeps no raw Related line`);
    for (const slug of relatedSlugs) {
      checked += 1;
      assert.ok(helpArticleBySlug(slug)?.question, `${article.slug} -> ${slug} has a title`);
    }
  }
  assert.ok(checked > 0, "at least one Related link was checked");
});

test("help article page renders Related as titled links, not raw paths", () => {
  const page = read("../src/pages/HelpArticle.jsx");
  assert.match(page, /splitHelpAnswer\(state\.answer \|\| article\.answer\)/);
  assert.match(page, /aria-label="Related articles"/);
  assert.match(page, /\{relatedArticle\.question\}/);
});

test("our story names the founder", () => {
  const story = read("../src/pages/OurStory.jsx");
  assert.match(story, /Michelle Rogers<\/span>, founder of Interplanetary Fund/);
});

test("mission ready phase and profile loading phases carry an h1", () => {
  const mission = read("../src/pages/MissionWorkspace.jsx");
  assert.match(mission, /<h1 className="sr-only">\{mission\.title \|\| "Private Mission workspace"\}<\/h1>/);
  const profile = read("../src/pages/Profile.jsx");
  assert.match(profile, /<h1 role="status"[^>]*>Loading your profile…<\/h1>/);
  const publicProfile = read("../src/pages/PublicMemberProfile.jsx");
  assert.match(publicProfile, /<h1 role="status"[^>]*>Loading member profile…<\/h1>/);
  assert.match(publicProfile, /<h1 role="alert"[^>]*>\{error\}<\/h1>/);
});

test("disabled Ask button stays readable (Dec 14 contrast note)", () => {
  const css = read("../src/styles/agent-team.css");
  assert.match(css, /\.ifund-agents-submit:disabled \{ opacity:\.78;/);
  assert.doesNotMatch(css, /\.ifund-agents-submit:disabled \{ opacity:\.51;/);
});
