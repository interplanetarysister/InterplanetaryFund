import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const community = read("../src/pages/CommunityDetail.jsx");
const dashboard = read("../src/pages/Dashboard.jsx");
const events = read("../src/pages/Events.jsx");

// Ready phases on these pages carry an <h1>, but their loading and error
// phases rendered only a <p role="status"> / <p role="alert"> (Dashboard:
// bare text inside <main>), so screen-reader heading navigation landed on a
// page with no top-level heading until data arrived — and never got one on
// error. Each transient phase now carries its own <h1>, keeping the live
// role so the state is still announced.
test("community detail loading and error phases carry an h1", () => {
  assert.match(community, /phase === "loading" && <h1 role="status"[^>]*>Loading community…<\/h1>/);
  assert.match(community, /phase === "error" && <section[^>]*>\s*<h1[^>]*>Community unavailable<\/h1>\s*<p role="alert"[^>]*>\{error\}<\/p>/);
  assert.doesNotMatch(community, /<p role="status">Loading community/);
});

test("dashboard loading and error phases carry an h1", () => {
  assert.match(dashboard, /state === "loading"\) return <main[^>]*><h1 role="status"[^>]*>Verifying your session…<\/h1><\/main>/);
  assert.match(dashboard, /state === "error"\) return <main role="alert"[^>]*><h1[^>]*>Account services are unavailable\.<\/h1>/);
});

test("event detail loading and error phases carry an h1", () => {
  assert.match(events, /loading\?<h1 role="status"[^>]*>Loading event…<\/h1>/);
  assert.match(events, /error&&!event\?<section[^>]*><h1[^>]*>Event unavailable<\/h1><p role="alert"[^>]*>\{error\}<\/p><\/section>/);
  assert.doesNotMatch(events, /<p role="status">Loading event/);
});
