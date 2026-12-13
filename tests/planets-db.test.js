import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const giver = "11111111-1111-4111-8111-111111111111";
const creator = "22222222-2222-4222-8222-222222222222";
const post = "33333333-3333-4333-8333-333333333333";
async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table auth.users(id uuid primary key,
      email_confirmed_at timestamptz default now(),
      is_anonymous boolean default false);
    create schema ifund_subscription_runtime;
    create table ifund_subscription_runtime.premium_checkout_trial_members(
      member_id uuid primary key references auth.users(id) on delete cascade,
      approved_at timestamptz not null default now());
    grant usage on schema ifund_subscription_runtime to service_role;
    grant select on ifund_subscription_runtime.premium_checkout_trial_members
      to service_role;
    create table public.ifund_profiles(id uuid primary key, display_name text, handle text,
      public_profile_enabled boolean default true, account_status text default 'active',
      account_deletion_pending boolean default false);
    create table public.ifund_posts(id uuid primary key, author_id uuid);
    create table public.ifund_campaigns(id uuid primary key, owner_id uuid, status text);
    create table public.ifund_social_replies(id uuid primary key, author_id uuid);
    create table public.ifund_blogs(id text primary key, status text);
    create table public.ifund_blog_entries(id text primary key, blog_id text, owner_auth_user_id uuid, status text);
    create function public.ifund_social_member_ok() returns boolean language sql stable as
      $$ select auth.uid() is not null $$;
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261213010000_ifund_planets.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../supabase/migrations/20261213040000_ifund_planet_purchase_ledger.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../supabase/migrations/20261213160000_ifund_checkout_auth_users_column_grant.sql", import.meta.url), "utf8"));
  // Mirror production privileges exactly: service_role has auth schema usage
  // and profiles select, but NO broad select on auth.users. The column grant
  // migration above is the only auth.users access; a broad grant here masked
  // the live 42501 that broke planet checkout order creation on 2026-12-13.
  await db.exec("grant usage on schema auth to service_role; grant select on public.ifund_profiles to service_role");
  await db.query("insert into auth.users values($1),($2)", [giver, creator]);
  await db.query("insert into public.ifund_profiles(id,display_name,handle) values($1,'Giver','giver'),($2,'Creator','creator')", [giver, creator]);
  await db.query("insert into public.ifund_posts values($1,$2)", [post, creator]);
  await db.query("insert into public.ifund_blogs values('blog-1','active')");
  await db.query("insert into public.ifund_blog_entries values('story-1','blog-1',$1,'published')", [creator]);
  return db;
}
async function as(db, uid, role = "authenticated") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid || ""]);
  await db.exec("set role " + role);
}
test("purchase credit is idempotent and client roles cannot mint", async () => {
  const db = await fixture(); try {
    assert.equal((await db.query("select public.ifund_planet_credit_purchase($1,10,'pay-1') b", [giver])).rows[0].b, 10);
    assert.equal((await db.query("select public.ifund_planet_credit_purchase($1,10,'pay-1') b", [giver])).rows[0].b, 10);
    await as(db, giver);
    await assert.rejects(db.query("select public.ifund_planet_credit_purchase($1,10,'pay-2')", [giver]), /permission denied/);
    await assert.rejects(db.query("select * from public.ifund_planet_wallets"), /permission denied/);
  } finally { await db.close(); }
});
test("upvote transfers spendable, grows lifetime, self-upvote burns", async () => {
  const db = await fixture(); try {
    await db.query("select public.ifund_planet_credit_purchase($1,20,'pay-1')", [giver]);
    await db.query("select public.ifund_planet_credit_purchase($1,10,'pay-2')", [creator]);
    await as(db, giver);
    let r = await db.query("select * from public.ifund_planet_upvote('post',$1,5,'key-upvote-1')", [post]);
    assert.equal(r.rows[0].balance, 15);
    assert.equal(Number(r.rows[0].target_planets), 5);
    assert.equal(Number(r.rows[0].recipient_lifetime), 5);
    // idempotent retry: no double spend
    r = await db.query("select * from public.ifund_planet_upvote('post',$1,5,'key-upvote-1')", [post]);
    assert.equal(r.rows[0].balance, 15);
    await assert.rejects(db.query("select * from public.ifund_planet_upvote('post',$1,99,'key-upvote-2')", [post]), /Not enough/);
    await as(db, creator);
    const w = await db.query("select * from public.ifund_planet_wallet()");
    assert.equal(w.rows[0].balance, 15); // 10 bought + 5 received
    r = await db.query("select * from public.ifund_planet_upvote('post',$1,10,'key-self-1')", [post]);
    assert.equal(r.rows[0].balance, 5); // burned, not re-credited
    assert.equal(Number(r.rows[0].recipient_lifetime), 15);
    const board = await db.query("select * from public.ifund_planet_leaderboard('lifetime','creators')");
    assert.equal(board.rows[0].member_id, creator);
    assert.equal(Number(board.rows[0].planets), 15);
    const gifters = await db.query("select * from public.ifund_planet_leaderboard('weekly','gifters')");
    assert.ok(gifters.rows.length >= 2);
  } finally { await db.close(); }
});
test("featured spend is owner-only, priced, and listed active", async () => {
  const db = await fixture(); try {
    await db.query("select public.ifund_planet_credit_purchase($1,20,'pay-1')", [creator]);
    await as(db, giver);
    await assert.rejects(db.query("select * from public.ifund_planet_feature('post',$1,10,'key-feat-1')", [post]), /Only your own/);
    await as(db, creator);
    const r = await db.query("select * from public.ifund_planet_feature('post',$1,10,'key-feat-2')", [post]);
    assert.equal(r.rows[0].balance, 10);
    const active = await db.query("select * from public.ifund_planet_featured_active()");
    assert.equal(active.rows.length, 1);
    assert.equal(active.rows[0].target_id, post);
  } finally { await db.close(); }
});

test("story upvote credits blog owner; private profile hidden on leaderboard", async () => {
  const db = await fixture(); try {
    await db.query("select public.ifund_planet_credit_purchase($1,10,'pay-story')", [giver]);
    await as(db, giver);
    const r = await db.query("select * from public.ifund_planet_upvote('story','story-1',4,'key-story-1')");
    assert.equal(Number(r.rows[0].recipient_lifetime), 4);
    await db.exec("reset role");
    await db.query("update public.ifund_profiles set public_profile_enabled=false where id=$1", [creator]);
    const board = await db.query("select * from public.ifund_planet_leaderboard('lifetime','creators')");
    assert.equal(board.rows[0].member_id, null);
    assert.equal(board.rows[0].display_name, "IFund member");
    assert.equal(board.rows[0].handle, null);
  } finally { await db.close(); }
});

const tokenHash = "a".repeat(64);
async function asService(db) { await as(db, null, "service_role"); }
// Full broker flow: begin -> persist order/created -> finalize.
async function buyPlanets(db, member, planets, suffix, providerFee = 79) {
  await asService(db);
  const begin = (await db.query(
    "select public.ifund_planet_purchase_begin($1,$2,$3,'paypal',$4,79) r",
    [member, "planet-req-" + suffix, tokenHash, planets])).rows[0].r;
  await db.query(
    "update public.ifund_planet_purchases set paypal_order_id=$1,status='created' where id=$2",
    ["ORDER-" + suffix, begin.purchase_id]);
  const capturedAt = new Date().toISOString();
  const finalize = () => db.query(
    "select public.ifund_planet_purchase_finalize($1,$2,$3,'MERCHANT-1',$4,$5,$6) r",
    [begin.purchase_id, "ORDER-" + suffix, "CAPTURE-" + suffix,
     capturedAt, begin.custom_id, providerFee]);
  const fin = (await finalize()).rows[0].r;
  return { begin, fin, finalize };
}

test("planet purchase begin/finalize credits once, repeat purchase allowed", async () => {
  const db = await fixture(); try {
    await db.query(
      "insert into ifund_subscription_runtime.premium_checkout_trial_members(member_id) values($1)",
      [giver]);
    await asService(db);
    const ready = (await db.query("select public.ifund_planet_purchase_readiness() r")).rows[0].r;
    assert.equal(ready.enabled, true);
    assert.equal(ready.version, 1);
    assert.equal((await db.query(
      "select public.ifund_planet_purchase_test_eligible($1) e", [giver])).rows[0].e, true);
    assert.equal((await db.query(
      "select public.ifund_planet_purchase_test_eligible($1) e", [creator])).rows[0].e, false);

    const { begin, fin, finalize } = await buyPlanets(db, giver, 25, "buy-0001");
    assert.equal(begin.status, "initiated");
    assert.equal(begin.order_id, null);
    assert.equal(begin.planets, 25);
    assert.equal(begin.amount_cents, 2500);
    assert.equal(begin.processing_fee_cents, 0);
    assert.match(begin.custom_id, /^IFUND-PLANETS-[0-9a-f-]{36}$/);
    assert.equal(fin.status, "captured");
    assert.equal(fin.duplicate, false);
    assert.equal(fin.balance, 25);

    // Duplicate finalize: no re-credit.
    const dup = (await finalize()).rows[0].r;
    assert.equal(dup.duplicate, true);
    assert.equal(dup.balance, 25);

    // Request-key replay returns the same purchase; identity drift conflicts.
    await asService(db);
    const replay = (await db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-buy-0001',$2,'paypal',25,79) r",
      [giver, tokenHash])).rows[0].r;
    assert.equal(replay.purchase_id, begin.purchase_id);
    assert.equal(replay.status, "captured");
    await assert.rejects(db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-buy-0001',$2,'paypal',10,79)",
      [giver, tokenHash]), /identity conflict/);

    // Fee columns: no donor cover, IFund absorbs the whole provider fee.
    const row = (await db.query(
      "select processing_fee_cents,computed_fee_cents,provider_fee_cents,absorbed_fee_cents from public.ifund_planet_purchases where id=$1",
      [begin.purchase_id])).rows[0];
    assert.equal(Number(row.processing_fee_cents), 0);
    assert.equal(Number(row.computed_fee_cents), 79);
    assert.equal(Number(row.provider_fee_cents), 79);
    assert.equal(Number(row.absorbed_fee_cents), 79);

    // Repeat purchase after capture is allowed; a second pending one fences.
    const second = await buyPlanets(db, giver, 5, "buy-0002");
    assert.equal(second.fin.balance, 30);
    await asService(db);
    await db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-buy-0003',$2,'card',5,49)",
      [giver, tokenHash]);
    await assert.rejects(db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-buy-0004',$2,'card',5,49)",
      [giver, tokenHash]), /must be completed or reconciled/);
    await assert.rejects(db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-buy-0005',$2,'card',7,49)",
      [creator, tokenHash]), /invalid checkout request/);
  } finally { await db.close(); }
});

test("refund clawback clamps to balance and records shortfall; zero-clawback reversal", async () => {
  const db = await fixture(); try {
    await buyPlanets(db, giver, 25, "refund-01");
    // Simulate 15 already spent; lifetime counters must not move on clawback.
    await db.exec("reset role");
    await db.query(
      "update public.ifund_planet_wallets set balance=10,lifetime_given=15 where user_id=$1",
      [giver]);
    await asService(db);
    const refund = () => db.query(
      "select public.ifund_planet_purchase_refund('CAPTURE-refund-01','REFUND-0001','MERCHANT-1') r");
    const r = (await refund()).rows[0].r;
    assert.equal(r.status, "refunded");
    assert.equal(r.duplicate, false);
    assert.equal(r.clawback_planets, 10);
    assert.equal(r.clawback_shortfall, 15);
    assert.equal(r.balance, 0);
    const dup = (await refund()).rows[0].r;
    assert.equal(dup.duplicate, true);
    assert.equal(dup.clawback_planets, 10);
    assert.equal(dup.balance, 0);
    await assert.rejects(db.query(
      "select public.ifund_planet_purchase_refund('CAPTURE-refund-01','REFUND-0002','MERCHANT-1')"),
      /refund replay conflicts/);
    await db.exec("reset role");
    const ledger = await db.query(
      "select kind,planets from public.ifund_planet_ledger where provider_ref='REFUND-0001'");
    assert.equal(ledger.rows.length, 1);
    assert.equal(ledger.rows[0].kind, "purchase_refund");
    assert.equal(ledger.rows[0].planets, -10);
    const wallet = (await db.query(
      "select balance,lifetime_given from public.ifund_planet_wallets where user_id=$1",
      [giver])).rows[0];
    assert.equal(wallet.balance, 0);
    assert.equal(Number(wallet.lifetime_given), 15);

    // Zero clawback: everything spent, no ledger row, shortfall recorded.
    await buyPlanets(db, creator, 5, "reverse-1");
    await db.exec("reset role");
    await db.query("update public.ifund_planet_wallets set balance=0 where user_id=$1", [creator]);
    await asService(db);
    const rev = (await db.query(
      "select public.ifund_planet_purchase_reverse('CAPTURE-reverse-1','WH-REVERSAL-0001','MERCHANT-1') r")).rows[0].r;
    assert.equal(rev.status, "reversed");
    assert.equal(rev.clawback_planets, 0);
    assert.equal(rev.clawback_shortfall, 5);
    assert.equal(rev.balance, 0);
    const revDup = (await db.query(
      "select public.ifund_planet_purchase_reverse('CAPTURE-reverse-1','WH-REVERSAL-0001','MERCHANT-1') r")).rows[0].r;
    assert.equal(revDup.duplicate, true);
    await assert.rejects(db.query(
      "select public.ifund_planet_purchase_reverse('CAPTURE-reverse-1','WH-REVERSAL-0002','MERCHANT-1')"),
      /reversal replay conflict/);
    await db.exec("reset role");
    assert.equal((await db.query(
      "select count(*)::int c from public.ifund_planet_ledger where provider_ref='WH-REVERSAL-0001'"))
      .rows[0].c, 0);
  } finally { await db.close(); }
});

test("client roles cannot call purchase RPCs; owner reads only own purchases", async () => {
  const db = await fixture(); try {
    const { begin } = await buyPlanets(db, giver, 10, "client-01");
    await buyPlanets(db, creator, 10, "client-02");
    for (const role of ["authenticated", "anon"]) {
      await as(db, giver, role);
      await assert.rejects(db.query(
        "select public.ifund_planet_purchase_begin($1,'planet-req-client-x',$2,'paypal',5,49)",
        [giver, tokenHash]), /permission denied/);
      await assert.rejects(db.query(
        "select public.ifund_planet_purchase_finalize($1,'ORDER-client-01','CAPTURE-client-01','MERCHANT-1',now(),$2,49)",
        [begin.purchase_id, begin.custom_id]), /permission denied/);
      await assert.rejects(db.query(
        "select public.ifund_planet_purchase_refund('CAPTURE-client-01','REFUND-0009','MERCHANT-1')"),
        /permission denied/);
      await assert.rejects(db.query(
        "select public.ifund_planet_purchase_reverse('CAPTURE-client-01','WH-REVERSAL-0009','MERCHANT-1')"),
        /permission denied/);
      await assert.rejects(db.query("select public.ifund_planet_purchase_readiness()"),
        /permission denied/);
      await assert.rejects(db.query(
        "select public.ifund_planet_purchase_test_eligible($1)", [giver]),
        /permission denied/);
    }
    await as(db, giver);
    const mine = await db.query("select member_id from public.ifund_planet_purchases");
    assert.equal(mine.rows.length, 1);
    assert.equal(mine.rows[0].member_id, giver);
    await assert.rejects(db.query(
      "update public.ifund_planet_purchases set status='captured'"), /permission denied/);
    await as(db, null, "anon");
    await assert.rejects(db.query("select * from public.ifund_planet_purchases"),
      /permission denied/);
  } finally { await db.close(); }
});

test("begin works as service_role with only the auth.users column grant", async () => {
  const db = await fixture(); try {
    // Production shape: no broad auth.users select for service_role...
    const priv = (await db.query(
      `select has_table_privilege('service_role','auth.users','select') broad,
              has_column_privilege('service_role','auth.users','id','select') id_col,
              has_column_privilege('service_role','auth.users','email_confirmed_at','select') conf_col,
              has_column_privilege('service_role','auth.users','is_anonymous','select') anon_col`)).rows[0];
    assert.equal(priv.broad, false);
    assert.equal(priv.id_col, true);
    assert.equal(priv.conf_col, true);
    assert.equal(priv.anon_col, true);
    // ...yet the invoker begin RPC can verify the buyer and open a purchase.
    await asService(db);
    const claim = (await db.query(
      "select public.ifund_planet_purchase_begin($1,'planet-req-grant-01',$2,'paypal',5,64) r",
      [giver, tokenHash])).rows[0].r;
    assert.equal(claim.ok, true);
    assert.equal(claim.status, "initiated");
    assert.equal(claim.amount_cents, 500);
  } finally { await db.close(); }
});
