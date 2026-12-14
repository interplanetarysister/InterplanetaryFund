import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const memberAccess = read("../src/components/auth/MemberAccess.jsx");
const adminAccess = read("../src/components/auth/AdminAccess.jsx");
const superAdminAccess = read("../src/components/auth/SuperAdminAccess.jsx");
const createCampaign = read("../src/pages/CreateCampaign.jsx");
const missionWorkspace = read("../src/pages/MissionWorkspace.jsx");

// The access gates and these two pages render an <h1> in their error and
// ready phases, but their full-page loading phases rendered bare text in a
// <main role="status">, so heading navigation found no top-level heading
// until the check resolved (same class as My Campaigns / Campaign
// Workspace). Each loading phase now carries its own <h1>, keeping the
// live role so the state is still announced.
test("member access loading phase carries an h1", () => {
  assert.match(memberAccess, /<h1 role="status"[^>]*>\s*Verifying account access…\s*<\/h1>/);
});

test("admin access loading phase carries an h1", () => {
  assert.match(adminAccess, /<h1 role="status"[^>]*>Checking administrator access…<\/h1>/);
});

test("super-admin access loading phase carries an h1", () => {
  assert.match(superAdminAccess, /<h1 role="status"[^>]*>Checking super-administrator access…<\/h1>/);
});

test("create campaign loading phase carries an h1", () => {
  assert.match(createCampaign, /<h1 role="status"[^>]*>Opening your campaign editor…<\/h1>/);
});

test("mission workspace loading phase carries an h1", () => {
  assert.match(missionWorkspace, /<h1 role="status"[^>]*>Opening your private Mission…<\/h1>/);
});
