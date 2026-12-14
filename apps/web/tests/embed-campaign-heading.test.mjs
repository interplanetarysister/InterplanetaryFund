import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const source = read("../src/pages/EmbedCampaign.jsx");

// EmbedCampaign is a standalone embed page: every phase (loading,
// missing/error, ready) must carry exactly one top-level heading so
// heading navigation never lands on a page with no h1.
test("EmbedCampaign loading phase carries an h1 with status role preserved", () => {
  assert.match(source, /<main role="status"[^>]*><h1[^>]*>Loading campaign…<\/h1><\/main>/);
});

test("EmbedCampaign missing/error phase heading keeps text and alert role", () => {
  assert.match(source, /<h1 role=\{view\.phase === "error" \? "alert" : undefined\}[^>]*>\{view\.phase === "missing" \? "Campaign unavailable\." : "Unable to load this campaign\."\}<\/h1>/);
});

test("EmbedCampaign ready phase h1 is the campaign title", () => {
  assert.match(source, /<h1 className="font-display text-lg font-semibold leading-snug text-stone-900">\{campaign\.title\}<\/h1>/);
});
