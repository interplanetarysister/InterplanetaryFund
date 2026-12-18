import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 4 (950th modal/dialog scan): PremiumPaymentDialog is
// aria-modal="true" and took initial focus + Escape, but had no Tab trap
// and no focus return — keyboard users could tab into the page behind
// the payment dialog and focus was lost to <body> on close. The fix
// mirrors AgentSidePanel's trap + previousFocus restore. No payment
// logic, copy, or checkout behaviour changes.

test("PremiumPaymentDialog traps Tab and returns focus to the trigger", () => {
  const code = src("components/subscriptions/PremiumOpportunity.jsx");
  // Dialog node is ref'd so the trap can scope to it.
  assert.match(code, /const dialogRef = useRef\(null\);/);
  assert.match(code, /<div ref=\{dialogRef\} role="dialog" aria-modal="true"/);
  // Previous focus (the trigger button) is captured before initial focus
  // moves into the dialog, and restored on unmount.
  assert.match(code, /const previousFocus = document\.activeElement;/);
  assert.match(code, /previousFocus instanceof HTMLElement && document\.contains\(previousFocus\)/);
  assert.match(code, /previousFocus\.focus\(\{ preventScroll: true \}\);/);
  // Tab wraps at both ends and pulls stray focus back inside.
  assert.match(code, /if \(event\.key !== "Tab" \|\| !node\) return;/);
  assert.match(code, /event\.shiftKey && \(document\.activeElement === first \|\| !node\.contains\(document\.activeElement\)\)/);
  assert.match(code, /!event\.shiftKey && \(document\.activeElement === last \|\| !node\.contains\(document\.activeElement\)\)/);
  // Focusable scan excludes disabled controls and hidden elements.
  assert.match(code, /button:not\(\[disabled\]\)/);
  assert.match(code, /getClientRects\(\)\.length > 0/);
  // Background scroll is locked while the modal is open and restored after.
  assert.match(code, /document\.body\.style\.overflow = "hidden";/);
  assert.match(code, /document\.body\.style\.overflow = previousOverflow;/);
  // Escape-to-close and initial focus on the close button are preserved.
  assert.match(code, /if \(event\.key === "Escape"\) \{ event\.preventDefault\(\); onCloseRef\.current\(\); return; \}/);
  // Focus effect runs once; a fresh inline onClose from the parent must
  // not recapture previousFocus inside the dialog.
  assert.match(code, /const onCloseRef = useRef\(onClose\);/);
  assert.match(code, /closeRef\.current\?\.focus\(\);/);
});

test("PremiumPaymentDialog payment behaviour is unchanged", () => {
  const code = src("components/subscriptions/PremiumOpportunity.jsx");
  assert.match(code, /canStartVerifiedSubscription\(\{ plan, status, statusLoad, busy, native \}\)/);
  assert.match(code, /call\("\/api\/payments\/subscriptions\/start"/);
  assert.match(code, /\["paypal\.com", "www\.paypal\.com"\]\.includes\(u\.hostname\)/);
  assert.match(code, /aria-label="Close payment options"/);
});
