import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations } from "./helpers/pglite.js";

// 2026-12-13 catalog repair: provider-verified Basic rows still carried
// '...-awaiting-provider-verification' catalog_version labels, and anon
// could read the whole catalog table (provider plan/product/webhook IDs
// and inactive pricing). The public plans API reads via the service role
// and republishes only tier/interval/amount/currency/available/verified,
// so anon/authenticated keep only active rows' public price columns.
const REPAIR =
  "supabase/migrations/20261213010200_ifund_catalog_verified_labels_anon_tighten.sql";

async function catalogDb() {
  const db = new PGlite();
  await db.exec(`create schema auth; create role anon; create role authenticated; create role service_role bypassrls;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create table auth.users(id uuid primary key);
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;`);
  await applyMigrations(db, [
    "supabase/migrations/20261112150500_ifund_live_paypal_subscriptions.sql",
    "supabase/migrations/20261112152500_ifund_subscription_provider_readiness.sql",
  ]);
  // Live shape after readiness verification: both Basic rows active and
  // verified, still carrying their staged awaiting-verification labels.
  await db.exec(`
    update public.ifund_subscription_plans set
      amount_cents=499, paypal_plan_id='P-8RG59105D5286480MNMBOKJA',
      paypal_product_id='subscription-002', paypal_webhook_id='WH-TESTMONTHLY',
      active=true, verified_at=now(), webhook_verified_at=now(),
      catalog_version='2026-11-22-subscription-002-awaiting-provider-verification'
    where tier='basic' and interval='monthly';
    update public.ifund_subscription_plans set
      amount_cents=4999, paypal_plan_id='P-77828359FT9590437NMFTFLI',
      paypal_product_id='subscription-002', paypal_webhook_id='WH-TESTANNUAL',
      active=true, verified_at=now(), webhook_verified_at=now(),
      catalog_version='2026-11-28-annual-4999-awaiting-provider-verification'
    where tier='basic' and interval='annual';`);
  return db;
}

const basicRows = async (db) =>
  (await db.query(
    "select interval,catalog_version,active from public.ifund_subscription_plans where tier='basic' order by interval",
  )).rows;

test("verified Basic rows are relabeled; unverified rows keep honest labels", async () => {
  const db = await catalogDb();
  try {
    await applyMigrations(db, [REPAIR]);
    const rows = await basicRows(db);
    assert.equal(rows[0].interval, "annual");
    assert.equal(rows[0].catalog_version, "2026-11-28-annual-4999-provider-verified");
    assert.equal(rows[1].interval, "monthly");
    assert.equal(rows[1].catalog_version, "2026-11-22-subscription-002-provider-verified");
    // Inactive tiers are untouched and stay inactive.
    const outreach = (await db.query(
      "select catalog_version,active from public.ifund_subscription_plans where tier='outreach' and interval='monthly'",
    )).rows[0];
    assert.equal(outreach.catalog_version, "2026-10-v1");
    assert.equal(outreach.active, false);
    // Idempotent re-run.
    await applyMigrations(db, [REPAIR]);
    assert.deepEqual(await basicRows(db), rows);
  } finally {
    await db.close();
  }
});

test("anon reads only active public price columns, never provider IDs", async () => {
  const db = await catalogDb();
  try {
    await applyMigrations(db, [REPAIR]);
    await db.exec("set role anon");
    const visible = (await db.query(
      "select tier,interval,amount_cents,currency,active from public.ifund_subscription_plans order by interval",
    )).rows;
    assert.equal(visible.length, 2);
    assert.ok(visible.every((r) => r.tier === "basic" && r.active === true));
    await assert.rejects(
      db.query("select paypal_plan_id from public.ifund_subscription_plans"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select paypal_webhook_id from public.ifund_subscription_plans"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select catalog_version from public.ifund_subscription_plans"),
      /permission denied/,
    );
    await db.exec("reset role");
    // Service role (the public plans API path) still reads everything.
    await db.exec("set role service_role");
    const all = (await db.query(
      "select count(*)::int c from public.ifund_subscription_plans",
    )).rows[0];
    assert.equal(all.c, 10);
  } finally {
    await db.close();
  }
});

test("a not-yet-verified Basic row is not relabeled or activated", async () => {
  const db = await catalogDb();
  try {
    await db.exec(
      "update public.ifund_subscription_plans set active=false, verified_at=null where tier='basic' and interval='annual'",
    );
    await applyMigrations(db, [REPAIR]);
    const rows = await basicRows(db);
    assert.equal(rows[0].catalog_version, "2026-11-28-annual-4999-awaiting-provider-verification");
    assert.equal(rows[0].active, false);
    assert.equal(rows[1].catalog_version, "2026-11-22-subscription-002-provider-verified");
  } finally {
    await db.close();
  }
});
