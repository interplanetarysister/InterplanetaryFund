import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const worker = readFileSync(new URL("../../../workers/ifund-payments/worker.js", import.meta.url), "utf8");
const plans = worker.slice(worker.indexOf("async function subscriptionPlans("),worker.indexOf("async function startSubscription("));
test("public subscription catalog fails closed unless the exact provider plan and webhook are currently verified", () => {
  assert.match(plans, /available:Boolean\(row\.active&&row\.verified_at&&row\.webhook_verified_at/);
  assert.match(plans, /registry\.some\(known=>row\.tier===known\.tier&&row\.interval===known\.interval/);
  assert.match(plans, /row\.paypal_plan_id===known\.plan_id/);
  assert.match(plans, /Number\(row\.amount_cents\)===known\.amount_cents/);
  assert.match(plans, /row\.currency==="USD"/);
  assert.doesNotMatch(plans, /available:Boolean\(row\.active&&row\.paypal_plan_id&&readiness\.webhook_ready\)/);
  // GET plans is read-only: cached catalog readiness, no writes, no PayPal.
  assert.doesNotMatch(plans, /subscription_plan_readiness|paypal\(env/);
  assert.match(plans, /cached:true/);
});
test("subscription creation independently checks provider readiness and rejects unsupported tiers", () => {
  const start = worker.slice(worker.indexOf("async function startSubscription("),worker.indexOf("async function confirmSubscription("));
  assert.match(start, /subscriptionPlanRegistry\(env\)/);
  assert.match(start, /known=>body\.tier===known\.tier&&body\.interval===known\.interval/);
  assert.match(start, /if\(!planAvailable\)return asError\("subscription_billing_not_ready",503\)/);
});
