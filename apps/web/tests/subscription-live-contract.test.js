import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const file = path => readFileSync(new URL(path, import.meta.url), "utf8");
const worker=file("../../../workers/ifund-payments/worker.js");
const edge=file("../../../supabase/functions/ifund-payment-ledger/index.ts");
const migration=file("../../../supabase/migrations/20261112150500_ifund_live_paypal_subscriptions.sql");
const page=file("../src/pages/Subscriptions.jsx");
const app=file("../src/App.jsx");

test("campaign donations still require provider verification before ledger finalization",()=>{
  assert.match(worker,/verifyCapture\(env,reference,intent\)/);
  assert.match(worker,/signLedger\(env,"finalize"/);
  assert.match(edge,/ifund_finalize_verified_live_paypal_capture/);
  assert.match(edge,/PAYMENT\.CAPTURE\.COMPLETED/);
});

test("subscription checkout is member-owned and provider verified",()=>{
  assert.match(worker,/\/api\/payments\/subscriptions\/start/);
  assert.match(worker,/memberToken\(req\)/);
  assert.match(worker,/subscriptionReadiness\(env,\{write:true\}\)/);
  assert.match(worker,/\/v1\/billing\/subscriptions/);
  assert.match(worker,/subscription_get/);
  assert.match(worker,/subscription_provider_identity_mismatch/);
  assert.match(edge,/resolveVerifiedDonor\(p\.member_access_token\)/);
  assert.match(edge,/row\.member_id!==memberId/);
});

test("subscription ledger is durable, idempotent, and member scoped",()=>{
  assert.match(migration,/create table if not exists public\.ifund_subscription_ledger/);
  assert.match(migration,/operation_key text not null unique/);
  assert.match(migration,/ifund_subscription_ledger_sign/);
  assert.match(migration,/using \(\(select auth\.uid\(\)\) = member_id\)/);
  assert.match(edge,/ifund_apply_verified_subscription_event/);
  assert.match(edge,/Non-atomic subscription accounting is retired/);
  assert.match(edge,/subscription_event/);
});

test("current Premium plans stay eligible; new plans only via configured env IDs",()=>{
  assert.match(worker,/P-6PL39489G7497582WNMPTOAQ/);
  assert.match(worker,/P-77828359FT9590437NMFTFLI/);
  assert.match(worker,/amount_cents:499/);
  assert.match(worker,/amount_cents:4999/);
  assert.doesNotMatch(worker,/const BASIC_MONTHLY_PLAN[^\n]*P-6YD2273006199630KNLDXBLA/);
  assert.match(worker,/exactBasicPlan/);
  assert.match(worker,/exactBasicAnnualPlan/);
  assert.match(worker,/subscription_plan_readiness/);
  assert.match(worker,/plan_ready:monthly\.contract\.ready&&annual\.contract\.ready/);
  assert.match(worker,/IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID/);
  assert.match(worker,/IFUND_UNLIMITED_MONTHLY_PLAN_ID/);
  assert.match(worker,/trial_days:1/);
  assert.match(worker,/ready:monthlyAvailable\|\|annualAvailable\|\|unlimitedMonthlyAvailable/);
  assert.match(edge,/subscription_plan_readiness/);
  assert.match(edge,/const verified=p\.plan_ready&&p\.webhook_ready/);
  assert.match(edge,/catalog_version:now\.slice\(0,10\)/);
  assert.match(migration,/\('basic','monthly',1200,'USD','2026-10-v1','P-6YD2273006199630KNLDXBLA'\)/);
  assert.match(worker,/subscription_plan_unavailable/);
  assert.match(worker,/IFUND_SUBSCRIPTION_ATOMIC_ENABLED/);
  assert.match(worker,/subscription_provider_identity_mismatch/);
});

test("subscription billing webhooks require PayPal signature verification",()=>{
  assert.match(worker,/verify-webhook-signature/);
  assert.match(worker,/SUBSCRIPTION_EVENTS\.has\(kind\)/);
  assert.match(worker,/PAYMENT\.SALE\.COMPLETED/);
  assert.match(worker,/PAYMENT\.SALE\.REFUNDED/);
  assert.match(worker,/PAYMENT\.SALE\.REVERSED/);
});

test("subscriptions are accessible from the signed-in application",()=>{
  assert.match(app,/pages\/Subscriptions/);
  assert.match(app,/path="\/subscriptions"/);
  assert.doesNotMatch(app,/\/subscriptions",\s*$/m);
  assert.match(page,/Plans & subscriptions/);
  assert.match(page,/Subscribe with PayPal/);
  assert.match(page,/Cancel PayPal subscription/);
  assert.match(page,/live PayPal status check/);
});
