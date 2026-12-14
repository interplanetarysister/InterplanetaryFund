// Trial entitlement migration (20261213020000) on PGlite: trialing grant,
// first exact sale flips active, cancel/suspend in trial revokes, and a $0
// sale never mints paid entitlement. Synthetic only; no live SQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const A='11111111-1111-4111-8111-111111111111';
const I='33333333-3333-4333-8333-333333333333';
const PLAN='P-6PL39489G7497582WNMPTOAQ';
const mig=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const iso=ms=>new Date(ms).toISOString();
const now=Date.now();
const event=(overrides={})=>({kind:'status',intent_id:I,member_id:A,
  subscription_id:'I-SYNTHETIC0001',plan_id:PLAN,custom_id:'IFUND-synthetic-A',
  merchant_id:'MERCHANT12345',currency:'USD',environment:'live',
  provider_status:'ACTIVE',status_at:iso(now-60000),
  trial_end:iso(now+7*86400000),next_billing_time:iso(now+7*86400000),...overrides});
async function fixture(){
  const db=new PGlite();
  await db.exec(`create schema auth;create role anon;create role authenticated;create role service_role bypassrls;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
   create table auth.users(id uuid primary key);grant usage on schema public,auth to anon,authenticated,service_role;
   grant execute on function auth.uid() to anon,authenticated,service_role;
   insert into auth.users values('${A}');
   create schema ifund_access;
   create table ifund_access.member_entitlements (
     owner_id uuid primary key references auth.users(id) on delete cascade,
     tier text not null check(tier in ('free','basic','outreach','nonprofit','professional','enterprise')),
     status text not null check(status in ('inactive','active','trialing','expired','cancelled')),
     trial_started_at timestamptz,trial_end timestamptz,day_pass_expires_at timestamptz,
     verified_at timestamptz not null,valid_until timestamptz not null,
     provider text not null check(provider in ('paypal','stripe')),
     receipt_id text not null,unique(provider,receipt_id),
     check(valid_until>verified_at),
     check(status<>'trialing' or (trial_started_at is not null and trial_end>trial_started_at)));`);
  await db.exec(mig('20261112150500_ifund_live_paypal_subscriptions.sql'));
  await db.exec(`insert into public.ifund_subscription_intents(id,member_id,tier,interval,amount_cents,currency,paypal_plan_id,custom_id,paypal_subscription_id,created_at)
   values('${I}','${A}','basic','monthly',499,'USD','${PLAN}','IFUND-synthetic-A','I-SYNTHETIC0001','${iso(now-86400000)}');`);
  await db.exec(mig('20261116034738_ifund_atomic_subscription_accounting.sql'));
  await db.exec(mig('20261213020000_ifund_subscription_trial_entitlement.sql'));
  await db.exec(mig('20261213170000_ifund_basic_monthly_plan_replacement.sql'));
  await db.exec(`update ifund_subscription_runtime.control set enabled=true,verified_merchant_id='MERCHANT12345'`);
  return db;
}
async function apply(db,e){return db.transaction(async tx=>{await tx.exec('set local role service_role');
  return (await tx.query('select public.ifund_apply_verified_subscription_event($1::jsonb) as result',
    [JSON.stringify(e)])).rows[0].result;});}
const intent=async db=>(await db.query('select status,trial_end from public.ifund_subscription_intents where id=$1',[I])).rows[0];
const entitlement=async db=>(await db.query('select status,trial_end,valid_until from ifund_access.member_entitlements where owner_id=$1',[A])).rows[0]||null;

test('trial activation grants trialing entitlement; first exact $4.99 sale flips active',async()=>{
  const db=await fixture();try{
    assert.equal((await apply(db,event())).status,'trialing');
    assert.equal((await intent(db)).status,'trialing');
    const ent=await entitlement(db);
    assert.equal(ent.status,'trialing');
    assert.ok(new Date(ent.trial_end)>new Date());
    // Paid-only gates require status='active'; trialing must not satisfy.
    const paid=await db.query(`select count(*)::int as n from ifund_access.member_entitlements
      where owner_id=$1 and status='active' and tier='basic' and provider='paypal'`,[A]);
    assert.equal(paid.rows[0].n,0);
    const sale=event({kind:'payment',resource_id:'SALE1234567',event_id:'WH-SYNTHETIC-0001',
      amount_cents:499,occurred_at:iso(now+7*86400000-3600000),status_at:iso(now+7*86400000-3600000),
      trial_end:null,next_billing_time:null});
    // occurred_at must not be in the future for the RPC; use a past sale time
    // after trial start instead.
    sale.occurred_at=iso(now-30000);sale.status_at=iso(now-30000);
    assert.equal((await apply(db,sale)).status,'active');
    assert.equal((await entitlement(db)).status,'active');
  }finally{await db.close();}
});

test('cancel during trial revokes the trialing entitlement',async()=>{
  const db=await fixture();try{
    await apply(db,event());
    assert.equal((await entitlement(db)).status,'trialing');
    const cancelled=event({provider_status:'CANCELLED',status_at:iso(now-30000),
      trial_end:null,next_billing_time:null});
    assert.equal((await apply(db,cancelled)).status,'canceled');
    assert.equal((await entitlement(db)).status,'cancelled');
  }finally{await db.close();}
});

test('suspend during trial revokes; $0 sale never mints paid entitlement',async()=>{
  const db=await fixture();try{
    await apply(db,event());
    const zero=event({kind:'payment',resource_id:'SALE0000001',event_id:'WH-SYNTHETIC-0009',
      amount_cents:0,occurred_at:iso(now-30000),status_at:iso(now-30000),trial_end:null});
    await assert.rejects(apply(db,zero));
    assert.equal((await intent(db)).status,'trialing');
    assert.equal((await entitlement(db)).status,'trialing');
    const suspended=event({provider_status:'SUSPENDED',status_at:iso(now-20000),
      trial_end:null,next_billing_time:null});
    assert.equal((await apply(db,suspended)).status,'past_due');
    assert.equal((await entitlement(db)).status,'cancelled');
  }finally{await db.close();}
});
