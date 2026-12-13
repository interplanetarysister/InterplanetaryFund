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
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table auth.users(id uuid primary key);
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
