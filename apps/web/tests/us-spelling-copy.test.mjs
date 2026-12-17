import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// IFund is a U.S. product (Washington sole proprietorship, USD pricing);
// user-visible copy uses American spelling. These sites previously mixed
// British spellings ("city-centre" beside "organizer-selected", "colour",
// "Centred", "itemised") into otherwise American copy.
const BRITISH =
  /\b(city-centre|city centre|colour|Centred|itemised|Itemised|neighbourhood|Honour|honoured)\b/;

test("atlas location copy uses American spelling", () => {
  const fields = src("components/atlas/CampaignLocationFields.jsx");
  assert.doesNotMatch(fields, BRITISH);
  assert.match(fields, /Find city center/);
  assert.match(fields, /city-center marker/);
});

test("template, help, and media-studio copy uses American spelling", () => {
  const templates = src("lib/campaignTemplates.js");
  assert.doesNotMatch(templates, BRITISH);
  assert.match(templates, /itemized up front/);
  assert.match(templates, /Itemized list/);
  assert.match(templates, /neighborhood goals/);
  assert.match(templates, /Honor a life/);
  assert.match(templates, /person being honored/);

  const help = src("lib/helpArticles.js");
  assert.doesNotMatch(help, BRITISH);
  assert.match(help, /brightness, contrast, color, and warmth/);

  const studio = src("pages/MediaStudio.jsx");
  assert.doesNotMatch(studio, BRITISH);
  assert.match(studio, /"Centered"/);
  assert.match(studio, /· color \{viewing\.saturation\}%/);
});
