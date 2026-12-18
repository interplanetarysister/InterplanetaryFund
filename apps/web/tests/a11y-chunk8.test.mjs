import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 8: spinner-only async feedback. PullToRefresh (used on
// Discover and CampaignDetail) showed a spinning Loader2 icon as the only
// refresh indicator — no role="status"/aria-live announcement and the icon
// itself was not aria-hidden, so screen-reader users got no signal that a
// refresh was running (or an unnamed graphic). Fix mirrors the codebase's
// other loading states (role="status" + text, aria-hidden spinner): the
// icon becomes decorative and an sr-only status announces "Refreshing…"
// while refreshing. No visual, layout, gesture, or refresh behaviour change.

test("PullToRefresh spinner is decorative and refresh is announced", () => {
  const code = src("components/mobile/PullToRefresh.jsx");
  const spinner = code.match(/<Loader2\b[^>]*\/>/);
  assert.ok(spinner, "spinner present");
  assert.match(spinner[0], /aria-hidden="true"/, "spinner icon is aria-hidden");
  assert.match(
    code,
    /\{refreshing && <span role="status" className="sr-only">Refreshing…<\/span>\}/,
    "sr-only role=status announces the refresh while it runs",
  );
});

test("PullToRefresh behaviour is unchanged", () => {
  const code = src("components/mobile/PullToRefresh.jsx");
  assert.match(code, /Promise\.resolve\(onRefresh\?\.\(\)\)\.finally/);
  assert.match(code, /const THRESHOLD = 70;/);
  assert.match(code, /height: refreshing \? THRESHOLD : pull/);
  assert.match(src("pages/Discover.jsx"), /<PullToRefresh onRefresh=\{\(\) => setRefreshKey/);
  assert.match(src("pages/CampaignDetail.jsx"), /<PullToRefresh onRefresh=\{load\}/);
});
