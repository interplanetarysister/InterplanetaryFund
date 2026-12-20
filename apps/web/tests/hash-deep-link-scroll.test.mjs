import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const scrollToTop = readFileSync(new URL("../src/components/ScrollToTop.jsx", import.meta.url), "utf8");
const inbox = readFileSync(new URL("../src/pages/Inbox.jsx", import.meta.url), "utf8");
const urlState = readFileSync(new URL("../src/hooks/useUrlState.js", import.meta.url), "utf8");

// Regression (2026-12-19 verified defect): cold load /mail#outbox stayed
// at the top. ScrollToTop attempted the hash once after 50ms, before the
// async mail section rendered, then scrolled to start and never retried.
test("hash landing waits for async-rendered targets instead of one 50ms attempt", () => {
  assert.match(scrollToTop, /MutationObserver/);
  assert.match(scrollToTop, /HASH_LANDING_WINDOW_MS = 6000/);
  assert.match(scrollToTop, /\[150, 400, 900, 1800, 3200\]/);
  assert.doesNotMatch(scrollToTop, /setTimeout\(\(\) => \{\s*const target = document\.getElementById\(id\);/);
});

test("hash landing does not scroll to top while the target is still rendering", () => {
  // Top fallback only after the full landing window with no target.
  assert.match(scrollToTop, /if \(!landed && !cancelled\) scrollToStart\(\)/);
  assert.match(scrollToTop, /if \(!hash\) scrollToStart\(\)/);
});

test("user scroll cancels a pending hash landing", () => {
  assert.match(scrollToTop, /addEventListener\("wheel", cleanup/);
  assert.match(scrollToTop, /addEventListener\("touchmove", cleanup/);
  assert.match(scrollToTop, /addEventListener\("keydown", onKeydown/);
});

test("native hashchange lands the same way as router hash arrival", () => {
  assert.match(scrollToTop, /addEventListener\("hashchange", onHashChange/);
  assert.match(scrollToTop, /landOnHash\(window\.location\.hash\)/);
});

test("hash landing respects reduced motion and corrects layout shift once", () => {
  assert.match(scrollToTop, /prefers-reduced-motion: reduce/);
  assert.match(scrollToTop, /getBoundingClientRect/);
  assert.match(urlState, /prefers-reduced-motion: reduce/);
});

test("mail proof/repair sections clear the sticky header when landed on", () => {
  assert.match(inbox, /id="outbox"[^>]*scroll-mt-24/);
  assert.match(inbox, /id="business-mail"[^>]*scroll-mt-24/);
});
