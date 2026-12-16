#!/usr/bin/env node
// Exact PayPal plan specs for the tier-final plans that do not exist yet:
//   1. Premium monthly, 14-day $0 trial, then $4.99/month
//   2. Unlimited monthly, $9.99/month, no trial
//   3. Unlimited annual, $99.99/year, no trial
// All: USD, $0 setup fee, unlimited regular cycles (total_cycles 0),
// status ACTIVE, under the same product as the current Premium plans
// ("Interplanetary Fund Premium", product_id read from the current
// monthly plan at creation time -- never assumed or invented).
//
// This is plan CONFIGURATION only -- it creates no subscription and charges
// nobody. Dry-run by default: prints the exact payloads and the env wiring.
// `--apply` requires coordinator-supplied PAYPAL_CLIENT_ID /
// PAYPAL_CLIENT_SECRET and talks to the live PayPal API. Dashboard creation
// with identical terms is equivalent.
//
// After creation, set the payments-worker env vars (no code change):
//   IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID=<plan 1 id>
//   IFUND_UNLIMITED_MONTHLY_PLAN_ID=<plan 2 id>
//   IFUND_UNLIMITED_ANNUAL_PLAN_ID=<plan 3 id>
// The worker then verifies each exact contract at PayPal and stamps the
// catalog; enrollment for a plan opens only after that stamp. Until the
// Premium env var is set, the current 1-day-trial monthly plan stays
// purchasable -- do not deactivate it in PayPal before the flip verifies.

export const CURRENT_MONTHLY_PLAN_ID = "P-6PL39489G7497582WNMPTOAQ";

const preferences = () => ({
  auto_bill_outstanding: true,
  setup_fee: { value: "0", currency_code: "USD" },
  setup_fee_failure_action: "CONTINUE",
  payment_failure_threshold: 0,
});

export function buildTierPlanPayloads(productId) {
  if (!productId || typeof productId !== "string") {
    throw new Error("product_id from the current monthly plan is required");
  }
  return [
    {
      key: "premium_monthly_14day",
      env_var: "IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID",
      payload: {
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
        payment_preferences: preferences(),
        taxes: { percentage: "0", inclusive: false },
      },
    },
    {
      key: "unlimited_monthly",
      env_var: "IFUND_UNLIMITED_MONTHLY_PLAN_ID",
      payload: {
        product_id: productId,
        name: "Interplanetary Fund Unlimited Monthly",
        description:
          "Unlimited $9.99/month. Unlimited AI creations (200/day fair use), inbox included, 1% withdrawal fee. No trial, no setup fee.",
        status: "ACTIVE",
        billing_cycles: [
          {
            frequency: { interval_unit: "MONTH", interval_count: 1 },
            tenure_type: "REGULAR",
            sequence: 1,
            total_cycles: 0,
            pricing_scheme: { fixed_price: { value: "9.99", currency_code: "USD" } },
          },
        ],
        payment_preferences: preferences(),
        taxes: { percentage: "0", inclusive: false },
      },
    },
    {
      key: "unlimited_annual",
      env_var: "IFUND_UNLIMITED_ANNUAL_PLAN_ID",
      payload: {
        product_id: productId,
        name: "Interplanetary Fund Unlimited Annual",
        description:
          "Unlimited $99.99/year. Unlimited AI creations (200/day fair use), inbox included, 1% withdrawal fee. No trial, no setup fee.",
        status: "ACTIVE",
        billing_cycles: [
          {
            frequency: { interval_unit: "YEAR", interval_count: 1 },
            tenure_type: "REGULAR",
            sequence: 1,
            total_cycles: 0,
            pricing_scheme: { fixed_price: { value: "99.99", currency_code: "USD" } },
          },
        ],
        payment_preferences: preferences(),
        taxes: { percentage: "0", inclusive: false },
      },
    },
  ];
}

async function paypalToken(clientId, clientSecret) {
  const response = await fetch("https://api-m.paypal.com/v1/oauth2/token", {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error(`PayPal OAuth failed: ${response.status}`);
  return (await response.json()).access_token;
}

async function apply(onlyKey) {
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
  const productId = (await current.json()).product_id;
  for (const { key, env_var, payload } of buildTierPlanPayloads(productId)) {
    if (onlyKey && key !== onlyKey) continue;
    const created = await fetch("https://api-m.paypal.com/v1/billing/plans", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "paypal-request-id": `ifund-tier-final-${key}`,
      },
      body: JSON.stringify(payload),
    });
    if (!created.ok) throw new Error(`Plan creation failed for ${key}: ${created.status} ${await created.text()}`);
    const plan = await created.json();
    console.log(`${key}: created ${plan.id}  ->  set ${env_var}=${plan.id} on the payments worker`);
  }
  console.log("Then verify provider-readiness and catalog stamps before announcing enrollment.");
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop());
if (isMain) {
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7) || null;
  if (process.argv.includes("--apply")) {
    apply(only).catch((error) => { console.error(error.message); process.exit(1); });
  } else {
    console.log("DRY RUN — no PayPal call made. Payloads (product_id read from current plan at --apply time):");
    for (const { key, env_var, payload } of buildTierPlanPayloads("<product_id of " + CURRENT_MONTHLY_PLAN_ID + ">")) {
      console.log(`\n== ${key} -> ${env_var}`);
      console.log(JSON.stringify(payload, null, 2));
    }
    console.log("\nRun with --apply (optionally --only=<key>) and PAYPAL_CLIENT_ID/PAYPAL_CLIENT_SECRET set to create the plans (configuration only, no charge).");
  }
}
