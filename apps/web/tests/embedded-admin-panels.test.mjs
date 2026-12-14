import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

// Every Admin Console tab panel renders only inside AdminHub (their old
// routes redirect to /admin?tab=…), under AdminHub's <main> and <h1>.
// Each panel must therefore be a <section> with an <h2> title and
// subsections one level deeper — never a nested main or a second h1.
for (const name of [
  "AdminAudit",
  "AdminConnections",
  "AdminDeletionQueue",
  "AdminHelpEditor",
  "AdminSponsorInquiries",
  "AdminStudio",
  "OperationsHub",
  "SocialModeration",
]) {
  const source = read(`../src/pages/${name}.jsx`);
  test(`${name} is an embedded section with h2 title, no main/h1`, () => {
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.doesNotMatch(source, /<h1[\s>]/);
    assert.match(source, /<section className=/);
    assert.match(source, /<h2[\s>]/);
  });
}

test("PlanetaryImpact demotes only when embedded in the Admin Console", () => {
  const source = read("../src/pages/PlanetaryImpact.jsx");
  assert.match(source, /embedded \? "section" : "main"/);
  assert.match(source, /embedded \? "h2" : "h1"/);
  assert.match(source, /embedded \? "h3" : "h2"/);
  assert.match(read("../src/pages/AdminSustainability.jsx"), /<PlanetaryImpact embedded \/>/);
  // The public route stays standalone (no embedded prop).
  assert.match(app, /path="\/planetary-impact" element=\{<PlanetaryImpact \/>\}/);
});

test("admin panel routes stay redirects into the Admin Console tabs", () => {
  for (const [path, tab] of [
    ["/admin/audit", "audit"],
    ["/admin/deletions", "deletions"],
    ["/admin/studio", "studio"],
    ["/admin/help", "help"],
    ["/admin/integrations", "integrations"],
    ["/admin/sponsor-inquiries", "sponsor-inquiries"],
    ["/admin/social-moderation", "social-moderation"],
    ["/admin/sustainability", "sustainability"],
    ["/ops", "ops"],
    ["/platform", "platform"],
  ]) {
    assert.match(
      app,
      new RegExp(`path="${path}" element=\\{<MemberAccess><(?:Super)?AdminAccess><Navigate to="/admin\\?tab=${tab}" replace />`),
      path,
    );
  }
});

test("studio heading styles follow the demoted headings", () => {
  const css = read("../src/styles-studio.css");
  assert.match(css, /\.studio-heading h2 \{/);
  assert.match(css, /\.studio-empty h3 \{/);
  assert.match(css, /\.studio-history-panel h4 \{/);
  assert.match(css, /\.studio-section-title h3 \{/);
  assert.match(css, /\.studio-render h3 \{/);
  assert.doesNotMatch(css, /\.studio-heading h1/);
});
