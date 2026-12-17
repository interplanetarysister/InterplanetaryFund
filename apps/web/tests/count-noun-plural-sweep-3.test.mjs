import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plural } from "../src/lib/plural.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("count nouns pluralize singular values (sweep 3)", () => {
  assert.equal(plural(1, "eligible supporter"), "1 eligible supporter");
  assert.equal(plural(1, "recorded task"), "1 recorded task");
  assert.equal(plural(1, "task record"), "1 task record");
  assert.equal(plural(1, "approved U.S. campaign"), "1 approved U.S. campaign");
  assert.equal(plural(1, "location"), "1 location");
  assert.equal(plural(1, "point"), "1 point");
  assert.equal(plural(1, "opted-in campaign location"), "1 opted-in campaign location");
  assert.equal(plural(1, "published campaign"), "1 published campaign");
  assert.equal(
    plural(1, "draft or paused campaign", "drafts or paused campaigns"),
    "1 draft or paused campaign",
  );
  assert.equal(
    plural(2, "draft or paused campaign", "drafts or paused campaigns"),
    "2 drafts or paused campaigns",
  );
  assert.equal(plural(1, "second"), "1 second");
});

test("reachable count sites use the plural helper, never raw count + noun (sweep 3)", () => {
  assert.match(
    src("components/agents/SpecialistServiceWorkspace.jsx"),
    /plural\(outcome\.delivered, "eligible supporter"\)/,
  );
  const metrics = src("components/analytics/CampaignMetrics.jsx");
  assert.match(metrics, /label:plural\(value,"recorded task"\)/);
  assert.match(metrics, /valueText=\{plural\(count,"task record"\)\}/);
  assert.match(
    src("components/atlas/USCampaignMap.jsx"),
    /plural\(plotted,"approved U\.S\. campaign"\)\+" at "\+plural\(clusters\.length,"location"\)/,
  );
  const readiness = src("components/campaigns/CampaignReadinessScore.jsx");
  assert.match(readiness, /label:row\.earned\+" \/ "\+plural\(row\.max,"point"\)/);
  assert.match(readiness, /label:plural\(100-review\.total,"point"\)/);
  const atlas = src("pages/Atlas.jsx");
  assert.match(atlas, /valueText=\{plural\(markers\.length,"opted-in campaign location"\)\}/);
  assert.match(atlas, /plural\(coverage\.published,"published campaign"\)/);
  assert.match(
    atlas,
    /plural\(coverage\.nonPublic,"draft or paused campaign","drafts or paused campaigns"\)/,
  );
  assert.match(
    src("components/campaigns/PrepublicationGate.jsx"),
    /character\{audit\.storyCharacters===1\?"":"s"\}/,
  );
  assert.match(
    src("pages/AIVideoStudio.jsx"),
    /plural\(entry\.quota_seconds,"second"\)/,
  );
});
