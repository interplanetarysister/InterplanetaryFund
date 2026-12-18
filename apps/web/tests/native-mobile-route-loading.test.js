import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/MobileStoreApp.jsx", import.meta.url), "utf8");

test("native home starts immediately and non-home route modules load on demand", () => {
  assert.match(app, /^import MobileStoreHome from "@\/mobile\/MobileStoreHome";$/m);
  assert.match(app, /<Route path="\/" element=\{<MobileStoreHome\/>\}/);
  for (const name of ["AuthPage", "ResetPassword", "MemberOnboarding", "MobileStoreAtlas", "MobileStoreDiscover", "MobileStoreEvents", "MobileStoreHelp", "MobileStoreAccount", "MobileStoreDeleteAccount", "Privacy", "Terms"]) {
    assert.doesNotMatch(app, new RegExp("^import " + name + " from", "m"));
    assert.match(app, new RegExp("const " + name + " = lazy\\(\\(\\) => import\\("));
  }
});

test("route loading has a status while navigation stays outside the boundary", () => {
  const open = app.indexOf("<Suspense");
  const close = app.indexOf("</Suspense>");
  assert.ok(open >= 0 && close > open);
  const section = app.slice(open, close);
  assert.match(section, /role="status">Loading page/);
  assert.match(section, /<Routes>[\s\S]*<\/Routes>/);
  assert.doesNotMatch(section, /<nav\b/);
  assert.ok(app.indexOf('aria-label="Mobile app navigation"') > close);
});
