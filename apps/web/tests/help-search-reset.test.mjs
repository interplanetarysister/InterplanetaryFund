import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clearHelpSearchLocation } from "../src/lib/helpSearchLocation.mjs";
import { searchHelpArticles } from "../src/lib/helpArticles.js";

test("Help reset removes duplicate search/filter parameters and preserves other context and anchor", () => {
  const location = { pathname: "/help", search: "?q=first&q=second&category=legal&tab=help&request=abc&utm_source=crew", hash: "#faq" };
  assert.deepEqual(clearHelpSearchLocation(location), {
    pathname: "/help", search: "?tab=help&request=abc&utm_source=crew", hash: "#faq",
  });
  assert.equal(clearHelpSearchLocation({ pathname: "/help", search: "?q=no+hits&category=legal", hash: "" }).search, "");
});

test("Help empty results recover to articles when the UI clears its local and URL filters", () => {
  const articles = [{ slug: "example", question: "How do I start a campaign?", category: "Getting Started" }];
  const before = { pathname: "/help", search: "?q=unmatched&category=legal&tab=help", hash: "" };
  const params = new URLSearchParams(before.search);
  assert.equal(searchHelpArticles(articles, params.get("q"), params.get("category")).length, 0);
  const after = new URLSearchParams(clearHelpSearchLocation(before).search);
  assert.deepEqual(searchHelpArticles(articles, after.get("q"), after.get("category")), articles);
  const page = readFileSync(new URL("../src/pages/Help.jsx", import.meta.url), "utf8");
  assert.match(page, /syncQueryLocal\(""\); navigate\(clearHelpSearchLocation\(location\), \{ replace: true \}\)/);
});
