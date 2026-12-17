import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const step = read("../src/components/onboarding/OnboardingConnections.jsx");
const onboarding = read("../src/pages/MemberOnboarding.jsx");
const callback = read("../src/pages/AuthCallback.jsx");
const authPage = read("../src/pages/AuthPage.jsx");
const app = read("../src/App.jsx");
const panel = read("../src/components/connections/ConnectionDetailPanel.jsx");

// Tile order is the town.ai parity design: Google first, then YouTube, then
// the social platforms fundraisers publish to, then work apps with real
// OAuth, then link-only fundraisers, then Google-app shortcuts.
const EXPECTED_ORDER = [
  "google", "youtube",
  "instagram", "facebook", "x", "tiktok", "linkedin",
  "slack", "discord", "github",
  "justgiving", "gofundme", "kickstarter", "indiegogo", "fundrazr", "fundly",
  "givesendgo", "kofi", "buymeacoffee", "spotfund", "gumroad", "givebutter", "donorbox",
  "gmail", "googledrive", "googlecalendar", "googledocs", "googlesheets",
  "googleforms", "google_contacts", "google_photos", "googletasks",
];

test("onboarding connections offers tiles in the designed order, Google first", () => {
  const groups = step.slice(step.indexOf("const GROUPS"), step.indexOf("];", step.indexOf("const GROUPS")) + 2);
  let previous = -1;
  for (const id of EXPECTED_ORDER) {
    const at = groups.indexOf(`"${id}"`, previous === -1 ? 0 : previous);
    assert.ok(at > previous, `tile ${id} is missing or out of order`);
    previous = at;
  }
  assert.match(step, /Start with Google/);
  assert.match(step, /Social — where fundraisers are shared/);
  assert.match(step, /Work apps/);
  assert.match(step, /Your existing fundraisers/);
  assert.match(step, /Google apps — shortcuts/);
  assert.match(step, /Open in Google — no account access shared/);
});

test("onboarding connections reuses the shared connect flow and never claims to pull saved logins", () => {
  assert.match(step, /useConnectionWorkspace/);
  assert.match(step, /ConnectionDetailPanel/);
  // No forked OAuth fetch: the hook owns the readiness and start calls.
  assert.doesNotMatch(step, /fetch\("\/api\/oauth/);
  // Honest copy: the member signs in on the provider's own page, where
  // their own device can fill in a saved login. IFund never retrieves
  // saved passwords from a Google account or a device store.
  assert.match(step, /Connecting an account does not give IFund permission to publish for you/);
  assert.match(step, /You&apos;ll sign in on each provider&apos;s own page/);
  assert.match(step, /If your device has your login saved for that provider, it can fill it in there/);
  assert.doesNotMatch(step, /pull in your saved logins/i);
  assert.doesNotMatch(step, /retrieve (your )?saved passwords/i);
  assert.doesNotMatch(step, /we('ll| will) import your (saved )?(logins|passwords)/i);
});

test("onboarding connections always offers Skip and never auto-starts a provider", () => {
  assert.match(step, /Skip for now/);
  assert.match(step, /I&apos;ll do this later/);
  assert.match(step, /onClick=\{onExit\}/);
  // Selection changes only on a tap; connecting one provider never
  // auto-starts the next.
  assert.doesNotMatch(step, /useEffect\(\(\) => \{\s*requestConnect/);
  assert.doesNotMatch(step, /manage\("start"\)/);
});

test("onboarding connections step renders after verification and the AI choice", () => {
  // The /onboarding route is member-guarded, and MemberAccess itself
  // requires a confirmed email: payoutIdentity is Boolean(user?.id &&
  // !guestIdentity(user) && user.email_confirmed_at). There is no
  // requireVerified prop anywhere in the codebase — the guard is the
  // MemberAccess wrapper. Unverified or anonymous accounts cannot reach
  // the step.
  assert.match(app, /path="\/onboarding" element={<MemberAccess><MemberOnboarding \/><\/MemberAccess>}/);
  assert.match(read("../src/lib/guestAccess.js"), /user\.email_confirmed_at/);
  assert.match(onboarding, /<StageHeader n=\{3\} name="Connect your accounts" \/>/); // Slice 3 stage kit: numbered + named
  assert.match(onboarding, /<OnboardingConnections onExit=\{finishOnboarding\} \/>/);
  // The step is a real onboarding section, not a redirect to /permissions.
  assert.doesNotMatch(onboarding, /Connect your accounts[\s\S]{0,400}Navigate to="\/permissions"/);
});

test("first-run routing sends verified new users to onboarding, not the dashboard default", () => {
  assert.match(callback, /isFirstRunOnboarding\(authClient\(\), user\.id\)/);
  assert.match(callback, /onboardingDestination\(\{ isFirstRun: firstRun, returnTo: result\.returnTo \}\)/);
  assert.equal((authPage.match(/onboardingDestination\(\{ isFirstRun: firstRun, returnTo: afterLogin \}\)/g) || []).length, 3);
  assert.match(authPage, /isFirstRunOnboarding\(authClient\(\), verified\.id\)/);
  // Recovery still goes to the reset-password page, never to onboarding.
  assert.match(callback, /result\.recovery \? "\/reset-password"/);
});

test("onboarding tiles carry the #459 brand color, glow, and container grid", () => {
  // Ported from main's Connections repair: brand-colored icons (muted only
  // dims), glowing connected tiles, honest per-tile state, and the
  // container-sized grid so labels never spill or break mid-word.
  assert.match(step, /ifund-card-grid grid grid-cols-3 gap-2 sm:grid-cols-\[repeat\(auto-fill,minmax\(112px,1fr\)\)\]/);
  assert.doesNotMatch(step, /sm:grid-cols-5/);
  assert.match(step, /connectionIconState\(platform, \{ connected: verified, providerReady \}\)/);
  assert.match(step, /data-connection-state=\{state\}/);
  assert.match(step, /connectedGlowStyle\(platform\)/);
  assert.match(step, /tone=\{state === "unavailable" \? "muted" : "color"\}/);
  assert.match(step, /<span title=\{platform\.name\} className="w-full min-w-0 break-normal">/);
  assert.match(panel, /brand-mark-disc/);
  assert.match(panel, /INSTAGRAM_GRADIENT_STOPS/);
});
