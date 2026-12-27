// Basic annual reprice ($49.99/yr, owner decision 2026-11-28). The staging
// migration, the signed-ledger subscription_begin gate, and the real SQL for
// the entitlement sync and the 50-units-per-month content allowance are all
// exercised here. No provider calls, no live state, no charges.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fixture, as } from "./fixtures/storyDatabase.js";
import { applyMigrations } from "./helpers/pglite.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const MONTHLY_ID = "P-6PL39489G7497582WNMPTOAQ";
const ANNUAL_ID = "P-77828359FT9590437NMFTFLI";
const STAGE = "supabase/migrations/20261128180000_ifund_basic_annual_4999_plan_staged.sql";
const ENTITLEMENT = "supabase/migrations/20261128180100_ifund_basic_annual_premium_entitlement_sync.sql";
const CREDITS = "supabase/migrations/20261128180200_ifund_basic_annual_50_content_credits.sql";

// --- (a) the staging migration -------------------------------------------
test("annual staging reprices only the inactive $115 Basic annual row to $49.99", () => {
  const sql = read("../" + STAGE);
  assert.match(sql, /tier='basic' and interval='annual'/);
  assert.match(sql, /amount_cents<>11500/);
  assert.match(sql, /set amount_cents=4999/);
  assert.match(sql, /paypal_plan_id='P-77828359FT9590437NMFTFLI'/);
  assert.match(sql, /paypal_product_id='subscription-002'/);
  assert.match(sql, /catalog_version='2026-11-28-annual-4999-awaiting-provider-verification'/);
  assert.match(sql, /active=false/);
  assert.match(sql, /verified_at=null/);
  assert.match(sql, /if exists\(select 1 from public\.ifund_subscription_intents/);
  assert.match(sql, /where tier='basic' and interval='annual'/);
  assert.match(sql, /and amount_cents=11500/);
  assert.match(sql, /and paypal_plan_id is null/);
  assert.doesNotMatch(sql, /update public\.ifund_subscription_ledger/);
  assert.doesNotMatch(sql, /select 1 from public\.ifund_agent_trial_control/);
  assert.doesNotMatch(sql, /set active=true/);
});

test("annual entitlement sync grants a year from the verified payment, monthly unchanged", () => {
  const sql = read("../" + ENTITLEMENT);
  assert.match(sql, /NEW\.interval='annual' and NEW\.amount_cents=4999/);
  assert.match(sql, /NEW\.paypal_plan_id='P-77828359FT9590437NMFTFLI'/);
  assert.match(sql, /NEW\.interval='monthly' and NEW\.amount_cents=499/);
  assert.match(sql, /l\.amount_cents=NEW\.amount_cents/);
  assert.match(sql, /v_payment\.provider_occurred_at\+interval '1 year'/);
  assert.match(sql, /v_payment\.provider_occurred_at\+interval '1 month'/);
  assert.match(sql, /NEW\.status in \('canceled','past_due'\)/);
  assert.match(sql, /ifund_sync_premium_entitlement/);
});

test("annual content credits keep 50 units per monthly cycle from the verified receipt", () => {
  const sql = read("../" + CREDITS);
  assert.match(sql, /i\.interval='annual' and i\.amount_cents=4999/);
  assert.match(sql, /i\.paypal_plan_id='P-77828359FT9590437NMFTFLI'/);
  assert.match(sql, /l\.provider_occurred_at\+interval '1 year'>statement_timestamp\(\)/);
  assert.match(sql, /l\.provider_occurred_at\+interval '1 month'>statement_timestamp\(\)/);
  assert.match(sql, /ifund_premium_ai_paid_cycle_start/);
  assert.match(sql, /make_interval\(months =>/);
  assert.match(sql, /v_used>=50/);
  assert.match(sql, /created_at>=coalesce\(v_cycle_start/);
  assert.match(sql, /grant execute on function public\.ifund_ai_content_reserve\(uuid,text\) to authenticated/);
});

// --- (d) the signed ledger subscription_begin gate -----------------------
// Execute the complete real Edge handler, with only signed transport and
// database I/O stubbed. These synthetic tests do not certify provider
// signatures, live SQL or atomic ledger writes.
const edgeSource = read("../supabase/functions/ifund-payment-ledger/index.ts");
function edgeHarness({ reads = [] } = {}) {
  let handler;
  const calls = [];
  const queue = [...reads];
  const context = vm.createContext({ Response, Request, Headers, URL, TextEncoder, Uint8Array, atob,
    crypto: globalThis.crypto,
    Deno: { env: { get: (name) => ({ SUPABASE_URL: "https://example.invalid", SUPABASE_SERVICE_ROLE_KEY: "synthetic-key", IFUND_SUBSCRIPTION_ATOMIC_ENABLED: "true" })[name] },
      serve: (value) => { handler = value; } },
    fetch: async (url, options) => {
      const method = options?.method ?? "GET";
      if (url.endsWith("/rpc/ifund_subscription_atomic_readiness")) return Response.json({ enabled: true, version: 1, merchant_id: "MERCHANT12345" });
      calls.push({ url, method, body: options?.body ? JSON.parse(options.body) : null });
      if (method === "GET") return Response.json(queue.shift() ?? []);
      return Response.json([{ ...JSON.parse(options.body), id: "synthetic-row", status: "creating" }]);
    },
  });
  vm.runInContext(edgeSource + "\nverifiedBody = async request => request.json();", context);
  return { calls, async run(op, data) {
    const response = await handler(new Request("https://example.invalid/function", {
      method: "POST", body: JSON.stringify({ op, data }), headers: { "content-type": "application/json" },
    }));
    return { status: response.status, data: await response.json() };
  } };
}
const member = { id: "11111111-1111-4111-8111-111111111111", email_confirmed_at: "2026-11-01T00:00:00.000Z", is_anonymous: false };
const token = "a".repeat(40);
const planRow = (overrides = {}) => ({ active: true, currency: "USD", amount_cents: 4999,
  verified_at: "2026-11-28T00:00:00.000Z", webhook_verified_at: "2026-11-28T00:00:00.000Z",
  paypal_plan_id: ANNUAL_ID, ...overrides });

test("ledger subscription_begin accepts basic annual at 4999 with a verified catalog row", async () => {
  const h = edgeHarness({ reads: [member, [planRow()], []] });
  const result = await h.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "annual" });
  assert.equal(result.status, 200);
  assert.equal(result.data.amount_cents, 4999);
  assert.equal(result.data.plan_id, ANNUAL_ID);
  assert.equal(result.data.intent_id, "synthetic-row");
});

test("ledger subscription_begin still accepts basic monthly at 499", async () => {
  const h = edgeHarness({ reads: [member, [planRow({ amount_cents: 499, paypal_plan_id: MONTHLY_ID })], []] });
  const result = await h.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "monthly" });
  assert.equal(result.status, 200);
  assert.equal(result.data.amount_cents, 499);
  assert.equal(result.data.plan_id, MONTHLY_ID);
});

test("ledger subscription_begin rejects the old $115 annual amount and other tiers", async () => {
  const h = edgeHarness({ reads: [member, [planRow({ amount_cents: 11500 })], []] });
  assert.equal((await h.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "annual" })).status, 409);
  const inactive = edgeHarness({ reads: [member, [planRow({ active: false })], []] });
  assert.equal((await inactive.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "annual" })).status, 409);
  const unverified = edgeHarness({ reads: [member, [planRow({ verified_at: null })], []] });
  assert.equal((await unverified.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "annual" })).status, 409);
  const outreach = edgeHarness({ reads: [member] });
  assert.equal((await outreach.run("subscription_begin", { member_access_token: token, tier: "outreach", interval: "monthly" })).status, 409);
  const quarterly = edgeHarness({ reads: [member] });
  assert.equal((await quarterly.run("subscription_begin", { member_access_token: token, tier: "basic", interval: "quarterly" })).status, 409);
});

test("ledger subscription_begin no longer hard-codes 499; the $4.99 one-time purchase is untouched", () => {
  const begin = edgeSource.slice(edgeSource.indexOf('if(body.op==="subscription_begin")'), edgeSource.indexOf('if(body.op==="subscription_bind")'));
  assert.doesNotMatch(begin, /amount_cents!==499/);
  assert.match(begin, /4999/);
  assert.match(edgeSource, /p\.amount_cents!==499/);
});

// --- (a) the staging migration runs against real Postgres -----------------
async function stagingDb() {
  const db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated; create role service_role bypassrls;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table auth.users(id uuid primary key);
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;`);
  await db.exec(`create table if not exists public.ifund_subscription_plan_mapping (
    id text primary key, tier text, interval text, verified_at text);`);
  await applyMigrations(db, [
    "supabase/migrations/20261112150500_ifund_live_paypal_subscriptions.sql",
    // Adds paypal_webhook_id / webhook_verified_at, which the staging
    // migration reads. On hosted Supabase this applied before monthly staging.
    "supabase/migrations/20261112152500_ifund_subscription_provider_readiness.sql",
  ]);
  await db.query("insert into auth.users values('11111111-1111-4111-8111-111111111111')");
  return db;
}
const annualRow = async (db) => (await db.query(
  "select amount_cents,paypal_plan_id,paypal_product_id,active,verified_at,webhook_verified_at,catalog_version from public.ifund_subscription_plans where tier='basic' and interval='annual'")).rows[0];

test("staging migration reprices the annual row in Postgres and is idempotent", async () => {
  const db = await stagingDb();
  try {
    assert.equal((await annualRow(db)).amount_cents, 11500);
    await applyMigrations(db, [STAGE]);
    const staged = await annualRow(db);
    assert.equal(staged.amount_cents, 4999);
    assert.equal(staged.paypal_plan_id, ANNUAL_ID);
    assert.equal(staged.paypal_product_id, "subscription-002");
    assert.equal(staged.active, false);
    assert.equal(staged.verified_at, null);
    assert.equal(staged.webhook_verified_at, null);
    assert.equal(staged.catalog_version, "2026-11-28-annual-4999-awaiting-provider-verification");
    await applyMigrations(db, [STAGE]);
    assert.equal((await annualRow(db)).amount_cents, 4999);
    const monthly = (await db.query("select amount_cents,paypal_plan_id from public.ifund_subscription_plans where tier='basic' and interval='monthly'")).rows[0];
    assert.equal(monthly.amount_cents, 1200);
  } finally { await db.close(); }
});

test("staging migration fails closed on existing annual intents or a live annual row", async () => {
  const withIntent = await stagingDb();
  try {
    await withIntent.query(`insert into public.ifund_subscription_intents
      (member_id,tier,interval,amount_cents,currency,paypal_plan_id,custom_id)
      values('11111111-1111-4111-8111-111111111111','basic','annual',11500,'USD','P-TEST00000000000000000001','IFUND-intent')`);
    await assert.rejects(applyMigrations(withIntent, [STAGE]), /reconciliation/);
  } finally { await withIntent.close(); }
  const live = await stagingDb();
  try {
    await live.exec(`update public.ifund_subscription_plans set active=true
      where tier='basic' and interval='annual'`);
    await assert.rejects(applyMigrations(live, [STAGE]), /silently changed/);
  } finally { await live.close(); }
  const repriced = await stagingDb();
  try {
    await repriced.exec(`update public.ifund_subscription_plans set amount_cents=5000
      where tier='basic' and interval='annual'`);
    await assert.rejects(applyMigrations(repriced, [STAGE]), /115\.00/);
  } finally { await repriced.close(); }
});

// --- (e) the entitlement trigger grants a year for annual -----------------
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
async function entitlementDb() {
  const db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated; create role service_role bypassrls;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table auth.users(id uuid primary key);
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    insert into auth.users values('${A}'),('${B}');`);
  await db.exec(`create schema ifund_access;
    create table ifund_access.member_entitlements(owner_id uuid primary key, tier text, status text,
      trial_started_at timestamptz, trial_end timestamptz, day_pass_expires_at timestamptz,
      verified_at timestamptz, valid_until timestamptz, provider text, receipt_id text);`);
  await applyMigrations(db, [
    "supabase/migrations/20261112150500_ifund_live_paypal_subscriptions.sql",
    "supabase/migrations/20261116034738_ifund_atomic_subscription_accounting.sql",
    "supabase/migrations/20261122152000_ifund_atomic_premium_entitlement_sync.sql",
    ENTITLEMENT,
    "supabase/migrations/20261213170000_ifund_basic_monthly_plan_replacement.sql",
  ]);
  await db.exec(`update ifund_subscription_runtime.control set enabled=true,verified_merchant_id='MERCHANT12345'`);
  return db;
}
async function seedSubscription(db, { intent, member, interval, amount, plan, subscription, paidAt }) {
  await db.query(`insert into public.ifund_subscription_intents
    (id,member_id,tier,interval,amount_cents,currency,paypal_plan_id,custom_id,paypal_subscription_id,status,created_at)
    values($1,$2,'basic',$3,$4,'USD',$5,$6,$7,'pending','2026-11-19T00:00:00Z')`,
    [intent, member, interval, amount, plan, "IFUND-" + intent.slice(0, 8), subscription]);
  await db.query(`insert into public.ifund_subscription_ledger
    (operation_key,intent_id,member_id,paypal_subscription_id,provider_reference,entry_type,amount_cents,
     currency,environment,provider_occurred_at,provider_resource_id,provider_merchant_id)
    values($1,$2,$3,$4,$5,'payment',$6,'USD','live',$7,$5,'MERCHANT12345')`,
    ["op-" + intent, intent, member, subscription, "SALE-" + intent.slice(0, 8), amount, paidAt]);
  await db.exec("set role service_role");
  await db.query(`update public.ifund_subscription_intents
    set status='active',last_payment_at=$2 where id=$1`, [intent, paidAt]);
  await db.exec("reset role");
}

test("annual entitlement runs a full year from the verified payment; monthly runs one month", async () => {
  // Use a non-expired receipt in the current UTC month. The old fixed
  // Nov 20 receipt expired on Dec 20, 2026, correctly triggering SQL denial.
  const date = new Date();
  date.setUTCDate(1); date.setUTCHours(0,0,0,0);
  const paidAt = date.toISOString();
  const annualExpiry = new Date(date); annualExpiry.setUTCFullYear(date.getUTCFullYear()+1);
  const monthlyExpiry = new Date(date); monthlyExpiry.setUTCMonth(date.getUTCMonth()+1);
  const db = await entitlementDb();
  try {
    await seedSubscription(db, { intent: "33333333-3333-4333-8333-333333333333", member: A,
      interval: "annual", amount: 4999, plan: ANNUAL_ID, subscription: "I-ANNUALTEST01", paidAt });
    const annual = (await db.query("select status,valid_until from ifund_access.member_entitlements where owner_id=$1", [A])).rows[0];
    assert.equal(annual.status, "active");
    assert.equal(new Date(annual.valid_until).toISOString(), annualExpiry.toISOString());
    await seedSubscription(db, { intent: "44444444-4444-4444-8444-444444444444", member: B,
      interval: "monthly", amount: 499, plan: MONTHLY_ID, subscription: "I-MONTHLYTEST1", paidAt });
    const monthly = (await db.query("select status,valid_until from ifund_access.member_entitlements where owner_id=$1", [B])).rows[0];
    assert.equal(monthly.status, "active");
    assert.equal(new Date(monthly.valid_until).toISOString(), monthlyExpiry.toISOString());
    await db.exec("set role service_role");
    await db.query("update public.ifund_subscription_intents set status='canceled' where member_id=$1", [A]);
    await db.exec("reset role");
    const cancelled = (await db.query("select status from ifund_access.member_entitlements where owner_id=$1", [A])).rows[0];
    assert.equal(cancelled.status, "cancelled");
  } finally { await db.close(); }
});

// --- (e) the annual content allowance renews monthly from the receipt ----
const OWNER = "11111111-1111-4111-8111-111111111111";
const INTENT = "55555555-5555-4555-8555-555555555555";
const PAYMENT = "66666666-6666-4666-8666-666666666666";
async function creditsDb({ paidAt }) {
  const db = await fixture();
  await db.exec(`
    alter table auth.users add column created_at timestamptz not null default now();
    create or replace function auth.jwt() returns jsonb language sql stable as $$
      select jsonb_build_object('sub', current_setting('test.uid', true), 'is_anonymous', false)
    $$;
    create table public.ifund_subscription_ledger (
      id uuid primary key, intent_id uuid, member_id uuid, entry_type text,
      amount_cents integer, currency text, environment text,
      provider_resource_id text, provider_occurred_at timestamptz,
      parent_provider_resource_id text);
    create table public.ifund_subscription_intents (
      id uuid primary key, member_id uuid, tier text, interval text,
      status text, currency text, amount_cents integer, paypal_plan_id text);
    create or replace function public.ifund_current_account_is_active()
    returns boolean language sql stable security definer set search_path = public, pg_temp as $$
      select exists (
        select 1 from public.ifund_profiles p
        where p.id = (select auth.uid())
          and p.account_status = 'active'
          and p.account_deletion_pending = false
      );
    $$;
    create or replace function public.ifund_current_user_has_current_terms()
    returns boolean language sql stable set search_path = '' as $$
      select exists (
        select 1 from public.ifund_legal_acceptances la
        where la.owner_id = (select auth.uid())
          and la.terms_version = '2026-10-13-v3'
          and la.explicit_consent is true
      );
    $$;
  `);
  await applyMigrations(db, [
    "supabase/migrations/20261120194050_ifund_agent_trial_referrals_20261120.sql",
    "supabase/migrations/20261122123000_ifund_trial_shared_15_ai_generations.sql",
    "supabase/migrations/20261122150000_ifund_paid_monthly_50_content_credits.sql",
    CREDITS,
  ]);
  await db.exec("reset role");
  await db.query(
    `insert into public.ifund_subscription_intents
       (id,member_id,tier,interval,status,currency,amount_cents,paypal_plan_id)
     values($1,$2,'basic','annual','active','USD',4999,$3)`,
    [INTENT, OWNER, ANNUAL_ID],
  );
  await db.query(
    `insert into public.ifund_subscription_ledger
       (id,intent_id,member_id,entry_type,amount_cents,currency,environment,provider_resource_id,provider_occurred_at)
     values($1,$2,$3,'payment',4999,'USD','live','PAY-ANNUAL-1',$4)`,
    [PAYMENT, INTENT, OWNER, paidAt],
  );
  await as(db, OWNER);
  return db;
}
const reserve = async (db, kind, id = randomUUID()) =>
  (await db.query("select public.ifund_ai_content_reserve($1,$2) r", [id, kind])).rows[0].r;
const status = async (db) =>
  (await db.query("select public.ifund_ai_content_status() r")).rows[0].r;

test("annual subscriber gets 50 units in the current monthly cycle", async () => {
  const db = await creditsDb({ paidAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString() });
  try {
    assert.equal((await db.query("select public.ifund_premium_ai_paid_payment_id() r")).rows[0].r, PAYMENT);
    const first = await reserve(db, "image");
    assert.equal(first.allowed, true);
    assert.equal(first.limit, 50);
    assert.equal(first.remaining, 49);
    const seen = await status(db);
    assert.equal(seen.paid, true);
    assert.equal(seen.limit, 50);
    assert.equal(seen.used, 1);
    assert.equal(seen.remaining, 49);
  } finally { await db.close(); }
});

test("annual allowance renews in the next monthly cycle instead of capping at 50 per year", async () => {
  const paidAt = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
  const db = await creditsDb({ paidAt: paidAt.toISOString() });
  try {
    // Fifty generations spent in the first cycle (created at the receipt).
    // Seed as the privileged role: the generations table is RLS-locked.
    await db.exec("reset role");
    for (let i = 0; i < 50; i++) {
      await db.query(
        `insert into public.ifund_paid_ai_generations
           (owner_id,request_id,payment_id,kind,state,completed_at,created_at)
         values($1,$2,$3,'image','completed',$4,$4)`,
        [OWNER, randomUUID(), PAYMENT, paidAt.toISOString()],
      );
    }
    await as(db, OWNER);
    // We are now in the second monthly cycle from the receipt: the old
    // cycle's spend no longer counts and a fresh 50 is available.
    const seen = await status(db);
    assert.equal(seen.used, 0);
    assert.equal(seen.remaining, 50);
    assert.equal((await reserve(db, "image")).allowed, true);
    // Fifty fresh reservations in this cycle still hit the cap.
    for (let i = 0; i < 49; i++) await reserve(db, "image");
    assert.equal((await reserve(db, "image")).state, "monthly_limit");
  } finally { await db.close(); }
});
