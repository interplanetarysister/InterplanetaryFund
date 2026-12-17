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
test("signed-out visitors never see Your workspace", () => {
  for (const path of ["/social", "/events", "/fund-your-mission", "/planetary-impact", "/fundraising-tips", "/donate", "/dashboard", "/"]) {
    assert.equal(workspaceSection(path, false), "Explore", path);
  }
});

test("members keep Your workspace outside explore/admin areas", () => {
  assert.equal(workspaceSection("/dashboard", true), "Your workspace");
  assert.equal(workspaceSection("/social", true), "Your workspace");
  assert.equal(workspaceSection("/profile", true), "Your workspace");
});

test("explore prefixes and admin keep their labels for everyone", () => {
  for (const member of [true, false]) {
    assert.equal(workspaceSection("/discover", member), "Explore");
    assert.equal(workspaceSection("/campaign/abc", member), "Explore");
    assert.equal(workspaceSection("/community", member), "Explore");
    assert.equal(workspaceSection("/help", member), "Explore");
    assert.equal(workspaceSection("/admin/ops", member), "Administration");
  }
});

test("Layout passes its member-nav state into the kicker", () => {
  const source = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
  assert.match(source, /workspaceSection\(pathname, showMemberNav\)/);
});
