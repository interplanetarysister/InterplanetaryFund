import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const plans = readFileSync(new URL("../src/pages/PublicSubscriptionPlans.jsx", import.meta.url), "utf8");
const layout = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
const enrollment = readFileSync(new URL("../src/lib/subscriptionEnrollment.mjs", import.meta.url), "utf8");
import { helpArticles } from "../src/lib/helpArticles.js";
test("public plans route does not require account access", () => {
  assert.match(app, /path="\/plans" element=\{<PublicSubscriptionPlans \/>\}/);
  assert.match(app, /path="\/subscriptions" element=\{<MemberAccess><Subscriptions \/><\/MemberAccess>\}/);
  assert.match(readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8"), /to: "\/plans", label: "Warp Plans", sub: "Plans & pricing"/); // Slice 3 nav model
  assert.match(app, /lazy\(\(\) => import\("\.\/pages\/PublicSubscriptionPlans"\)\)/);
});
test("read-only public catalog never grants billing access", () => {
  assert.match(plans, /GET|fetch\("\/api\/payments\/subscriptions\/plans"/);
  assert.doesNotMatch(plans, /\/subscriptions\/start|subscriptions\/confirm|\/subscriptions\/cancel/);
  assert.match(plans, /plan\.available === true && plan\.verified === true/);
  assert.match(plans, /Enrollment unavailable — provider verification pending/);
  assert.match(plans, /\.verified === true/);
});
test("public plans support retry and route members through sign-in", () => {
  assert.match(plans, /signal: controller\.signal/);
  assert.match(plans, /controller\.abort\(\)/);
  assert.match(plans, /setRetry\(n => n \+ 1\)/);
  assert.match(plans, /\/login\?returnTo=/);
  assert.match(plans, /\/register\?returnTo=/);
});

test("annual Premium shows /year, explicit $49.99/year and monthly-renewing allowance", () => {
  assert.match(plans, /plan\.interval === "annual" \? "\/year"/);
  assert.match(plans, /\$49\.99\/year/);
  assert.match(plans, /renewed monthly through your paid year/);
  assert.match(plans, /Unused credits do not roll over/);
  // Display name is Premium; internal tier id stays basic; no "Basic" user copy.
  assert.doesNotMatch(plans, /\bBasic\b/);
  assert.match(plans, /plan\.tier==="basic"/);
  // PLAN_NAMES is deduped into subscriptionEnrollment.mjs.
  assert.doesNotMatch(plans, /const PLAN_NAMES/);
  assert.match(enrollment, /export const PLAN_NAMES/);
  assert.match(enrollment, /basic: "Interplanetary Fund Premium"/);
});

test("trial disclosure follows the verified catalog stamp, card saved, no setup fee", () => {
  assert.match(plans, /planTrialDays\(monthlyPlan\)/);
  assert.match(plans, /free Premium trial — card saved, no setup fee/);
  assert.match(plans, /<details/);
  assert.match(enrollment, /premiumTrialCopy\(14\)/);
  assert.match(enrollment, /never promise 14 days before that plan is actually purchasable/);
  assert.match(enrollment, /payment method/);
  assert.match(enrollment, /charged/);
  assert.match(plans, /\$4\.99\/month, \$49\.99\/year/);
  assert.match(plans, /cancel anytime/);
});

test("help articles state 7%/3%/1% fee, held withdrawals, annual and trial", () => {
  const withdrawals = helpArticles.find(a => a.slug === "payment-holding-and-withdrawals");
  assert.match(withdrawals.answer, /Payout execution is not yet enabled/);
  assert.match(withdrawals.answer, /held for their designated campaigns/);
  assert.match(withdrawals.answer, /platform fee is 7% of the amount withdrawn on Free, 3% on Premium \(trial included\), and 1% on Unlimited/);
  assert.doesNotMatch(withdrawals.answer, /planned 7%/);
  const subs = helpArticles.find(a => a.slug === "subscriptions");
  assert.match(subs.answer, /length shown at checkout is the length you get/);
  assert.match(subs.answer, /payment method is saved/);
  assert.match(subs.answer, /no grace period/);
  assert.match(subs.answer, /\$4\.99\/month/);
  assert.match(subs.answer, /\$49\.99\/year/);
  assert.match(subs.answer, /cancel anytime/i);
  assert.doesNotMatch(subs.answer, /\bBasic\b/);
});

test("native flag is declared before trialCtaReady reads it (TDZ crash regression)", () => {
  // 2026-12-16: const native sat below trialCtaReady, so every /plans
  // render threw a temporal-dead-zone ReferenceError into the error boundary.
  const declared = plans.indexOf("const native = isNativeBundle();");
  const firstUse = plans.indexOf("!native");
  assert.ok(declared !== -1 && firstUse !== -1 && declared < firstUse,
    "native must be declared before its first use");
});

test("Unlimited FAQ is dynamic on verified availability, never stale", () => {
  assert.match(plans, /const unlimitedAvailable = state\.plans\.some\(plan=>plan\.tier==="unlimited"&&plan\.available===true&&plan\.verified===true\)/);
  assert.match(plans, /unlimitedAvailable\?"Can I buy Unlimited now\?":"When can I buy Unlimited\?"/);
  assert.match(plans, /Unlimited is open for enrollment and can be purchased now through PayPal/);
  const subs = helpArticles.find(a => a.slug === "subscriptions");
  assert.doesNotMatch(subs.answer, /enrollment opens only once|14 days once/);
  assert.match(subs.answer, /Unlimited can be purchased through PayPal/);
});
