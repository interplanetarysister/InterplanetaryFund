// Payments hardening (owner decisions 2026-12-13/14, enrollment-safety
// revision 2026-12-15): exact plan contract per registered plan (current
// monthly = 1-day $0 trial and stays purchasable; 14-day trial required
// only once the replacement plan ID is configured in env),
// per-plan availability, read-only plans GET hiding legacy tiers, trialing
// entitlement flag, browser-claim reconcile/revoke, payment-failed no-grace,
// and amount-mismatch ack-and-flag. Real Worker source in a vm; PayPal and
// ledger stubbed. No provider calls, no charges, no live state.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./worker.js',import.meta.url),'utf8');
const MONTHLY_ID='P-6PL39489G7497582WNMPTOAQ';
const FLIPPED_ID='P-FLIPPED14DAYPLAN123456';
const ANNUAL_ID='P-77828359FT9590437NMFTFLI';
const regular=(unit,value)=>({tenure_type:'REGULAR',sequence:2,
  frequency:{interval_unit:unit,interval_count:1},total_cycles:0,
  pricing_scheme:{fixed_price:{currency_code:'USD',value}}});
const trialCycle=(value='0.00',days=14)=>({tenure_type:'TRIAL',sequence:1,
  frequency:{interval_unit:'DAY',interval_count:days},total_cycles:1,
  pricing_scheme:{fixed_price:{currency_code:'USD',value}}});
const monthly=(overrides={})=>({id:FLIPPED_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[trialCycle(),regular('MONTH','4.99')],...overrides});
const annual=(overrides={})=>({id:ANNUAL_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[regular('YEAR','49.99')],...overrides});

function harness({monthlyPlan=monthly(),annualPlan=annual(),sale=null,intent=null,subscription=null}={}) {
  const calls=[];
  const context=vm.createContext({Response,Request,URL,TextEncoder,crypto:globalThis.crypto,btoa,atob});
  vm.runInContext(source.replace('export default {','globalThis.__worker = {'),context);
  context.__paypal=async(_env,path,method='GET',body)=>{
    calls.push({path,method,body});
    if(path.startsWith('/v1/billing/plans/'+FLIPPED_ID)||path.startsWith('/v1/billing/plans/'+MONTHLY_ID))return monthlyPlan;
    if(path.startsWith('/v1/billing/plans/'+ANNUAL_ID))return annualPlan;
    if(path.startsWith('/v1/notifications/webhooks/'))
      return {id:'WH-TEST-12345678',url:'https://example.invalid/hook',event_types:[{name:'*'}]};
    if(path.startsWith('/v1/payments/sale/'))return sale;
    if(path.startsWith('/v1/billing/subscriptions/'))return subscription;
    throw Error('Unexpected provider path '+path);
  };
  context.__ledger=async(_env,op,data)=>{
    calls.push({op,data});
    if(op==='subscription_atomic_readiness')
      return {ok:true,enabled:true,version:1,merchant_id:'MERCHANT12345'};
    if(op==='subscription_plan_readiness')return {ok:true};
    if(op==='subscription_lookup'||op==='subscription_get')return {ok:true,intent};
    if(op==='subscription_atomic_event')return {ok:true,status:data.event.trial_end?'trialing':'pending'};
    if(op==='financial_review_intake')return {ok:true,case_id:'case-1'};
    if(op==='subscription_browser_claim_reconciled'||op==='subscription_browser_claim_revoke')
      return {ok:true};
    if(op==='subscription_payment_failed')return {ok:true,status:'past_due'};
    if(op==='subscription_plans')return {ok:true,plans:[
      {tier:'basic',interval:'monthly',amount_cents:499,currency:'USD',active:true,
        verified_at:'2026-12-14T00:00:00Z',webhook_verified_at:'2026-12-14T00:00:00Z',
        paypal_plan_id:FLIPPED_ID,trial_interval_unit:'DAY',trial_interval_count:14,trial_total_cycles:1},
      {tier:'outreach',interval:'monthly',amount_cents:4900,currency:'USD',active:false,
        paypal_plan_id:'P-LEGACY',trial_interval_unit:null},
      {tier:'enterprise',interval:'monthly',amount_cents:19900,currency:'USD',active:false,
        paypal_plan_id:'P-LEGACY2',trial_interval_unit:null}]};
    throw Error('Unexpected ledger op '+op);
  };
  vm.runInContext('paypal=__paypal;signLedger=__ledger;',context);
  const env={IFUND_SUBSCRIPTION_ATOMIC_ENABLED:'true',IFUND_PAYPAL_MODE:'live',
    PAYPAL_WEBHOOK_ID:'WH-TEST-12345678',
    IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID:FLIPPED_ID};
  const fn=name=>vm.runInContext(name,context);
  const contract=fn('basicPlanContract');
  return {calls,env,
    exactMonthly:plan=>contract(plan,{tier:'basic',interval:'monthly',amount_cents:499,plan_id:FLIPPED_ID,trial_days:14}).ready,
    exactAnnual:fn('exactBasicAnnualPlan'),
    contract,registry:fn('subscriptionPlanRegistry'),readiness:fn('subscriptionReadiness'),
    webhook:fn('subscriptionWebhook'),reconcile:fn('reconcileSubscription'),
    plans:fn('subscriptionPlans')};
}

test('exact contract rejects any setup fee and accepts absent or $0 setup fee',()=>{
  const h=harness();
  assert.equal(h.exactMonthly(monthly()),true);
  assert.equal(h.exactMonthly(monthly({payment_preferences:
    {setup_fee:{currency_code:'USD',value:'0.49'}}})),false,'$0.49 setup fee must fail readiness');
  assert.equal(h.exactMonthly(monthly({payment_preferences:
    {setup_fee:{currency_code:'USD',value:'0.00'}}})),true);
  assert.equal(h.exactAnnual(annual({payment_preferences:
    {setup_fee:{currency_code:'USD',value:'0.49'}}})),false);
});

test('monthly contract requires exactly the 14-day $0 trial',()=>{
  const h=harness();
  const withTrial=monthly();
  assert.equal(h.exactMonthly(withTrial),true);
  const contract=h.contract(withTrial,{tier:'basic',interval:'monthly',amount_cents:499,plan_id:FLIPPED_ID,trial_days:14});
  assert.deepEqual({...contract.trial},{interval_unit:'DAY',interval_count:14,total_cycles:1});
  assert.equal(h.exactMonthly(monthly({billing_cycles:[regular('MONTH','4.99')]})),
    false,'monthly without a trial fails closed');
  assert.equal(h.exactMonthly(monthly({billing_cycles:[trialCycle('0.00',1),regular('MONTH','4.99')]})),
    false,'the 1-day trial fails the flipped 14-day contract');
  assert.equal(h.exactMonthly(monthly({billing_cycles:[trialCycle('0.00',7),regular('MONTH','4.99')]})),
    false,'a 7-day trial is not the decided 14 days');
  assert.equal(h.exactMonthly(monthly({billing_cycles:[trialCycle('0.49'),regular('MONTH','4.99')]})),
    false,'nonzero trial price is an upfront charge');
  assert.equal(h.exactMonthly(monthly({billing_cycles:[
    {...trialCycle(),sequence:3},regular('MONTH','4.99')]})),false,'trial must precede regular');
  assert.equal(h.exactAnnual(annual()),true,'annual needs no trial');
  assert.equal(h.exactAnnual(annual({billing_cycles:[trialCycle(),regular('YEAR','49.99')]})),false,
    'annual has no trial in the registered contract');
});

test('exact contract rejects wrong amounts and extra cycles',()=>{
  const h=harness();
  assert.equal(h.exactMonthly(monthly({billing_cycles:[regular('MONTH','5.48')]})),false);
  assert.equal(h.exactMonthly(monthly({billing_cycles:[regular('MONTH','4.99'),regular('MONTH','4.99')]})),false);
  assert.equal(h.exactAnnual(annual({billing_cycles:[regular('YEAR','49.98')]})),false);
  assert.equal(h.exactMonthly(monthly({billing_cycles:[{...regular('MONTH','4.99'),
    frequency:{interval_unit:'MONTH',interval_count:2}}]})),false);
});

test('readiness is per-plan and stamps trial terms only on the write path',async()=>{
  const broken=harness({annualPlan:annual({payment_preferences:
    {setup_fee:{currency_code:'USD',value:'0.49'}}})});
  const read=await broken.readiness(broken.env);
  assert.equal(read.monthly_ready,true);
  assert.equal(read.annual_ready,false);
  assert.equal(read.ready,true,'one broken plan does not kill the other');
  assert.equal(broken.calls.filter(c=>c.op==='subscription_plan_readiness').length,0,
    'read path never writes catalog readiness');
  const written=await broken.readiness(broken.env,{write:true});
  assert.equal(written.monthly_ready,true);
  const stamps=broken.calls.filter(c=>c.op==='subscription_plan_readiness');
  assert.equal(stamps.find(c=>c.data.interval==='monthly').data.plan_ready,true);
  assert.equal(stamps.find(c=>c.data.interval==='annual').data.plan_ready,false,
    'broken plan is stamped not-ready so a stale label cannot sell it');
});

test('trialing flag requires a $0 trial contract, ACTIVE, no payment, future billing',async()=>{
  const intent={id:'11111111-1111-4111-8111-111111111111',member_id:'22222222-2222-4222-8222-222222222222',
    tier:'basic',interval:'monthly',amount_cents:499,paypal_plan_id:FLIPPED_ID,
    custom_id:'IFUND-test',last_payment_at:null};
  const future=new Date(Date.now()+7*86400000).toISOString();
  const subscription={id:'I-ABCDEFGHIJKL',plan_id:FLIPPED_ID,custom_id:'IFUND-test',status:'ACTIVE',
    status_update_time:new Date().toISOString(),billing_info:{next_billing_time:future}};
  const withTrial=harness({intent,subscription});
  const result=await withTrial.reconcile(withTrial.env,'I-ABCDEFGHIJKL');
  assert.equal(result.status,'trialing');
  const event=withTrial.calls.find(c=>c.op==='subscription_atomic_event').data.event;
  assert.equal(event.trial_end,future);
  const wrongTrial=harness({monthlyPlan:monthly({billing_cycles:[trialCycle('0.00',1),regular('MONTH','4.99')]}),
    intent,subscription});
  await wrongTrial.reconcile(wrongTrial.env,'I-ABCDEFGHIJKL');
  assert.equal(wrongTrial.calls.find(c=>c.op==='subscription_atomic_event').data.event.trial_end,null,
    'a non-14-day trial contract grants no trialing entitlement');
});

test('known amount-mismatch sale is acked and flagged, never credited',async()=>{
  const intent={id:'11111111-1111-4111-8111-111111111111',amount_cents:499};
  for(const total of ['0.49','5.48','0.00']){
    const h=harness({intent,sale:{id:'SALE12345678',billing_agreement_id:'I-ABCDEFGHIJKL',
      state:'completed',amount:{currency:'USD',total},payee:{merchant_id:'MERCHANT12345'},
      create_time:new Date().toISOString()}});
    const response=await h.webhook({id:'WH-EVENT-12345678',event_type:'PAYMENT.SALE.COMPLETED',
      resource:{id:'SALE12345678',billing_agreement_id:'I-ABCDEFGHIJKL'}},h.env);
    assert.equal(response.status,200,total);
    const data=await response.json();
    assert.equal(data.flagged,true,total);
    assert.ok(h.calls.some(c=>c.op==='financial_review_intake'),total);
    assert.equal(h.calls.some(c=>c.op==='subscription_atomic_event'),false,
      'mismatch grants no entitlement or ledger credit');
  }
});

test('browser claim reconciles on trialing and revokes on any other outcome',async()=>{
  const intent={id:'11111111-1111-4111-8111-111111111111',member_id:'22222222-2222-4222-8222-222222222222',
    tier:'basic',interval:'monthly',amount_cents:499,paypal_plan_id:FLIPPED_ID,
    custom_id:'IFUND-test',last_payment_at:null,
    browser_claim_at:new Date().toISOString(),browser_claim_reconciled_at:null,
    browser_claim_revoked_at:null};
  const future=new Date(Date.now()+14*86400000).toISOString();
  const active={id:'I-ABCDEFGHIJKL',plan_id:FLIPPED_ID,custom_id:'IFUND-test',status:'ACTIVE',
    status_update_time:new Date().toISOString(),billing_info:{next_billing_time:future}};
  const ok=harness({intent,subscription:active});
  const result=await ok.reconcile(ok.env,'I-ABCDEFGHIJKL');
  assert.equal(result.status,'trialing');
  assert.ok(ok.calls.some(c=>c.op==='subscription_browser_claim_reconciled'));
  assert.equal(ok.calls.some(c=>c.op==='subscription_browser_claim_revoke'),false);
  const pending=harness({intent,subscription:{...active,status:'APPROVAL_PENDING',
    billing_info:{next_billing_time:null}}});
  await pending.reconcile(pending.env,'I-ABCDEFGHIJKL');
  assert.ok(pending.calls.some(c=>c.op==='subscription_browser_claim_revoke'),
    'approval never completed revokes the provisional grant');
});

test('payment-failed webhook ends Premium immediately (no grace)',async()=>{
  const intent={id:'11111111-1111-4111-8111-111111111111',member_id:'22222222-2222-4222-8222-222222222222',
    tier:'basic',interval:'monthly',amount_cents:499,paypal_plan_id:FLIPPED_ID,
    custom_id:'IFUND-test',last_payment_at:null};
  const subscription={id:'I-ABCDEFGHIJKL',plan_id:FLIPPED_ID,custom_id:'IFUND-test',
    status:'ACTIVE',status_update_time:new Date().toISOString(),billing_info:{}};
  const h=harness({intent,subscription});
  const response=await h.webhook({id:'WH-EVENT-12345678',
    event_type:'BILLING.SUBSCRIPTION.PAYMENT.FAILED',
    resource:{id:'I-ABCDEFGHIJKL'}},h.env);
  assert.equal(response.status,200);
  assert.equal((await response.json()).subscription_status,'past_due');
  assert.ok(h.calls.some(c=>c.op==='subscription_payment_failed'));
});

test('catalog hides legacy tiers',async()=>{
  const h=harness();
  const catalog=await h.plans(h.env);
  assert.deepEqual(catalog.plans.map(p=>p.tier),['basic']);
  assert.deepEqual({...catalog.plans[0].trial},
    {interval_unit:'DAY',interval_count:14,total_cycles:1});
});

test('enrollment safety: current 1-day monthly stays purchasable without env flip',async()=>{
  const current=monthly({id:MONTHLY_ID,billing_cycles:[trialCycle('0.00',1),regular('MONTH','4.99')]});
  const h=harness({monthlyPlan:current});
  const env={...h.env}; delete env.IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID;
  const registry=h.registry(env);
  assert.equal(registry[0].plan_id,MONTHLY_ID);
  assert.equal(registry[0].trial_days,1);
  assert.equal(registry.some(p=>p.tier==='unlimited'),false,
    'unregistered Unlimited never enters the registry');
  const read=await h.readiness(env);
  assert.equal(read.monthly_ready,true,'current monthly enrollment stays open');
  assert.equal(read.monthly_trial_days,1);
  assert.equal(read.unlimited_monthly_ready,false);
  // Malformed replacement ID also keeps the current plan purchasable.
  const malformed=await h.readiness({...env,IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID:'not-a-plan'});
  assert.equal(malformed.monthly_ready,true);
});

test('unlimited enrolls only with configured, exact-contract plans',async()=>{
  const UNLIMITED_MONTHLY='P-UNLIMITEDMONTHLY12345';
  const h=harness();
  // Provider stub only knows Premium plans; Unlimited fetch fails -> closed.
  const env={...h.env,IFUND_UNLIMITED_MONTHLY_PLAN_ID:UNLIMITED_MONTHLY};
  const registry=h.registry(env);
  const unlimited=registry.find(p=>p.tier==='unlimited');
  assert.equal(unlimited.amount_cents,999);
  assert.equal(unlimited.trial_days,null);
  const exact={id:UNLIMITED_MONTHLY,status:'ACTIVE',product_id:'subscription-002',
    billing_cycles:[regular('MONTH','9.99')]};
  assert.equal(h.contract(exact,unlimited).ready,true);
  assert.equal(h.contract({...exact,billing_cycles:[trialCycle(),regular('MONTH','9.99')]},unlimited).ready,false,
    'Unlimited has no trial');
  assert.equal(h.contract({...exact,billing_cycles:[regular('MONTH','9.98')]},unlimited).ready,false);
  const read=await h.readiness(env);
  assert.equal(read.unlimited_monthly_ready,false,
    'unverifiable Unlimited plan stays closed');
  assert.equal(read.monthly_ready,true,'Premium unaffected');
});
