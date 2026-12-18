import test from "node:test";
import assert from "node:assert/strict";
import { buildDiscoverHighlights } from "../src/lib/discoverHighlights.mjs";

const rows = ["a", "b", "c", "d", "e"].map((id, i) => ({ id, status: "active", raised_amount: 10 - i }));
const ids = (list) => list.map((row) => row.id);

test("editorial order survives duplicates and stale IDs; Trending backfills disjoint slots", () => {
  const highlights = buildDiscoverHighlights(rows, ["b", "a", "b", "stale"], true);
  assert.deepEqual(ids(highlights.editorialCampaigns), ["b", "a"]);
  assert.deepEqual(ids(highlights.trendingCampaigns), ["c", "d", "e"]);
  assert.deepEqual([...highlights.highlightedIds], ["b", "a", "c", "d", "e"]);
});

test("filtered views leave every matching campaign available for the grid", () => {
  const highlights = buildDiscoverHighlights(rows, ["a"], false);
  assert.deepEqual(highlights.editorialCampaigns, []);
  assert.deepEqual(highlights.trendingCampaigns, []);
  assert.equal(highlights.highlightedIds.size, 0);
});
