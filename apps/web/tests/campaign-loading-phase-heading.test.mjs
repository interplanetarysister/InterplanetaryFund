import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const myCampaigns = read("../src/pages/MyCampaigns.jsx");
const workspace = read("../src/pages/CampaignWorkspace.jsx");
const publication = read("../src/pages/MyPublication.jsx");

// Ready phases on these pages carry an <h1>, but their loading phases
// rendered only a <p role="status"> and their error phases only the
// PageError <h2>, so heading navigation found no top-level heading until
// data arrived — and never on error (same class as Community/Dashboard/
// Events). Each transient phase now carries its own <h1>, keeping the
// live role so the state is still announced.
test("my campaigns loading and error phases carry an h1", () => {
  assert.match(myCampaigns, /<h1 role="status"[^>]*>[\s\S]*?Loading your campaigns…\s*<\/h1>/);
  assert.match(myCampaigns, /phase === "error"[\s\S]*?<h1[^>]*>My campaigns<\/h1>\s*<PageError/);
  assert.doesNotMatch(myCampaigns, /<p role="status"[^>]*>[\s\S]*?Loading your campaigns/);
});

test("campaign workspace loading and error phases carry an h1", () => {
  assert.match(workspace, /<h1 role="status"[^>]*>[\s\S]*?Loading your campaign…\s*<\/h1>/);
  assert.match(workspace, /phase === "error"[\s\S]*?<h1[^>]*>Campaign Workspace<\/h1>\s*<PageError/);
  assert.doesNotMatch(workspace, /<p role="status"[^>]*>[\s\S]*?Loading your campaign/);
});

test("my publication checking phase carries an h1", () => {
  assert.match(publication, /if \(checking\)[\s\S]*?<h1 role="status"[^>]*>\s*Checking your account…\s*<\/h1>/);
});
