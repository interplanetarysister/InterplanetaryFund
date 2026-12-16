// Basic annual reprice ($49.99/yr, owner decision 2026-11-28): the real Worker
// source runs in a vm with only PayPal and the signed ledger stubbed. No
// provider calls, no charges, no live state.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./worker.js',import.meta.url),'utf8');
const MONTHLY_ID='P-FLIPPED14DAYPLAN123456'; // replacement 14-day plan, configured via env
const ANNUAL_ID='P-77828359FT9590437NMFTFLI';
// Monthly contract after the flip (2026-12-14/15): $0 14-day trial, then
// $4.99/mo, registered via IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID.
const plan=(overrides={})=>({id:MONTHLY_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[{tenure_type:'TRIAL',sequence:1,frequency:{interval_unit:'DAY',interval_count:14},total_cycles:1,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'0.00'}}},
    {tenure_type:'REGULAR',sequence:2,frequency:{interval_unit:'MONTH',interval_count:1},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'4.99'}}}],...overrides});
const annualPlan=(overrides={})=>({id:ANNUAL_ID,status:'ACTIVE',product_id:'subscription-002',
  billing_cycles:[{tenure_type:'REGULAR',frequency:{interval_unit:'YEAR',interval_count:1},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'49.99'}}}],...overrides});
const webhook=()=>({id:'WH-ANNUAL-TEST-12345678',url:'https://example.invalid/webhook',
  event_types:[{name:'*'}]});
const catalogRow=(overrides={})=>({tier:'basic',interval:'monthly',amount_cents:499,currency:'USD',
  paypal_plan_id:MONTHLY_ID,active:true,verified_at:'2026-11-22T00:00:00.000Z',webhook_verified_at:'2026-11-22T00:00:00.000Z',...overrides});
const annualRow=(overrides={})=>({tier:'basic',interval:'annual',amount_cents:4999,currency:'USD',
  paypal_plan_id:ANNUAL_ID,active:true,verified_at:'2026-11-28T00:00:00.000Z',webhook_verified_at:'2026-11-28T00:00:00.000Z',...overrides});

function harness({monthly=plan(),annual=annualPlan(),hook=webhook(),catalog=null}={}) {
  const calls=[],creates=[];
  const context=vm.createContext({Response,Request,URL,TextEncoder,crypto:globalThis.crypto,btoa,atob});
  vm.runInContext(source.replace('export default {','globalThis.__worker = {'),context);
  context.__paypal=async(_env,path,method="GET",body)=>{
    calls.push({path,method,body});
    if(path.startsWith('/v1/billing/plans/'+MONTHLY_ID))return monthly;
    if(path.startsWith('/v1/billing/plans/'+ANNUAL_ID))return annual;
    if(path.startsWith('/v1/notifications/webhooks/'))return hook;
    if(path==='/v1/billing/subscriptions'&&method==='POST'){
      creates.push(body);
      return {id:'I-ABCDEFGHIJKL',links:[{rel:'approve',href:'https://www.paypal.com/checkoutnow?token=EC-123'}]};
    }
    throw Error('Unexpected provider path '+path);
  };
  context.__ledger=async(_env,op,data)=>{
    calls.push({op,data});
    if(op==='subscription_atomic_readiness')return {ok:true,enabled:true,version:1,merchant_id:'MERCHANT12345'};
    if(op==='subscription_plan_readiness')return {ok:true};
    if(op==='subscription_plans')return {ok:true,plans:catalog??[catalogRow(),annualRow()]};
    if(op==='subscription_begin')return {ok:true,intent_id:'intent-1',custom_id:'IFUND-test',
      plan_id:data.interval==='annual'?ANNUAL_ID:MONTHLY_ID,
      amount_cents:data.interval==='annual'?4999:499};
    if(op==='subscription_bind')return {ok:true};
    throw Error('Unexpected ledger op '+op);
  };
  vm.runInContext('paypal=__paypal;signLedger=__ledger;',context);
  const env={IFUND_SUBSCRIPTION_ATOMIC_ENABLED:'true',IFUND_PAYPAL_MODE:'live',PAYPAL_WEBHOOK_ID:'WH-ANNUAL-TEST-12345678',IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID:MONTHLY_ID};
  const fn=name=>vm.runInContext(name,context);
  return {calls,creates,env,
    exactAnnual:fn('exactBasicAnnualPlan'),
    exactMonthly:plan=>fn('basicPlanContract')(plan,{tier:'basic',interval:'monthly',amount_cents:499,plan_id:MONTHLY_ID,trial_days:14}).ready,
    plans:fn('subscriptionPlans'),start:fn('startSubscription'),
    async startFor(tier,interval){
      const req=new Request('https://example.invalid/api/payments/subscriptions/start',{method:'POST',
        headers:{'content-type':'application/json',authorization:'Bearer '+'a'.repeat(40)},
        body:JSON.stringify({tier,interval})});
      const response=await fn('startSubscription')(req,env,'https://example.invalid');
      return {status:response.status,data:await response.json()};
    }};
}

test('exactBasicAnnualPlan accepts a YEAR/1/$49.99/ACTIVE plan and rejects anything else',()=>{
  const h=harness();
  assert.equal(h.exactAnnual(annualPlan()),true);
  assert.equal(h.exactAnnual(plan()),false,'monthly plan id must not pass as annual');
  assert.equal(h.exactAnnual(annualPlan({status:'CREATED'})),false);
  assert.equal(h.exactAnnual(annualPlan({billing_cycles:[{tenure_type:'REGULAR',
    frequency:{interval_unit:'MONTH',interval_count:1},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'49.99'}}} ]})),false,'MONTH interval is not annual');
  assert.equal(h.exactAnnual(annualPlan({billing_cycles:[{tenure_type:'REGULAR',
    frequency:{interval_unit:'YEAR',interval_count:2},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'49.99'}}} ]})),false,'two-year cycle is not the annual plan');
  assert.equal(h.exactAnnual(annualPlan({billing_cycles:[{tenure_type:'REGULAR',
    frequency:{interval_unit:'YEAR',interval_count:1},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'115.00'}}} ]})),false,'old $115 price is rejected');
  assert.equal(h.exactAnnual(annualPlan({billing_cycles:[{tenure_type:'REGULAR',
    frequency:{interval_unit:'YEAR',interval_count:1},total_cycles:0,
    pricing_scheme:{fixed_price:{currency_code:'USD',value:'4.99'}}} ]})),false,'monthly price is rejected');
  assert.equal(h.exactAnnual(annualPlan({product_id:'short'})),false);
  assert.equal(h.exactAnnual(null),false);
  assert.equal(h.exactMonthly(annualPlan()),false,'annual plan must not pass as monthly');
  assert.equal(h.exactMonthly(plan()),true,'monthly exact check accepts the 14-day trial contract');
});

test('subscriptionPlans marks annual available only on an exact catalog match',async()=>{
  const h=harness();
  const result=await h.plans(h.env);
  assert.equal(result.ok,true);
  const monthly=result.plans.find(p=>p.interval==='monthly');
  const annual=result.plans.find(p=>p.interval==='annual');
  assert.equal(monthly.available,true);
  assert.equal(annual.available,true);
  assert.equal(annual.amount_cents,4999);
  // GET /subscriptions/plans is read-only: cached catalog readiness only,
  // no catalog writes and no PayPal calls.
  assert.equal(h.calls.filter(c=>c.op==='subscription_plan_readiness').length,0);
  assert.equal(h.calls.filter(c=>c.path).length,0,'plans GET must not call PayPal');
  assert.equal(result.readiness.cached,true);
});

test('subscriptionPlans keeps annual unavailable when the catalog row does not match',async()=>{
  // A staged-but-unverified annual row must never take monthly enrollment
  // down with it: availability is per-row, and provider readiness is about
  // the live PayPal plans, not the catalog active flag.
  for(const [name,catalog] of [
    ['staged but unverified annual row',[catalogRow(),annualRow({active:false,verified_at:null})]],
    ['annual row still at the old $115 price',[catalogRow(),annualRow({amount_cents:11500})]],
    ['annual row with no provider plan',[catalogRow(),annualRow({paypal_plan_id:null})]],
    ['annual row pointing at the monthly plan',[catalogRow(),annualRow({paypal_plan_id:MONTHLY_ID})]],
  ]){
    const h=harness({catalog});
    const result=await h.plans(h.env);
    assert.equal(result.plans.find(p=>p.interval==='annual').available,false,name);
    assert.equal(result.plans.find(p=>p.interval==='monthly').available,true,name+': monthly stays purchasable');
  }
  const h=harness({catalog:[catalogRow(),annualRow(),{tier:'outreach',interval:'monthly',amount_cents:4900,currency:'USD',paypal_plan_id:'P-OUTREACH12345678901234',active:true,verified_at:'2026-11-22T00:00:00.000Z'}]});
  const result=await h.plans(h.env);
  assert.equal(result.plans.find(p=>p.tier==='outreach'),undefined,
    'legacy tiers are hidden from the catalog (owner decision 2026-12-14)');
});

test('availability is per-plan: a broken annual plan does not kill monthly',async()=>{
  // Cached catalog: annual row unverified, monthly verified.
  const h=harness({catalog:[catalogRow(),annualRow({active:false,verified_at:null,webhook_verified_at:null})]});
  const result=await h.plans(h.env);
  assert.equal(result.plans.find(p=>p.interval==='annual').available,false);
  assert.equal(result.plans.find(p=>p.interval==='monthly').available,true);
  assert.equal(result.readiness.ready,true);
  assert.equal(result.readiness.monthly_ready,true);
  assert.equal(result.readiness.annual_ready,false);
});

test('startSubscription accepts basic monthly and basic annual and rejects everything else',async()=>{
  const h=harness();
  const monthly=await h.startFor('basic','monthly');
  assert.equal(monthly.status,200);
  assert.equal(monthly.data.subscription_id,'I-ABCDEFGHIJKL');
  assert.equal(h.creates[0].plan_id,MONTHLY_ID);
  const annual=await h.startFor('basic','annual');
  assert.equal(annual.status,200);
  assert.equal(annual.data.subscription_id,'I-ABCDEFGHIJKL');
  assert.equal(h.creates[1].plan_id,ANNUAL_ID);
  for(const [tier,interval] of [['outreach','monthly'],['basic','quarterly'],['professional','annual'],['basic','weekly']]){
    const rejected=await h.startFor(tier,interval);
    assert.equal(rejected.status,409,tier+'/'+interval);
    assert.equal(rejected.data.error,'subscription_plan_unavailable');
  }
  assert.equal(h.creates.length,2,'rejected plans never reach PayPal');
});

test('startSubscription fails closed per-plan when the annual provider plan is not ready',async()=>{
  const h=harness({annual:annualPlan({status:'CREATED'})});
  const result=await h.startFor('basic','annual');
  assert.equal(result.status,503);
  assert.equal(result.data.error,'subscription_billing_not_ready');
  const monthly=await h.startFor('basic','monthly');
  assert.equal(monthly.status,200,'monthly enrolls while annual is broken');
  assert.equal(h.creates.length,1);
  assert.equal(h.creates[0].plan_id,MONTHLY_ID);
  // The explicit start path stamps catalog readiness (the GET path does not).
  const stamps=h.calls.filter(c=>c.op==='subscription_plan_readiness');
  assert.ok(stamps.some(c=>c.data.interval==='monthly'&&c.data.plan_ready===true));
});
