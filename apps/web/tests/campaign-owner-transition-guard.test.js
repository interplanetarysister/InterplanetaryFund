import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../src/pages/CreateCampaign.jsx", import.meta.url), "utf8");

test("verified owner changes fail closed without relying on parent remount", () => {
  assert.match(source, /initialOwnerId\.current !== ownerId/);
  assert.match(source, /privacyDecisionPending = guestDecisionPending \|\| ownerTransitionPending/);
  assert.match(source, /if \(!storageReadable \|\| privacyDecisionPending \|\| draftId/);
  assert.match(source, /Boolean\(\(!storageReadable&&!draftId\) \|\| privacyDecisionPending \|\| busy/);
  assert.match(source, /if \(ownerTransitionPending\) return; \/\/ No consent/);
});

// Three writing entry points, all guarded the same way: the whole-draft
// suggestion, the section rewrite, and the per-field generate/adjust
// (2026-11-28). A new entry point must add the same guard — and this
// count — or a guest decision during identity transition leaves an
// AI writing path unblocked.
test("guest decision blocks all writing entry points during identity transition", () => {
  assert.equal((source.match(/if \(privacyDecisionPending \|\| writingLock\.current/g) || []).length, 3);
  assert.match(source, /async function adjustField\(field, action, currentText\)/);
});
