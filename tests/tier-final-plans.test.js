import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildTierPlanPayloads } from "../scripts/create-paypal-tier-plans.mjs";
import {
  planTrialDays, premiumTrialCopy, PLAN_NAMES,
} from "../apps/web/src/lib/subscriptionEnrollment.mjs";
import { TERMS_VERSION, TERMS_SECTIONS } from "../apps/web/src/lib/legalPolicy.js";
import { composeMemberMail } from "../apps/web/src/lib/memberMail.mjs";

test("PayPal tier plan specs are exact and charge nobody", () => {
  const plans = buildTierPlanPayloads("subscription-002");
  assert.deepEqual(plans.map((p) => p.key),
    ["premium_monthly_14day", "unlimited_monthly", "unlimited_annual"]);
  const [premium, unlimitedMonthly, unlimitedAnnual] = plans.map((p) => p.payload);
  assert.equal(premium.billing_cycles[0].tenure_type, "TRIAL");
  assert.deepEqual(premium.billing_cycles[0].frequency,
    { interval_unit: "DAY", interval_count: 14 });
  assert.equal(premium.billing_cycles[0].pricing_scheme.fixed_price.value, "0");
  assert.equal(premium.billing_cycles[1].pricing_scheme.fixed_price.value, "4.99");
  assert.equal(unlimitedMonthly.billing_cycles.length, 1);
  assert.equal(unlimitedMonthly.billing_cycles[0].pricing_scheme.fixed_price.value, "9.99");
  assert.equal(unlimitedAnnual.billing_cycles[0].frequency.interval_unit, "YEAR");
  assert.equal(unlimitedAnnual.billing_cycles[0].pricing_scheme.fixed_price.value, "99.99");
  for (const payload of [premium, unlimitedMonthly, unlimitedAnnual]) {
    assert.equal(payload.status, "ACTIVE");
    assert.equal(payload.payment_preferences.setup_fee.value, "0");
    assert.equal(payload.billing_cycles.at(-1).total_cycles, 0);
  }
  assert.deepEqual(plans.map((p) => p.env_var), [
    "IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID",
    "IFUND_UNLIMITED_MONTHLY_PLAN_ID",
    "IFUND_UNLIMITED_ANNUAL_PLAN_ID",
  ]);
});

test("trial copy follows the catalog stamp, never promises 14 early", () => {
  assert.equal(planTrialDays({ trial: { interval_unit: "DAY", interval_count: 1, total_cycles: 1 } }), 1);
  assert.equal(planTrialDays({ trial: { interval_unit: "DAY", interval_count: 14, total_cycles: 1 } }), 14);
  assert.equal(planTrialDays({ trial: null }), null);
  assert.match(premiumTrialCopy(1), /free for 1 day/);
  assert.doesNotMatch(premiumTrialCopy(1), /14 days/);
  assert.match(premiumTrialCopy(14), /free for 14 days/);
  assert.match(premiumTrialCopy(null), /billing starts when PayPal confirms/);
  assert.equal(PLAN_NAMES.unlimited, "Interplanetary Fund Unlimited");
});

test("Terms v6 states fees, trial, referrals, planets, sole proprietorship", () => {
  assert.equal(TERMS_VERSION, "2026-12-17-v6");
  const text = TERMS_SECTIONS.flatMap((s) => s.paragraphs).join("\n");
  assert.match(text, /7% on Free, 3% on Premium \(including during a Premium trial\), and 1% on Unlimited/);
  assert.match(text, /no grace period/);
  assert.match(text, /stack with no cap/);
  assert.match(text, /Planets are never cash/);
  assert.match(text, /Washington sole proprietorship/);
  assert.match(text, /not tax-deductible/);
  assert.match(text, /200 creations per day/);
  assert.match(text, /queued has not been sent/);
  assert.match(text, /legal fundraiser responsible for delivering funds/);
  assert.match(text, /never holds private keys/);
  assert.match(text, /licensed processor that converts to USD/);
  assert.match(text, /Money movement and external publishing always require your separate approval/);
  assert.match(text, /PayPal fees & handling' at 2\.89% \+ \$0\.29/);
  assert.match(text, /optional 10% platform-support contribution is shown unchecked/);
  assert.match(text, /minimum withdrawal is \$10/);
});

test("member mail compose validates before any RPC and reports queued", async () => {
  let calls = 0;
  const client = { rpc: async () => { calls++; return { data: { ok: true, id: "11111111-1111-4111-8111-111111111111", status: "queued" }, error: null }; } };
  await assert.rejects(composeMemberMail(client,
    { to: "a@example.invalid", subject: "", body: "hi", idempotencyKey: "short" }));
  assert.equal(calls, 0);
  const queued = await composeMemberMail(client,
    { to: "a@example.invalid", subject: "Hi", body: "hello", idempotencyKey: "compose-key-12345678" });
  assert.equal(queued.status, "queued");
});

test("migration never deactivates purchasable enrollment", () => {
  const tier = readFileSync(new URL(
    "../supabase/migrations/20261214230000_ifund_tier_access_14day_trial.sql",
    import.meta.url), "utf8");
  assert.doesNotMatch(tier, /update public\.ifund_subscription_plans\s+set active=false/);
  const final = readFileSync(new URL(
    "../supabase/migrations/20261215020000_ifund_tier_final_unlimited_terms_inbox.sql",
    import.meta.url), "utf8");
  assert.match(final, /'unlimited','monthly',999/);
  assert.match(final, /'unlimited','annual',9999/);
  assert.match(final, /awaiting-provider-plan',null,false/);
  assert.doesNotMatch(final, /IFUND_PAYOUT_EXECUTION_ENABLED\s*=/);
});
