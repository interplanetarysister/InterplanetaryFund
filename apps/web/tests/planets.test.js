import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PLANET_PURCHASE_DISCLOSURE, planetPurchaseLine, topUpNeeded,
  validPlanetAmount, featuredHours, feedScore, rankFeed, chronologicalFeed,
} from "../src/lib/planets.mjs";
import { helpArticles, helpArticleBySlug } from "../src/lib/helpArticles.js";

const now = Date.parse("2026-12-13T12:00:00Z");
const entry = (id, hoursAgo) => ({ id, posted_at: new Date(now - hoursAgo * 3600000).toISOString() });

test("purchase copy is minimal and required-only", () => {
  assert.equal(planetPurchaseLine(10), "10 planets · $10");
  for (const [pack, line] of [[5, "5 planets · $5"], [25, "25 planets · $25"], [50, "50 planets · $50"]])
    assert.equal(planetPurchaseLine(pack), line);
  assert.match(PLANET_PURCHASE_DISCLOSURE, /maintenance & improvement/);
  assert.match(PLANET_PURCHASE_DISCLOSURE, /thank-you gift, points only, no cash value/);
  assert.doesNotMatch(PLANET_PURCHASE_DISCLOSURE, /donat|tax|creator.*cash/i);
});
test("wallet top-up and amounts", () => {
  assert.equal(topUpNeeded(3, 10), 7);
  assert.equal(topUpNeeded(10, 3), 0);
  assert.equal(validPlanetAmount(1), true);
  assert.equal(validPlanetAmount(0), false);
  assert.equal(validPlanetAmount(1.5), false);
});
test("featured pricing", () => {
  assert.equal(featuredHours(9), 0);
  assert.equal(featuredHours(10), 24);
  assert.equal(featuredHours(25), 48);
});
test("planets are strongest signal with diminishing returns and decay", () => {
  const fresh = entry("a", 0), old = entry("b", 72);
  assert.ok(feedScore(fresh, { now }) > feedScore(old, { now }));
  assert.ok(feedScore(old, { planets: 20, now }) > feedScore(fresh, { now }));
  const gain1 = feedScore(fresh, { planets: 10, now }) - feedScore(fresh, { planets: 0, now });
  const gain2 = feedScore(fresh, { planets: 110, now }) - feedScore(fresh, { planets: 100, now });
  assert.ok(gain1 > gain2 * 5);
});
test("rankFeed caps featured, labels repeat for climbing", () => {
  const entries = Array.from({ length: 16 }, (_, i) => entry(`e${i}`, i));
  const signals = { e5: { planets: 30 } };
  const ranked = rankFeed(entries, signals, { now, featuredIds: new Set(["e10", "e11", "e12"]) });
  assert.equal(ranked.filter(e => e._featured).length, 2); // cap 1 per 8
  assert.equal(ranked[0]._featured, true);
  assert.equal(ranked.filter(e => e._repeat).length, 1);
  assert.equal(ranked.find(e => e._repeat).id, "e5");
});
test("chronologicalFeed is newest first", () => {
  assert.deepEqual(chronologicalFeed([entry("a", 5), entry("b", 1)]).map(e => e.id), ["b", "a"]);
});
test("planets help article is searchable", () => {
  const article = helpArticleBySlug("planets");
  assert.ok(article);
  assert.equal(article.category, "Community");
  const haystack = [article.question, article.description, article.answer, article.category].join(" ").toLowerCase();
  for (const term of ["planets", "upvote", "leaderboard", "featured", "no cash value", "maintenance"])
    assert.ok(haystack.includes(term), term);
  // Buying is readiness-gated on the web; not available in the app yet.
  assert.match(article.answer, /When buying is shown as available on the web/);
  assert.match(article.answer, /not available in the mobile app yet/);
  assert.match(article.answer, /not available in the mobile app yet/);
  assert.match(article.answer, /not a tax-deductible donation/);
  assert.equal(new Set(helpArticles.map(a => a.slug)).size, helpArticles.length);
});
test("migration is points-only with no cash-out path", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20261213010000_ifund_planets.sql", import.meta.url), "utf8");
  assert.match(sql, /ifund_planet_upvote/);
  assert.match(sql, /lifetime_received/);
  assert.doesNotMatch(sql, /50\/50|cash.?out.*exchange|withdraw/i);
  assert.match(sql, /revoke all on function public\.ifund_planet_credit_purchase/);
});
