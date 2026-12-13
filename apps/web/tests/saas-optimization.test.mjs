import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SAAS_FUNNEL_EVENTS, trackSaasFunnel } from "../src/lib/saasFunnel.mjs";
const plans = readFileSync(new URL("../src/pages/PublicSubscriptionPlans.jsx", import.meta.url), "utf8");
const subs = readFileSync(new URL("../src/pages/Subscriptions.jsx", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
test("plans lead with trial, free vs premium, annual savings, fees", () => {
  assert.match(plans, /Start 24-hour free trial/);
  assert.match(plans, /It never charges you/);
  assert.match(plans, /Free compared with Premium/);
  assert.match(plans, /15 AI creations every 7 days/);
  assert.match(plans, /Save \$9\.89 a year/);
  assert.match(plans, /7% platform fee/);
  assert.match(plans, /\$4\.99 once gives one month/);
  assert.doesNotMatch(plans, /\bBasic\b/);
});
test("noscript pricing is crawlable at set rates", () => {
  assert.match(index, /<noscript>/);
  assert.match(index, /\$4\.99\/month, \$49\.99\/year/);
  assert.match(index, /no setup fee, cancel anytime/);
});
test("cancel-save keeps cancel obvious and campaigns on Free", () => {
  assert.match(subs, /Before you cancel/);
  assert.match(subs, /campaigns and data stay on Free/);
  assert.match(subs, /Continue cancelling/);
  assert.doesNotMatch(subs, /window\.confirm\("Cancel/);
});
test("past-due dunning banner keeps campaigns live", () => {
  assert.match(subs, /Payment needs attention/);
  assert.match(subs, /Your campaigns stay live/);
});
test("funnel events are allowlisted and PII-free", () => {
  assert.ok(SAAS_FUNNEL_EVENTS.includes("plans_view"));
  assert.equal(trackSaasFunnel("not_real"), false);
});
