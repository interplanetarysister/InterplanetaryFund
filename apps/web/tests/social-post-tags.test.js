import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractHashtags, normalizeTag, splitHashtags, MAX_POST_TAGS } from "../src/lib/socialPosts.js";

const pageSource = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("extractHashtags finds lowercased, deduped tags capped at ten", () => {
  assert.equal(MAX_POST_TAGS, 10);
  assert.deepEqual(extractHashtags("Hello #IFund and #fundraiser, again #ifund!"), ["fundraiser", "ifund"]);
  assert.deepEqual(extractHashtags("no tags here"), []);
  assert.deepEqual(extractHashtags("#a #b #c #d #e #f #g #h #i #j #k #l"),
    ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]);
  assert.deepEqual(extractHashtags("#" + "a".repeat(60)), ["a".repeat(50)]);
  assert.deepEqual(extractHashtags(""), []);
  assert.deepEqual(extractHashtags(null), []);
  assert.deepEqual(extractHashtags(12), []);
});

test("normalizeTag validates ?tag= values to the stored tag form", () => {
  assert.equal(normalizeTag("ifund"), "ifund");
  assert.equal(normalizeTag("IFund"), "ifund");
  assert.equal(normalizeTag("  fund_raiser1 "), "fund_raiser1");
  assert.equal(normalizeTag("has space"), null);
  assert.equal(normalizeTag("has-dash"), null);
  assert.equal(normalizeTag(""), null);
  assert.equal(normalizeTag("a".repeat(51)), null);
  assert.equal(normalizeTag(null), null);
  assert.equal(normalizeTag(12), null);
});

test("splitHashtags preserves text and marks tags for linking", () => {
  assert.deepEqual(splitHashtags("Hello #ifund!"), [
    { text: "Hello ", tag: null },
    { text: "#ifund", tag: "ifund" },
    { text: "!", tag: null },
  ]);
  assert.deepEqual(splitHashtags("#IFund first"), [
    { text: "#IFund", tag: "ifund" },
    { text: " first", tag: null },
  ]);
  assert.deepEqual(splitHashtags("plain text"), [{ text: "plain text", tag: null }]);
  assert.deepEqual(splitHashtags(""), []);
  assert.deepEqual(splitHashtags(null), []);
});

test("the feed page wires the ?tag= filter and the list linkifies hashtags", () => {
  const page = pageSource("src/pages/SocialFeedPage.jsx");
  assert.match(page, /normalizeTag\(params\.get\("tag"\)\)/);
  assert.match(page, /listPublicPosts\(\{ before, tag \}\)/);
  assert.match(page, /Showing #\{tag\}/);
  assert.match(page, /Add #ifund to your post so it shows in the IFund tag feed/);
  const list = pageSource("src/components/SocialPostList.jsx");
  assert.match(list, /splitHashtags\(post\.body\)/);
  assert.match(list, /\/social\?tag=\$\{encodeURIComponent\(segment\.tag\)\}/);
  const feed = pageSource("src/lib/publicSocialFeed.js");
  // The tag migration (20261202000000) is applied live (verified
  // 2026-12-14): the RPC filters by p_tag server-side. The tag must be
  // normalized (no "#", lowercase, null when absent) because "" and
  // "#ifund" match nothing server-side.
  assert.match(feed, /p_tag: normalizeTag\(tag\)/);
  assert.match(feed, /buildFeedArgs\(\{ before, author, tag \}\)/);
});
