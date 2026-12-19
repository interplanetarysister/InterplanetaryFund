import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../src/pages/CampaignWorkspace.jsx");

// Switching tabs must save an edited draft before leaving it — the same
// guarantee as the creation wizard's Continue — without ever publishing.
test("workspace tab buttons switch through the saving tab handler", () => {
  const tablist = page.slice(page.indexOf('role="tablist"'), page.indexOf("</form>"));
  assert.match(tablist, /onClick=\{\(\) => void switchTab\(item\.id\)\}/);
  assert.doesNotMatch(tablist, /onClick=\{\(\) => setTab\(item\.id\)\}/);
});

test("tab switch saves only unpublished campaigns with unsaved changes", () => {
  const start = page.indexOf("  async function switchTab(target)");
  assert.notEqual(start, -1, "switchTab is missing");
  const body = page.slice(start, page.indexOf("  async function toggleStatus()", start));
  assert.match(body, /if \(target === tab\) return;/);
  assert.match(body, /status !== "active"/);
  assert.match(body, /JSON\.stringify\(form\) !== JSON\.stringify\(savedFormRef\.current\)/);
  assert.match(body, /const ok = await save\(status\);/);
  assert.match(body, /if \(!ok\) return;/);
  assert.match(body, /setTab\(target\);/);
});

test("workspace save reports success so a failed tab switch stays put", () => {
  const start = page.indexOf("  async function save(nextStatus,");
  const body = page.slice(start, page.indexOf("  async function toggleStatus()", start));
  assert.match(body, /if \(lock\.current \|\| handoffBusy \|\| phase !== "ready"\) return false;/);
  assert.match(body, /return false;/);
  assert.match(body, /savedFormRef\.current = form;/);
  assert.match(body, /return true;/);
});

test("tab switch never publishes: only the Publish button requests active status", () => {
  assert.match(page, /onClick=\{\(\) => save\("active"\)\}/);
  const switchBody = page.slice(page.indexOf("  async function switchTab(target)"), page.indexOf("  async function toggleStatus()", page.indexOf("  async function switchTab(target)")));
  assert.doesNotMatch(switchBody, /save\("active"\)/);
  // The footer Save changes submits the form with the campaign's current
  // status, so a draft stays a draft.
  assert.match(page, /onSubmit=\{\(event\) => \{ event\.preventDefault\(\); save\(status\); \}\}/);
});

test("a completed save cannot navigate back to a workspace that was left during the request", () => {
  const body = page.slice(page.indexOf("  async function switchTab(target)"), page.indexOf("  async function toggleStatus()"));
  assert.match(body, /if \(!ok\) return;[\s\S]*if \(!alive\.current\) return;\s*setTab\(target\);/);
});
