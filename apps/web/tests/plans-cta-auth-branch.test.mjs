import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const publicPlans = read("../src/pages/PublicSubscriptionPlans.jsx");

// D9 regression: the public /plans catalog rendered "Sign in to subscribe"
// for every visitor because it never read auth state. Signed-in members were
// routed to /login (which does not bounce an existing session onward).
test("plans page resolves the visitor session through the shared auth client", () => {
  assert.match(publicPlans, /import \{ authClient \} from "@\/api\/auth";/);
  assert.match(publicPlans, /authClient\(\)\.auth\.getSession\(\)/);
  // Anonymous guest sessions cannot enroll, so they are not "signed in".
  assert.match(publicPlans, /setSignedIn\(!error && Boolean\(data\?\.session\?\.user\?\.id\) && data\.session\.user\.is_anonymous !== true\)/);
});

test("signed-in members get a Subscribe link straight to /subscriptions", () => {
  // Monthly Subscribe carries the recurring intent; annual stays generic.
  assert.match(publicPlans, /plan\.interval==="monthly"\?"\/subscriptions\?billing=recurring":"\/subscriptions"\}>Subscribe<\/Link>/);
});

test("monthly Subscribe and trial intent survive the signed-out return path", () => {
  assert.match(publicPlans, /encodeURIComponent\("\/subscriptions\?billing=recurring"\)/);
  assert.match(publicPlans, /signedIn\?"\/subscriptions\?billing=recurring":"\/register\?returnTo="\+recurringReturnTo/);
  assert.match(publicPlans, /plan\.interval==="monthly"\?recurringReturnTo:returnTo/);
});

test("signed-out visitors keep the sign-in CTA with the subscriptions return path", () => {
  assert.match(publicPlans, /to=\{"\/login\?returnTo=" \+ \(plan\.interval==="monthly"\?recurringReturnTo:returnTo\)\}>Sign in to subscribe<\/Link>/);
  assert.match(publicPlans, /encodeURIComponent\("\/subscriptions"\)/);
});
