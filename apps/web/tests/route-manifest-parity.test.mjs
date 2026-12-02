import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const app = readFileSync(resolve(root, "src/App.jsx"), "utf8");
const manifest = JSON.parse(readFileSync(resolve(root, "ci/route-acceptance.json"), "utf8"));

test("every application route is present exactly once in the fail-closed acceptance ledger", () => {
  const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1]);
  const tracked = manifest.routes.map(entry => entry.route);
  assert.equal(new Set(routes).size, routes.length, "duplicate application route");
  assert.equal(new Set(tracked).size, tracked.length, "duplicate tracked route");
  assert.deepEqual([...routes].sort(), [...tracked].sort(), "application routes and acceptance ledger drifted");
  for (const entry of manifest.routes) {
    assert.ok(["not_verified", "source_ready", "accepted"].includes(entry.source_status),
      "invalid status for " + entry.route);
    assert.ok(entry.owner && entry.component && entry.role, "incomplete ownership for " + entry.route);
    if (entry.source_status === "accepted")
      assert.ok(entry.source_evidence && entry.behavior_evidence && entry.backend_evidence,
        "accepted route lacks independent evidence: " + entry.route);
  }
});

test("all lazily loaded application pages resolve to repository source files", () => {
  const paths = [...app.matchAll(/import\("\.\/pages\/([^"]+)"\)/g)].map(match => match[1]);
  assert.ok(paths.length > 0, "missing page imports");
  for (const page of paths) assert.ok(existsSync(resolve(root, "src/pages", page + ".jsx")),
    "missing dynamically imported page " + page);
});

// R-04 (repo audit, 2026-11-25): folded rows used to name the pre-fold page
// component (OrbitShorts, AgentsTeam, MediaStudio, …) while the route element
// is a redirect. The component field must name the element the route actually
// renders — Navigate for a plain redirect, LegacyAgentsRedirect for the Agents
// legacy routes — with the MemberAccess/AdminAccess/SuperAdminAccess gate
// wrappers stripped. Utility rows (e.g. /admin/*, whose AdminLegacyRedirect
// renders PageNotFound for unknown tabs) are out of scope: they name the
// fallback content, not a redirect target.
test("folded routes name the redirect element they render, not the pre-fold page", () => {
  const routeElements = new Map(
    [...app.matchAll(/<Route\s+path="([^"]+)"\s+element=\{(.+?)\}\s*\/>/gs)]
      .map(match => [match[1], match[2].replace(/\s+/g, " ").trim()]),
  );
  const unwrap = (element) => {
    let current = element;
    for (;;) {
      const wrapped = current.match(/^<(?:MemberAccess|AdminAccess|SuperAdminAccess)>(.*)<\/(?:MemberAccess|AdminAccess|SuperAdminAccess)>$/);
      if (!wrapped) return current;
      current = wrapped[1].trim();
    }
  };
  const renderedNames = (element) => {
    const inner = unwrap(element);
    if (inner.includes("?") && inner.includes(":")) {
      // Conditional element (WHAT_IF_ENABLED ternary): either branch is a
      // legitimate render, so the ledger may name either one.
      return [...inner.matchAll(/<([A-Z][A-Za-z0-9]*)/g)].map(match => match[1]);
    }
    const match = inner.match(/^<([A-Z][A-Za-z0-9]*)/);
    assert.ok(match, "unparseable route element for " + element);
    return [match[1]];
  };
  const folded = manifest.routes.filter(entry => entry.disposition === "folded");
  assert.ok(folded.length > 0, "no folded routes in the acceptance ledger");
  for (const entry of folded) {
    const element = routeElements.get(entry.route);
    assert.ok(element, "folded route missing from App.jsx: " + entry.route);
    const names = renderedNames(element);
    assert.ok(names.includes(entry.component),
      `${entry.route} claims component ${entry.component} but renders ${names.join(" or ")}`);
  }
});
