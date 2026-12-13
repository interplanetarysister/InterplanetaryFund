// Payments hardening (owner decisions 2026-12-13): exact plan contract
// (trial any user, no setup fee, no upfront charge), per-plan availability,
// read-only plans GET, trialing entitlement flag, and amount-mismatch
// ack-and-flag. Real Worker source in a vm; PayPal and ledger stubbed.
// No provider calls, no charges, no live state.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./worker.js',import.meta.url),'utf8');
const MONTHLY_ID='P-8RG59105D5286480MNMBOKJA';
const ANNUAL_ID='P-77828359FT9590437NMFTFLI';
const regular=(unit,value)=>({tenure_type:'REGULAR',sequence:2,
  frequency:{interval_unit:unit,interval_count:1},total_cycles:0,
  pricing_scheme:{fixed_price:{currency_code:'USD',value}}});
const trialCycle=(value='0.00')=>({tenure_type:'TRIAL',sequence:1,
  frequency:{interval_unit:'DAY',interval_count:7},total_cycles:1,
  pricing_scheme:{fixed_price:{currency_code:'USD',value}}});
const monthly=(overrides={})=>({id:MONTHLY_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[regular('MONTH','4.99')],...overrides});
const annual=(overrides={})=>({id:ANNUAL_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[regular('YEAR','49.99')],...overrides});

function harness({monthlyPlan=monthly(),annualPlan=annual(),sale=null,intent=null,subscription=null}={}) {
  const calls=[];
  const context=vm.createContext({Response,Request,URL,TextEncoder,crypto:globalThis.crypto,btoa,atob});
  vm.runInContext(source.replace('export default {','globalThis.__worker = {'),context);
  context.__paypal=async(_env,path,method='GET',body)=>{
    calls.push({path,method,body});
    if(path.startsWith('/v1/billing/plans/'+MONTHLY_ID))return monthlyPlan;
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
    throw Error('Unexpected ledger op '+op);
  };
  vm.runInContext('paypal=__paypal;signLedger=__ledger;',context);
  const env={IFUND_SUBSCRIPTION_ATOMIC_ENABLED:'true',IFUND_PAYPAL_MODE:'live',
    PAYPAL_WEBHOOK_ID:'WH-TEST-12345678'};
  const fn=name=>vm.runInContext(name,context);
  return {calls,env,exactMonthly:fn('exactBasicPlan'),exactAnnual:fn('exactBasicAnnualPlan'),
    contract:fn('basicPlanContract'),readiness:fn('subscriptionReadiness'),
    webhook:fn('subscriptionWebhook'),reconcile:fn('reconcileSubscription')};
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

test('exact contract accepts a $0 trial cycle and records its duration',()=>{
  const h=harness();
  const withTrial=monthly({billing_cycles:[trialCycle(),regular('MONTH','4.99')]});
  assert.equal(h.exactMonthly(withTrial),true);
  const contract=h.contract(withTrial,{tier:'basic',interval:'monthly',amount_cents:499,plan_id:MONTHLY_ID});
  assert.deepEqual({...contract.trial},{interval_unit:'DAY',interval_count:7,total_cycles:1});
  assert.equal(h.exactMonthly(monthly({billing_cycles:[trialCycle('0.49'),regular('MONTH','4.99')]})),
    false,'nonzero trial price is an upfront charge');
  assert.equal(h.exactMonthly(monthly({billing_cycles:[
    {...trialCycle(),sequence:3},regular('MONTH','4.99')]})),false,'trial must precede regular');
  assert.equal(h.exactAnnual(annual({billing_cycles:[trialCycle(),regular('YEAR','49.99')]})),true,
    'annual $0 trial is allowed');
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
    tier:'basic',interval:'monthly',amount_cents:499,paypal_plan_id:MONTHLY_ID,
    custom_id:'IFUND-test',last_payment_at:null};
  const future=new Date(Date.now()+7*86400000).toISOString();
  const subscription={id:'I-ABCDEFGHIJKL',plan_id:MONTHLY_ID,custom_id:'IFUND-test',status:'ACTIVE',
    status_update_time:new Date().toISOString(),billing_info:{next_billing_time:future}};
  const withTrial=harness({monthlyPlan:monthly({billing_cycles:[trialCycle(),regular('MONTH','4.99')]}),
    intent,subscription});
  const result=await withTrial.reconcile(withTrial.env,'I-ABCDEFGHIJKL');
  assert.equal(result.status,'trialing');
  const event=withTrial.calls.find(c=>c.op==='subscription_atomic_event').data.event;
  assert.equal(event.trial_end,future);
  const noTrial=harness({intent,subscription});
  await noTrial.reconcile(noTrial.env,'I-ABCDEFGHIJKL');
  assert.equal(noTrial.calls.find(c=>c.op==='subscription_atomic_event').data.event.trial_end,null,
    'no trial cycle on the plan means no trialing entitlement');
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
