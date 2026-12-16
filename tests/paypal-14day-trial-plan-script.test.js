import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTrialPlanPayload, CURRENT_MONTHLY_PLAN_ID, WIRING_CHECKLIST,
} from "../scripts/create-paypal-14day-trial-plan.mjs";

test("14-day trial plan payload: $0 14-day trial then $4.99/month unlimited, $0 setup", () => {
  const payload = buildTrialPlanPayload("PROD-TEST");
  assert.equal(payload.product_id, "PROD-TEST");
  assert.equal(payload.status, "ACTIVE");
  const [trial, regular] = payload.billing_cycles;
  assert.equal(trial.tenure_type, "TRIAL");
  assert.deepEqual(trial.frequency, { interval_unit: "DAY", interval_count: 14 });
  assert.equal(trial.total_cycles, 1);
  assert.equal(trial.pricing_scheme.fixed_price.value, "0");
  assert.equal(regular.tenure_type, "REGULAR");
  assert.deepEqual(regular.frequency, { interval_unit: "MONTH", interval_count: 1 });
  assert.equal(regular.total_cycles, 0);
  assert.equal(regular.pricing_scheme.fixed_price.value, "4.99");
  assert.equal(payload.payment_preferences.setup_fee.value, "0");
  assert.ok(CURRENT_MONTHLY_PLAN_ID.startsWith("P-"));
  assert.ok(WIRING_CHECKLIST.length >= 4);
  assert.ok(WIRING_CHECKLIST.some((item) => item.includes("IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID")));
  assert.throws(() => buildTrialPlanPayload(""));
});
