import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

// Devices, MarketingPreferences, and Connections have no standalone
// route: /devices and /preferences redirect into the
// Help tickets tab / ManagePermissions sections, and /connections renders
// ManagePermissions. Each panel therefore always renders under its host
// page's <main> and <h1>, so the panel itself must be a <section> with an
// <h2> title (subsections one level deeper) — never a nested main or a
// second h1.
for (const [name, title] of [
  ["Devices", "Connected devices and sessions"],
  ["MarketingPreferences", "Communication preferences"],
  ["Connections", "Connections"],
]) {
  const source = read(`../src/pages/${name}.jsx`);
  test(`${name} is an embedded section with h2 title, no main/h1`, () => {
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.doesNotMatch(source, /<h1[\s>]/);
    assert.match(source, /return \(?\s*<section className=/);
    assert.match(source, new RegExp(`<h2 className="[^"]*">${title}</h2>`));
  });
}

test("panel routes stay redirects into their host pages", () => {
  assert.match(app, /path="\/support" element=\{<MemberAccess><Navigate to="\/help\?tab=tickets" replace \/><\/MemberAccess>\}/);
  assert.match(app, /path="\/devices" element=\{<MemberAccess><Navigate to="\/permissions\?section=devices" replace \/><\/MemberAccess>\}/);
  assert.match(app, /path="\/preferences" element=\{<Navigate to="\/permissions\?section=marketing" replace \/>\}/);
  assert.match(app, /path="\/connections" element=\{<MemberAccess><ManagePermissions \/><\/MemberAccess>\}/);
});

// SupportTickets is the exception: /support redirects into the Help
// tickets tab (embedded, section + h2 under the Help h1), but
// /support/new renders it standalone with no shell h1 (main + h1).
test("SupportTickets switches landmark/heading by embedded prop", () => {
  const source = read("../src/pages/SupportTickets.jsx");
  assert.match(source, /const Wrapper = embedded \? "section" : "main";/);
  assert.match(source, /const Heading = embedded \? "h2" : "h1";/);
  assert.match(app, /path="\/support\/new" element=\{<MemberAccess><SupportTickets \/><\/MemberAccess>\}/);
  assert.match(read("../src/pages/Help.jsx"), /<SupportTickets embedded \/>/);
});
