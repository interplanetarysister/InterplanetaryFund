import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workspaceSection } from "../src/lib/navModel.mjs";

// Signed-out workspace-copy family: the desktop workspace-bar kicker in
// Layout was computed from pathname only, so signed-out visitors on public
// routes (/social, /events, /fund-your-mission, ...) saw "YOUR WORKSPACE".
// The kicker must be auth-aware: only a resolved member gets
// "Your workspace"; guests (and unresolved sessions, which render the
// public nav) get "Explore". Admin routes keep "Administration".
test("signed-out visitors never see Mission Control kicker", () => {
  for (const path of ["/social", "/events", "/fund-your-mission", "/planetary-impact", "/fundraising-tips", "/donate", "/dashboard", "/"]) {
    assert.ok(["Eclipse Deck","Star Map"].includes(workspaceSection(path, false)), path);
  }
});

test("members keep Mission Control outside explore/admin areas", () => {
  assert.equal(workspaceSection("/dashboard", true), "Mission Control");
  assert.equal(workspaceSection("/social", true), "Mission Control");
  assert.equal(workspaceSection("/profile", true), "Mission Control");
});

test("explore prefixes and admin keep their labels for everyone", () => {
  for (const member of [true, false]) {
    assert.equal(workspaceSection("/discover", member), "Star Map");
    assert.equal(workspaceSection("/campaign/abc", member), "Star Map");
    assert.equal(workspaceSection("/community", member), "Star Map");
    assert.equal(workspaceSection("/help", member), "Star Map");
    assert.equal(workspaceSection("/admin/ops", member), "Administration");
  }
});

test("Layout passes its member-nav state into the kicker", () => {
  const source = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
  assert.match(source, /workspaceSection\(pathname, showMemberNav\)/);
});
