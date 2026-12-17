import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plural } from "../src/lib/plural.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("count nouns pluralize singular values", () => {
  assert.equal(plural(1, "recommendation"), "1 recommendation");
  assert.equal(plural(1, "document"), "1 document");
  assert.equal(plural(1, "organizer"), "1 organizer");
  assert.equal(plural(1, "task"), "1 task");
  assert.equal(plural(1, "word"), "1 word");
  assert.equal(plural(2, "word"), "2 words");
});

test("reachable count sites use the plural helper, never raw count + noun", () => {
  const specialist = src("components/agents/SpecialistServiceWorkspace.jsx");
  assert.match(specialist, /Set \{plural\(review\.items\.length, "recommendation"\)\} to/);
  assert.match(specialist, /only \{plural\(review\.items\.length, "record"\)\}/);

  assert.match(
    src("components/permissions/CampaignDocumentPermissions.jsx"),
    /\{plural\(records\.length,"document"\)\} loaded/,
  );
  assert.match(
    src("mobile/MobileStoreAccount.jsx"),
    /\{plural\(blocked\.length, "organizer"\)\} blocked/,
  );
  assert.match(
    src("pages/MissionWorkspace.jsx"),
    /\{done\} of \{plural\(tasks\.length, "task"\)\} completed/,
  );
  assert.match(
    src("pages/StoryAgent.jsx"),
    /Current draft: \{plural\(briefAudit\.words, "word"\)\}\./,
  );
  assert.match(
    src("pages/CampaignAnalysis.jsx"),
    /\$\{row\.earned\} of \$\{plural\(row\.max, "point"\)\}/,
  );
});
