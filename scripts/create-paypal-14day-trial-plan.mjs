#!/usr/bin/env node
// Create the replacement Premium monthly PayPal billing plan:
// $4.99/month, $0 setup, $0 trial for 14 days x1, unlimited regular cycles.
//
// This is plan CONFIGURATION only — it creates no subscription and charges
// nobody. Dry-run by default: prints the exact payload and the wiring
// checklist. `--apply` requires Mikki/coordinator-supplied credentials in
// PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET and talks to the live PayPal API.
// The product_id is read from the current monthly plan, never assumed.

export const CURRENT_MONTHLY_PLAN_ID = "P-6PL39489G7497582WNMPTOAQ";

export function buildTrialPlanPayload(productId) {
  if (!productId || typeof productId !== "string") {
    throw new Error("product_id from the current monthly plan is required");
  }
  return {
    product_id: productId,
    name: "Interplanetary Fund Premium Monthly",
    description:
      "Premium $4.99/month after a 14-day free trial. Payment method saved at approval; charged when the trial ends unless cancelled.",
    status: "ACTIVE",
    billing_cycles: [
      {
        frequency: { interval_unit: "DAY", interval_count: 14 },
        tenure_type: "TRIAL",
        sequence: 1,
        total_cycles: 1,
        pricing_scheme: { fixed_price: { value: "0", currency_code: "USD" } },
      },
      {
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: 2,
        total_cycles: 0,
        pricing_scheme: { fixed_price: { value: "4.99", currency_code: "USD" } },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee: { value: "0", currency_code: "USD" },
      setup_fee_failure_action: "CONTINUE",
      payment_failure_threshold: 0,
    },
    taxes: { percentage: "0", inclusive: false },
  };
}

export const WIRING_CHECKLIST = [
  "Set IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID=<new plan id> on the payments worker (no code change; catalog stamp, entitlement sync, and paid-AI resolver are catalog-driven)",
  "Verify provider-readiness: monthly_trial_days=14 and monthly_purchase_ready=true; the readiness stamp swaps the catalog row atomically",
  "Do NOT deactivate the current 1-day plan in PayPal until the flip verifies; existing subscribers keep renewing on it",
  "Signed-out /plans shows the 14-day trial only after the stamp; before that it honestly shows the current trial length",
];

async function paypalToken(clientId, clientSecret) {
  const response = await fetch("https://api-m.paypal.com/v1/oauth2/token", {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error(`PayPal OAuth failed: ${response.status}`);
  const body = await response.json();
  return body.access_token;
}

async function apply() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("--apply needs PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in the environment (never hard-code or log them)");
  }
  const token = await paypalToken(clientId, clientSecret);
  const current = await fetch(
    `https://api-m.paypal.com/v1/billing/plans/${CURRENT_MONTHLY_PLAN_ID}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  if (!current.ok) throw new Error(`Reading current monthly plan failed: ${current.status}`);
  const currentPlan = await current.json();
  const payload = buildTrialPlanPayload(currentPlan.product_id);
  // Mirror the existing plan's payment-failure behaviour where readable
  // instead of inventing new retry policy.
  const prefs = currentPlan.payment_preferences || {};
  if (typeof prefs.auto_bill_outstanding === "boolean")
    payload.payment_preferences.auto_bill_outstanding = prefs.auto_bill_outstanding;
  if (Number.isInteger(prefs.payment_failure_threshold))
    payload.payment_preferences.payment_failure_threshold = prefs.payment_failure_threshold;

  const created = await fetch("https://api-m.paypal.com/v1/billing/plans", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "paypal-request-id": `ifund-premium-monthly-14day-${Date.now()}`,
    },
    body: JSON.stringify(payload),
  });
  if (!created.ok) throw new Error(`Plan creation failed: ${created.status} ${await created.text()}`);
  const plan = await created.json();
  console.log(`Created 14-day-trial monthly plan: ${plan.id}`);
  console.log("Wire this ID into:");
  for (const item of WIRING_CHECKLIST) console.log(`  - ${item}`);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop());
if (isMain) {
  if (process.argv.includes("--apply")) {
    apply().catch((error) => { console.error(error.message); process.exit(1); });
  } else {
    console.log("DRY RUN — no PayPal call made. Payload (product_id read from current plan at --apply time):");
    console.log(JSON.stringify(buildTrialPlanPayload("<product_id of " + CURRENT_MONTHLY_PLAN_ID + ">"), null, 2));
    console.log("\nAfter creation, wire the new plan ID into:");
    for (const item of WIRING_CHECKLIST) console.log(`  - ${item}`);
    console.log("\nRun with --apply and PAYPAL_CLIENT_ID/PAYPAL_CLIENT_SECRET set to create the plan (configuration only, no charge).");
  }
}
