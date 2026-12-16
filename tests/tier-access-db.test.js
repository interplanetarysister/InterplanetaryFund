import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture, as } from "./fixtures/storyDatabase.js";
import { applyMigrations } from "./helpers/pglite.js";

// Tier access (owner decisions 2026-12-14) against the real migration
// chain in PGlite: resolve_access gates, 14-day browser-claim grant /
// revoke / payment-failure no-grace, uncapped referral unlimited-AI days,
// editorial featuring, and the 7% Free / 3% Premium withdrawal fee.
// No provider calls, no charges.
const PAID = "11111111-1111-4111-8111-111111111111";
const FREE = "22222222-2222-4222-8222-222222222222";
const TRIAL = "33333333-3333-4333-8333-333333333333";
const CLAIM = "77777777-7777-4777-8777-777777777777";
const REVOKE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REFERRER = "88888888-8888-4888-8888-888888888888";
const REFERRED1 = "99999999-9999-4999-8999-999999999999";
const REFERRED2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NEWBIE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INTENT = "55555555-5555-4555-8555-555555555555";
const PAYMENT = "66666666-6666-4666-8666-666666666666";
const CLAIM_INTENT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const REVOKE_INTENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const MONTHLY_PLAN = "P-6PL39489G7497582WNMPTOAQ";
const UNLIMITED = "12121212-1212-4121-8121-121212121212";
const UNLIMITED_PLAN = "P-UNLIMITEDMONTHLY12345";
const MERCHANT = "MERCHANT12345";

async function addMember(db, id, { createdDaysAgo = 30 } = {}) {
  await db.query(
    "insert into auth.users(id,email_confirmed_at,created_at) values($1,now(),now()-make_interval(days=>$2))",
    [id, createdDaysAgo],
  );
  await db.query(
    "insert into public.ifund_profiles(id,account_status,account_deletion_pending) values($1,'active',false)",
    [id],
  );
  await db.query("insert into public.ifund_legal_acceptances values($1,'2026-12-15-v5',true)", [id]);
}

async function setup() {
  const db = await fixture();
  await db.exec(`
    alter table auth.users add column created_at timestamptz not null default now();
    alter table auth.users add column raw_app_meta_data jsonb not null default '{}';
    alter table public.ifund_profiles add column lifecycle_provenance text;
    create role service_role;
    create or replace function auth.jwt() returns jsonb language sql stable as $$
      select jsonb_build_object('sub', current_setting('test.uid', true), 'is_anonymous', false)
    $$;
    create table public.ifund_subscription_ledger (
      id uuid primary key, intent_id uuid, member_id uuid, entry_type text,
      amount_cents integer, currency text, environment text,
      provider_resource_id text, provider_occurred_at timestamptz,
      parent_provider_resource_id text, paypal_subscription_id text,
      provider_merchant_id text);
    create table public.ifund_subscription_intents (
      id uuid primary key, member_id uuid, tier text, interval text,
      status text, currency text, amount_cents integer, paypal_plan_id text);
    create or replace function public.ifund_current_account_is_active()
    returns boolean language sql stable security definer set search_path = public, pg_temp as $$
      select exists (select 1 from public.ifund_profiles p
        where p.id = (select auth.uid()) and p.account_status = 'active'
          and p.account_deletion_pending = false);
    $$;
    create or replace function public.ifund_current_user_has_current_terms()
    returns boolean language sql stable set search_path = '' as $$
      select exists (select 1 from public.ifund_legal_acceptances la
        where la.owner_id = (select auth.uid())
          and la.terms_version = '2026-10-13-v3' and la.explicit_consent is true);
    $$;
  `);
  await applyMigrations(db, [
    "supabase/migrations/20261120194050_ifund_agent_trial_referrals_20261120.sql",
    "supabase/migrations/20261122123000_ifund_trial_shared_15_ai_generations.sql",
    "supabase/migrations/20261122150000_ifund_paid_monthly_50_content_credits.sql",
    "supabase/migrations/20261128120000_ifund_free_weekly_generation_pool.sql",
    "supabase/migrations/20261128180200_ifund_basic_annual_50_content_credits.sql",
    "supabase/migrations/20261213010000_ifund_free_pool_routing_repair.sql",
  ]);
  await db.exec(`
    create table public.ifund_subscription_plans (
      tier text, interval text, amount_cents integer, currency text,
      paypal_plan_id text, paypal_product_id text, active boolean,
      verified_at timestamptz, webhook_verified_at timestamptz,
      catalog_version text, updated_at timestamptz,
      trial_interval_unit text, trial_interval_count integer,
      trial_total_cycles integer);
    alter table public.ifund_subscription_intents
      add column last_payment_at timestamptz,
      add column last_reversal_at timestamptz,
      add column trial_end timestamptz,
      add column paypal_subscription_id text,
      add column custom_id text,
      add column created_at timestamptz not null default now(),
      add column updated_at timestamptz not null default now(),
      add column last_state_event_at timestamptz,
      add column last_state_event_rank smallint not null default 0;
    create schema ifund_subscription_runtime;
    create table ifund_subscription_runtime.control (
      singleton boolean primary key, enabled boolean, contract_version integer,
      verified_merchant_id text);
    insert into ifund_subscription_runtime.control values(true,true,1,'${MERCHANT}');
    create table public.ifund_subscription_events (
      id uuid primary key default gen_random_uuid(),
      paypal_event_id text not null unique, paypal_subscription_id text,
      event_type text, verified_fingerprint jsonb);
    -- Email add-on status: real function has its own tests; stub inactive.
    create or replace function public.ifund_campaign_email_addon_status()
    returns jsonb language sql stable as $$
      select jsonb_build_object('active',false,'eligible',false) $$;
    create or replace function public.ifund_member_connection_allowed()
    returns boolean language sql stable as $$ select true $$;
    create table public.ifund_member_share_choices (
      owner_id uuid, provider text, choice text,
      updated_at timestamptz not null default now(),
      primary key(owner_id,provider));
    create table public.ifund_premium_one_time_purchases (
      id uuid primary key, member_id uuid, amount_cents integer,
      currency text, environment text, status text, paypal_capture_id text,
      provider_merchant_id text, captured_at timestamptz, valid_until timestamptz);
    create table public.ifund_agent_question_usage (
      owner_id uuid not null, request_id uuid not null, input_sha256 text not null,
      agent_id text not null, used_on date not null default (now() at time zone 'UTC')::date,
      created_at timestamptz not null default now(), status text not null default 'reserved',
      reservation_expires_at timestamptz not null default (now() + interval '10 minutes'),
      completed_at timestamptz, primary key(owner_id, request_id));
    -- Finance shapes for the withdrawal fee path.
    create schema ifund_finance; create schema ifund_private;
    create or replace function ifund_private.withdrawal_mfa_ready()
    returns boolean language sql stable as $$ select true $$;
    create table ifund_finance.withdrawal (
      id uuid primary key default gen_random_uuid(), owner_auth_uid uuid,
      owner_user_id text, campaign_id text, gross_amount numeric,
      platform_fee numeric, net_amount numeric, status text,
      canonical_operation_key text, description text,
      canonical_reservation_id text, canonical_ledger_entry_id text,
      covered_holding_entry_ids jsonb, provider_sender_batch_id text,
      payout_batch_id text, provider_payout_item_id text,
      provider_transaction_status text, provider_fee numeric,
      provider_last_verified_at timestamptz, provider_event_id text,
      provider_error_code text, approved_by_auth_uid uuid,
      approved_at timestamptz, processed_at timestamptz,
      migration_recorded_at timestamptz not null default now());
    create table ifund_finance.holding_ledger_entry (
      id uuid primary key default gen_random_uuid(), owner_auth_uid uuid,
      operation_key text unique, direction text, state text, source_type text,
      source_provider text, provider_transaction_id text, campaign_id text,
      beneficiary_user_id text, amount numeric, currency text,
      platform_contribution numeric, processing_fee numeric,
      payment_channel text, withdrawal_id text, canonical_operation_id text,
      reconciliation_note text, settled_at text);
    create table ifund_finance.connected_payout_account (
      owner_auth_uid uuid, provider text, status text, payouts_enabled boolean,
      details_submitted boolean, last_verified_at timestamptz,
      provider_account_id text);
    create table ifund_finance.paypal_cleared_captures (
      donation_id uuid, paypal_capture_id text, cleared_campaign_cents bigint,
      currency text, environment text);
    create table ifund_finance.paypal_payout_events (
      paypal_event_id text unique, withdrawal_id uuid, payout_batch_id text,
      payout_item_id text, transaction_status text);
    create table public.ifund_donations (
      id uuid primary key, campaign_id uuid, status text, paypal_order_id text,
      paypal_capture_id text, paypal_capture_verified_at timestamptz,
      campaign_refunded_cents bigint not null default 0);
    create table public.ifund_payment_intents (
      paypal_order_id text, environment text, status text);
    grant usage on schema public, ifund_subscription_runtime, ifund_finance to service_role;
    grant all on all tables in schema public, ifund_subscription_runtime, ifund_finance to service_role;
  `);
  await db.exec(`
    alter table public.ifund_legal_acceptances add column if not exists accepted_at timestamptz not null default now();
    alter table auth.users add column if not exists is_anonymous boolean not null default false;
    create table public.ifund_campaign_email_options (
      owner_id uuid primary key, local_part text, opted_in boolean not null default false,
      campaign_id uuid, requested_at timestamptz not null default now(),
      updated_at timestamptz not null default now());
    create schema if not exists ifund_ops;
    create table ifund_ops.campaign_email_addon_billing (
      owner_id uuid primary key, provider text, provider_subscription_id text,
      provider_plan_id text, amount_cents integer, currency text, environment text,
      state text, verified_at timestamptz, paid_through timestamptz,
      last_provider_event_id text, routing_verified_at timestamptz,
      updated_at timestamptz not null default now());
    create table ifund_ops.campaign_email_billing_plan (
      singleton boolean primary key, enabled boolean, provider text,
      provider_plan_id text, environment text, amount_cents integer,
      currency text, interval text, provider_verified_at timestamptz,
      webhook_verified_at timestamptz);
    create table public.ifund_inbox_items (
      id uuid primary key default gen_random_uuid(), owner_id uuid,
      platform text, type text, author text, content text, link text,
      status text not null default 'open', campaign_id uuid,
      campaign_title text, recipient_address text,
      created_at timestamptz not null default now());
  `);
  await applyMigrations(db, [
    "supabase/migrations/20261213170000_ifund_basic_monthly_plan_replacement.sql",
    "supabase/migrations/20261214230000_ifund_tier_access_14day_trial.sql",
    "supabase/migrations/20261215020000_ifund_tier_final_unlimited_terms_inbox.sql",
  ]);
  // Catalog stamp for the flipped 14-day monthly plan (browser-claim length
  // follows the stamp) and an activated Unlimited monthly row.
  await db.query(
    `insert into public.ifund_subscription_plans
       (tier,interval,amount_cents,currency,paypal_plan_id,active,verified_at,
        webhook_verified_at,catalog_version,trial_interval_unit,
        trial_interval_count,trial_total_cycles)
     values('basic','monthly',499,'USD',$1,true,now(),now(),'test-flip','DAY',14,1)`,
    [MONTHLY_PLAN]);
  await db.query(
    `update public.ifund_subscription_plans
        set paypal_plan_id=$1, active=true, verified_at=now(),
            webhook_verified_at=now()
      where tier='unlimited' and interval='monthly'`, [UNLIMITED_PLAN]);
  await db.exec("reset role");
  for (const id of [FREE, PAID]) {
    await db.query(
      `insert into public.ifund_legal_acceptances values($1,'2026-12-15-v5',true)
       on conflict do nothing`, [id]).catch(() => {});
  }
  await db.query("delete from ifund_access.member_entitlements where owner_id=$1", [FREE]);
  for (const id of [TRIAL, CLAIM, REVOKE, REFERRER]) await addMember(db, id);
  await addMember(db, REFERRED1, { createdDaysAgo: 1 });
  await addMember(db, REFERRED2, { createdDaysAgo: 1 });
  await addMember(db, NEWBIE, { createdDaysAgo: 1 });
  await db.query(
    `insert into ifund_access.member_entitlements
       (owner_id,tier,status,trial_started_at,trial_end,verified_at,valid_until,provider,receipt_id)
     values($1,'basic','trialing',now(),now()+interval '14 days',now(),now()+interval '14 days','paypal','trial-test')`,
    [TRIAL],
  );
  await db.query(
    `insert into public.ifund_subscription_intents
       (id,member_id,tier,interval,status,currency,amount_cents,paypal_plan_id,custom_id,paypal_subscription_id,last_payment_at)
     values($1,$2,'basic','monthly','active','USD',499,$3,'IFUND-paid','I-PAIDTEST1234',now())`,
    [INTENT, PAID, MONTHLY_PLAN],
  );
  await db.query(
    `insert into public.ifund_subscription_ledger
       (id,intent_id,member_id,entry_type,amount_cents,currency,environment,provider_resource_id,provider_occurred_at,paypal_subscription_id,provider_merchant_id)
     values($1,$2,$3,'payment',499,'USD','live','PAY-TEST-1',now(),'I-PAIDTEST1234',$4)`,
    [PAYMENT, INTENT, PAID, MERCHANT],
  );
  for (const [intent, member, sub] of [
    [CLAIM_INTENT, CLAIM, "I-CLAIMTEST123"],
    [REVOKE_INTENT, REVOKE, "I-REVOKETEST12"],
  ]) {
    await db.query(
      `insert into public.ifund_subscription_intents
         (id,member_id,tier,interval,status,currency,amount_cents,paypal_plan_id,custom_id,paypal_subscription_id)
       values($1,$2,'basic','monthly','approval_pending','USD',499,$3,$4,$5)`,
      [intent, member, MONTHLY_PLAN, "IFUND-" + sub, sub],
    );
  }
  await addMember(db, UNLIMITED);
  await db.query(
    `insert into ifund_access.member_entitlements
       (owner_id,tier,status,verified_at,valid_until,provider,receipt_id)
     values($1,'unlimited','active',now(),now()+interval '1 month','paypal','I-UNLIMITEDTEST1')`,
    [UNLIMITED]);
  const unlimitedIntent = randomUUID();
  await db.query(
    `insert into public.ifund_subscription_intents
       (id,member_id,tier,interval,status,currency,amount_cents,paypal_plan_id,custom_id,paypal_subscription_id,last_payment_at)
     values($1,$2,'unlimited','monthly','active','USD',999,$3,'IFUND-unlimited','I-UNLIMITEDTEST1',now())`,
    [unlimitedIntent, UNLIMITED, UNLIMITED_PLAN]);
  await db.query(
    `insert into public.ifund_subscription_ledger
       (id,intent_id,member_id,entry_type,amount_cents,currency,environment,provider_resource_id,provider_occurred_at,paypal_subscription_id,provider_merchant_id)
     values($1,$2,$3,'payment',999,'USD','live','PAY-UNLIMITED-1',now(),'I-UNLIMITEDTEST1',$4)`,
    [randomUUID(), unlimitedIntent, UNLIMITED, MERCHANT]);
  return db;
}

const resolve = async (db) =>
  (await db.query("select public.ifund_resolve_access() r")).rows[0].r;
const claimEvent = (intent, member, sub) => JSON.stringify({
  intent_id: intent, member_id: member, subscription_id: sub,
  plan_id: MONTHLY_PLAN, merchant_id: MERCHANT,
});

test("resolve_access: free, trial (Premium-minus), paid gates and fee rates", async () => {
  const db = await setup();
  await as(db, FREE);
  let access = await resolve(db);
  assert.equal(access.tier, "free");
  assert.equal(access.withdrawal_fee_rate_bps, 700);
  assert.deepEqual(access.ai_allowance, { limit: 15, window: "rolling_7_day" });
  assert.equal(access.agent_question_cap, 20);
  assert.equal(access.features.auto_post, false);
  assert.equal(access.features.editorial_featuring, false);
  assert.equal(access.features.video_generation, false);

  await as(db, TRIAL);
  access = await resolve(db);
  assert.equal(access.tier, "premium");
  assert.equal(access.status, "trialing");
  assert.equal(access.paid_premium, false);
  assert.equal(access.withdrawal_fee_rate_bps, 300, "trial pays the Premium fee");
  assert.deepEqual(access.ai_allowance, { limit: 15, window: "rolling_7_day" });
  assert.equal(access.features.auto_post, false, "trial excludes auto-post");
  assert.equal(access.features.editorial_featuring, false, "trial excludes editorial");
  assert.equal(access.email_addon_eligible, false, "trial excludes email add-on");
  assert.equal(access.features.video_generation, true);

  await as(db, PAID);
  access = await resolve(db);
  assert.equal(access.tier, "premium");
  assert.equal(access.paid_premium, true);
  assert.equal(access.withdrawal_fee_rate_bps, 300);
  assert.deepEqual(access.ai_allowance, { limit: 50, window: "monthly" });
  assert.equal(access.agent_question_cap, null);
  assert.equal(access.features.auto_post, true);
  assert.equal(access.features.editorial_featuring, true);
});

test("browser claim grants instantly, is idempotent, payment failure revokes with no grace", async () => {
  const db = await setup();
  await as(db, null, "service_role");
  const grant = (await db.query("select public.ifund_apply_browser_claim_grant($1::jsonb) r",
    [claimEvent(CLAIM_INTENT, CLAIM, "I-CLAIMTEST123")])).rows[0].r;
  assert.equal(grant.granted, true);
  const trialDays = (new Date(grant.trial_end) - Date.now()) / 86400000;
  assert.ok(trialDays > 13.9 && trialDays <= 14, `14-day trial, got ${trialDays}`);
  const again = (await db.query("select public.ifund_apply_browser_claim_grant($1::jsonb) r",
    [claimEvent(CLAIM_INTENT, CLAIM, "I-CLAIMTEST123")])).rows[0].r;
  assert.equal(again.duplicate, true);
  assert.equal(again.trial_end, grant.trial_end, "re-claim never extends");

  await as(db, CLAIM);
  let access = await resolve(db);
  assert.equal(access.tier, "premium");
  assert.equal(access.status, "trialing");
  assert.equal(access.trial_provisional, true);

  await as(db, null, "service_role");
  const pending = (await db.query("select public.ifund_pending_browser_claims() r")).rows[0].r;
  assert.ok(pending.claims.some((c) => c.intent_id === CLAIM_INTENT));

  const failed = (await db.query("select public.ifund_apply_subscription_payment_failure($1::jsonb) r",
    [JSON.stringify({
      intent_id: CLAIM_INTENT, member_id: CLAIM, subscription_id: "I-CLAIMTEST123",
      plan_id: MONTHLY_PLAN, custom_id: "IFUND-I-CLAIMTEST123",
      merchant_id: MERCHANT, event_id: "WH-FAILED-12345678",
    })])).rows[0].r;
  assert.equal(failed.status, "past_due");
  await as(db, CLAIM);
  access = await resolve(db);
  assert.equal(access.tier, "free", "failed charge ends Premium immediately");
  assert.equal(access.withdrawal_fee_rate_bps, 700);
});

test("unreconciled browser claim revokes back to free", async () => {
  const db = await setup();
  await as(db, null, "service_role");
  await db.query("select public.ifund_apply_browser_claim_grant($1::jsonb)",
    [claimEvent(REVOKE_INTENT, REVOKE, "I-REVOKETEST12")]);
  const revoked = (await db.query("select public.ifund_revoke_browser_claim($1::jsonb) r",
    [JSON.stringify({ intent_id: REVOKE_INTENT, subscription_id: "I-REVOKETEST12" })])).rows[0].r;
  assert.equal(revoked.revoked, true);
  await as(db, REVOKE);
  const access = await resolve(db);
  assert.equal(access.tier, "free");
});

test("referrals: no auto-start, banked hours convert, publish credits stack uncapped", async () => {
  const db = await setup();
  await as(db, NEWBIE);
  const fresh = (await db.query("select public.ifund_agent_referral_status() r")).rows[0].r;
  assert.equal(fresh.trial_available, false);
  assert.equal(fresh.trial_started_at, null, "no 24-hour trial auto-starts");

  await db.exec("reset role");
  await db.query(
    `insert into public.ifund_referral_trial_accounts(owner_id,referral_code,pending_hours)
     values($1,'ABCDEF012345',48)`, [REFERRER]);
  await as(db, REFERRER);
  const converted = (await db.query("select public.ifund_agent_referral_status() r")).rows[0].r;
  assert.equal(converted.pending_hours, 0);
  assert.equal(converted.unlimited_ai_active, true);
  const bankedHours = (new Date(converted.unlimited_ai_until) - Date.now()) / 3600000;
  assert.ok(bankedHours > 47.9 && bankedHours <= 48, `48 banked hours, got ${bankedHours}`);

  await db.exec("reset role");
  for (const referred of [REFERRED1, REFERRED2]) {
    await db.query(
      `insert into public.ifund_referral_claims(referred_id,referrer_id,code_used)
       values($1,$2,'ABCDEF012345')`, [referred, REFERRER]);
    await db.query(
      `insert into public.ifund_campaigns(id,owner_id,title,status)
       values($1,$2,'Referred campaign','draft')`, [randomUUID(), referred]);
  }
  // Publish both referred campaigns: +24h each, stacking past the banked 48.
  await db.query("update public.ifund_campaigns set status='active' where owner_id in ($1,$2)",
    [REFERRED1, REFERRED2]);
  const row = (await db.query(
    "select successful_referrals, unlimited_ai_until from public.ifund_referral_trial_accounts where owner_id=$1",
    [REFERRER])).rows[0];
  assert.equal(Number(row.successful_referrals), 2);
  const totalHours = (new Date(row.unlimited_ai_until) - Date.now()) / 3600000;
  assert.ok(totalHours > 95.9 && totalHours <= 96, `48+24+24 stacked, got ${totalHours}`);
  // Re-publishing does not double-credit.
  await db.query("update public.ifund_campaigns set status='draft' where owner_id=$1", [REFERRED1]);
  await db.query("update public.ifund_campaigns set status='active' where owner_id=$1", [REFERRED1]);
  const after = (await db.query(
    "select successful_referrals from public.ifund_referral_trial_accounts where owner_id=$1",
    [REFERRER])).rows[0];
  assert.equal(Number(after.successful_referrals), 2);
});

test("referral unlimited lifts AI reserve gate and question cap; free video denied, trial allowed", async () => {
  const db = await setup();
  await as(db, FREE);
  const denied = (await db.query("select public.ifund_ai_content_reserve($1,'video') r",
    [randomUUID()])).rows[0].r;
  assert.equal(denied.allowed, false);
  assert.equal(denied.state, "membership_required");

  await as(db, TRIAL);
  const trialVideo = (await db.query("select public.ifund_ai_content_reserve($1,'video') r",
    [randomUUID()])).rows[0].r;
  assert.equal(trialVideo.allowed, true);

  await db.exec("reset role");
  for (let i = 0; i < 20; i++) {
    await db.query(
      `insert into public.ifund_agent_question_usage(owner_id,request_id,input_sha256,agent_id,status)
       values($1,$2,$3,'nexus','completed')`,
      [FREE, randomUUID(), "a".repeat(64)]);
  }
  await as(db, FREE);
  const capped = (await db.query(
    "select public.ifund_reserve_agent_question($1,$2,'nexus') r",
    [randomUUID(), "b".repeat(64)])).rows[0].r;
  assert.equal(capped.allowed, false);
  assert.equal(capped.state, "daily_limit");

  await db.exec("reset role");
  await db.query(
    `insert into public.ifund_referral_trial_accounts(owner_id,referral_code,unlimited_ai_until)
     values($1,'ABCDEF012346',now()+interval '24 hours')
     on conflict(owner_id) do update set unlimited_ai_until=excluded.unlimited_ai_until`, [FREE]);
  await as(db, FREE);
  const lifted = (await db.query(
    "select public.ifund_reserve_agent_question($1,$2,'nexus') r",
    [randomUUID(), "c".repeat(64)])).rows[0].r;
  assert.equal(lifted.allowed, true);
  assert.equal(lifted.unlimited, true);
  const reserve = (await db.query("select public.ifund_ai_content_reserve($1,'video') r",
    [randomUUID()])).rows[0].r;
  assert.equal(reserve.allowed, true);
  assert.equal(reserve.state, "referral_unlimited");
});

test("editorial featuring: paid submit/pick, free+ trial excluded, grandfathered, ends with Premium", async () => {
  const db = await setup();
  const paidCampaign = randomUUID(), freeCampaign = randomUUID(), trialCampaign = randomUUID();
  await db.exec("reset role");
  for (const [id, owner] of [[paidCampaign, PAID], [freeCampaign, FREE], [trialCampaign, TRIAL]]) {
    await db.query(
      "insert into public.ifund_campaigns(id,owner_id,title,status) values($1,$2,'Campaign','active')",
      [id, owner]);
  }
  await as(db, FREE);
  await assert.rejects(db.query("select public.ifund_editorial_feature_submit($1)", [freeCampaign]));
  await as(db, TRIAL);
  await assert.rejects(db.query("select public.ifund_editorial_feature_submit($1)", [trialCampaign]));
  await as(db, PAID);
  const submitted = (await db.query("select public.ifund_editorial_feature_submit($1) r",
    [paidCampaign])).rows[0].r;
  assert.equal(submitted.status, "submitted");

  // Admin pick (fixture admin = test.admin matches uid).
  await db.query("select set_config('test.admin',$1,false)", [PAID]);
  const picked = (await db.query("select public.ifund_editorial_feature_pick($1,7,false) r",
    [paidCampaign])).rows[0].r;
  assert.equal(picked.status, "featured");
  await assert.rejects(
    db.query("select public.ifund_editorial_feature_pick($1,7,false)", [freeCampaign]),
    "free campaign cannot be picked");
  const grandfathered = (await db.query(
    "select public.ifund_editorial_feature_pick($1,7,true) r", [freeCampaign])).rows[0].r;
  assert.equal(grandfathered.source, "grandfathered");

  await as(db, FREE, "anon");
  let active = (await db.query("select campaign_id from public.ifund_editorial_featured_active()")).rows;
  assert.deepEqual(active.map((r) => r.campaign_id).sort(), [freeCampaign, paidCampaign].sort());

  // Premium ends: paid pick disappears immediately, grandfathered stays.
  await db.exec("reset role");
  await db.query(
    "update ifund_access.member_entitlements set status='cancelled', valid_until=now() where owner_id=$1",
    [PAID]);
  await as(db, FREE, "anon");
  active = (await db.query("select campaign_id from public.ifund_editorial_featured_active()")).rows;
  assert.deepEqual(active.map((r) => r.campaign_id), [freeCampaign]);
});

test("withdrawal fee: 3% Premium, 7% Free, recorded per withdrawal, idempotent", async () => {
  const db = await setup();
  const paidCampaign = randomUUID(), freeCampaign = randomUUID();
  await db.exec("reset role");
  for (const [campaign, owner] of [[paidCampaign, PAID], [freeCampaign, FREE]]) {
    await db.query(
      "insert into public.ifund_campaigns(id,owner_id,title,status) values($1,$2,'Campaign','active')",
      [campaign, owner]);
    const donation = randomUUID();
    await db.query(
      `insert into public.ifund_donations(id,campaign_id,status,paypal_order_id,paypal_capture_id,paypal_capture_verified_at)
       values($1,$2,'captured',$3,$4,now())`,
      [donation, campaign, "ORDER-" + campaign, "CAP-" + campaign]);
    await db.query(
      "insert into public.ifund_payment_intents values($1,'live','captured')",
      ["ORDER-" + campaign]);
    await db.query(
      `insert into ifund_finance.paypal_cleared_captures values($1,$2,100000,'USD','live')`,
      [donation, "CAP-" + campaign]);
    await db.query(
      `insert into ifund_finance.connected_payout_account
       values($1,'paypal_platform','ready',true,true,now(),'owner@example.invalid')`, [owner]);
  }
  await as(db, PAID);
  const paidWithdrawal = (await db.query(
    "select public.ifund_request_withdrawal($1,10000,'paid-withdrawal-key-1') id",
    [paidCampaign])).rows[0].id;
  const repeat = (await db.query(
    "select public.ifund_request_withdrawal($1,10000,'paid-withdrawal-key-1') id",
    [paidCampaign])).rows[0].id;
  assert.equal(repeat, paidWithdrawal, "idempotent request key");
  const mine = (await db.query("select * from public.ifund_my_withdrawal_requests()")).rows;
  assert.equal(mine.length, 1);
  assert.equal(Number(mine[0].fee_cents), 300);
  assert.equal(mine[0].fee_rate_bps, 300);
  assert.equal(mine[0].fee_tier, "premium");

  await as(db, FREE);
  await db.query("select public.ifund_request_withdrawal($1,10000,'free-withdrawal-key-1')",
    [freeCampaign]);
  const freeMine = (await db.query("select * from public.ifund_my_withdrawal_requests()")).rows;
  assert.equal(Number(freeMine[0].fee_cents), 700);
  assert.equal(freeMine[0].fee_rate_bps, 700);
  assert.equal(freeMine[0].fee_tier, "free");
});

test("unlimited: resolve, 1% fee, fair-use AI, editorial priority, included inbox", async () => {
  const db = await setup();
  await as(db, UNLIMITED);
  const access = await resolve(db);
  assert.equal(access.tier, "unlimited");
  assert.equal(access.paid_unlimited, true);
  assert.equal(access.withdrawal_fee_rate_bps, 100);
  assert.deepEqual(access.ai_allowance,
    { limit: null, window: "unlimited", fair_use_daily_ceiling: 200 });
  assert.equal(access.agent_question_cap, null);
  assert.equal(access.email_included, true);
  assert.equal(access.features.editorial_featuring, true);
  assert.equal(access.features.editorial_priority, true);
  assert.equal(access.features.auto_post, true);

  const reserve = (await db.query(
    "select public.ifund_ai_content_reserve($1,'video') r", [randomUUID()])).rows[0].r;
  assert.equal(reserve.allowed, true);
  assert.equal(reserve.fair_use_daily_ceiling, 200);
  const status = (await db.query("select public.ifund_ai_content_status() r")).rows[0].r;
  assert.equal(status.unlimited, true);
  assert.equal(status.limit, null);

  // Catalog: unlimited annual row exists inactive with no plan (fail closed).
  await db.exec("reset role");
  const annual = (await db.query(
    `select active, paypal_plan_id, amount_cents from public.ifund_subscription_plans
      where tier='unlimited' and interval='annual'`)).rows[0];
  assert.equal(annual.active, false);
  assert.equal(annual.paypal_plan_id, null);
  assert.equal(Number(annual.amount_cents), 9999);

  // Included inbox: opt-in + routing attestation activates without $1 billing.
  await db.query(
    `insert into public.ifund_campaign_email_options(owner_id,local_part,opted_in,routing_verified_at)
     values($1,'unlimitedtest',true,now())`, [UNLIMITED]);
  await db.query(
    `insert into public.ifund_inbox_items(owner_id,platform,type,author,content,recipient_address)
     values($1,'iFund Email','message','donor@example.invalid','Subject: Hi\n\nHello',
            'unlimitedtest@interplanetaryfund.com')`, [UNLIMITED]);
  await as(db, UNLIMITED);
  const mailAccess = (await db.query("select public.ifund_member_mail_access() r")).rows[0].r;
  assert.equal(mailAccess.allowed, true);
  assert.equal(mailAccess.email_included, true);
  const mailbox = (await db.query("select public.ifund_member_mail_list() r")).rows[0].r;
  assert.equal(mailbox.messages.length, 1);
  const composed = (await db.query(
    "select public.ifund_member_mail_compose($1,$2,$3,$4,$5) r",
    ["donor@example.invalid", "Re: Hi", "Thank you!", mailbox.messages[0].id,
     "compose-key-12345678"])).rows[0].r;
  assert.equal(composed.status, "queued", "compose queues, never claims sent");
  const again = (await db.query(
    "select public.ifund_member_mail_compose($1,$2,$3,$4,$5) r",
    ["donor@example.invalid", "Re: Hi", "Thank you!", mailbox.messages[0].id,
     "compose-key-12345678"])).rows[0].r;
  assert.equal(again.id, composed.id, "compose is idempotent");

  // Free member cannot use the mailbox.
  await as(db, FREE);
  const freeAccess = (await db.query("select public.ifund_member_mail_access() r")).rows[0].r;
  assert.equal(freeAccess.allowed, false);
  await assert.rejects(db.query(
    "select public.ifund_member_mail_compose($1,$2,$3,null,$4)",
    ["donor@example.invalid", "Hi", "Hello", "compose-key-87654321"]));
  await assert.rejects(db.query("select public.ifund_member_mail_list()"));
});
