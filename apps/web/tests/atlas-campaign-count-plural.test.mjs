import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mapAtlasCampaign, atlasLocationRows } from "../src/lib/atlasLocations.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const campaign = (label) => mapAtlasCampaign({
  id: label, title: label, status: "active", category: "other", map_opt_in: true,
  public_location_label: label, map_latitude: 47.6, map_longitude: -122.3,
});

test("Atlas location labels pluralize campaign counts", () => {
  const rows = atlasLocationRows([
    campaign("Seattle area, Washington"),
    campaign("Seattle area, Washington"),
    campaign("Portland, Oregon"),
  ]);
  assert.deepEqual(rows.map((row) => row.label), ["2 campaigns", "1 campaign"]);
});

test("Atlas and mobile campaign counts use the plural helper", () => {
  assert.match(src("pages/Atlas.jsx"), /plural\(coverage\.mapped, "campaign"\)/);
  assert.match(src("pages/Atlas.jsx"), /plural\(coverage\.unmapped, "campaign"\)/);
  assert.match(src("mobile/MobileStoreAtlas.jsx"), /plural\(locations\.length, "campaign"\)/);
  assert.match(src("mobile/MobileStoreDiscover.jsx"), /plural\(visible\.length, "campaign"\)/);
});
