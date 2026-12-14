// Synthetic read-only proof harness for the donor-covers-PayPal-fee build.
// Never calls PayPal or moves funds.
// Run: node --test workers/ifund-payments/donor-processing-fee.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const code=readFileSync(new URL("./worker.js",import.meta.url),"utf8");
const ORDER="ORDER12345678",CAPTURE="CAPTURE12345678";
const CAMPAIGN="33333333-3333-4333-8333-333333333333";
const DONATION="44444444-4444-4444-8444-444444444444";
const SUPPORT="11111111-1111-4111-8111-111111111111";
const PURCHASE="22222222-2222-4222-8222-222222222222";
const CUSTOM_PLATFORM="IFUND-PLATFORM-55555555-5555-4555-8555-555555555555";
const CUSTOM_PREMIUM="IFUND-PREMIUM-66666666-6666-4666-8666-666666666666";
const TOKEN="a".repeat(64);
const TOKEN_HASH=createHash("sha256").update(TOKEN).digest("hex");
const ORIGIN="https://interplanetaryfund.com";

// Fee schedule: 2.89% + $0.29 (dashboard-evidenced 2026-12-13: $5.50 card
// donation, $0.45 fee; configured via env). fee(base)=round(base*.0289)+29.
const campaignOrder=(feeValue="0.61",breakdown=true)=>({id:ORDER,status:"COMPLETED",purchase_units:[{
  reference_id:CAMPAIGN,custom_id:["ifund",CAMPAIGN,1000,100,61,"paypal"].join("|"),
  amount:{currency_code:"USD",value:"11.61"},
  payments:{captures:[{id:CAPTURE,status:"COMPLETED",
    amount:{currency_code:"USD",value:"11.61"},create_time:new Date(Date.now()-10000).toISOString(),
    ...(breakdown?{seller_receivable_breakdown:{gross_amount:{currency_code:"USD",value:"11.61"},
      paypal_fee:{currency_code:"USD",value:feeValue},
      net_amount:{currency_code:"USD",value:"11.00"}}}:{})}]}
}]});
const campaignIntent=()=>({campaign_id:CAMPAIGN,gift_cents:1000,
  optional_support_cents:100,total_cents:1161,processing_fee_cents:61,computed_fee_cents:61,
  environment:"live",status:"created",checkout_token_hash:TOKEN_HASH,
  payment_channel:"paypal",paypal_capture_id:null});
const platformOrder=()=>({id:ORDER,status:"COMPLETED",purchase_units:[{
  reference_id:"ifund-platform-support",custom_id:CUSTOM_PLATFORM,
  amount:{currency_code:"USD",value:"26.01"},
  payments:{captures:[{id:CAPTURE,status:"COMPLETED",
    amount:{currency_code:"USD",value:"26.01"},create_time:new Date(Date.now()-10000).toISOString(),
    seller_receivable_breakdown:{gross_amount:{currency_code:"USD",value:"26.01"},
      paypal_fee:{currency_code:"USD",value:"1.01"},
      net_amount:{currency_code:"USD",value:"25.00"}}}]}
}]});
const platformIntent=()=>({support_id:SUPPORT,custom_id:CUSTOM_PLATFORM,amount_cents:2500,
  total_cents:2601,processing_fee_cents:101,computed_fee_cents:101,currency:"USD",environment:"live",status:"created",
  checkout_token_hash:TOKEN_HASH,payment_channel:"paypal",paypal_capture_id:null});
const premiumOrder=(amount="5.42")=>({id:ORDER,status:"COMPLETED",purchase_units:[{
  reference_id:"ifund-premium-one-time",custom_id:CUSTOM_PREMIUM,
  payee:{merchant_id:"MERCHANT12345"},
  amount:{currency_code:"USD",value:amount},
  payments:{captures:[{id:CAPTURE,status:"COMPLETED",
    amount:{currency_code:"USD",value:amount},create_time:new Date(Date.now()-10000).toISOString(),
    seller_receivable_breakdown:{gross_amount:{currency_code:"USD",value:amount},
      paypal_fee:{currency_code:"USD",value:"0.43"},
      net_amount:{currency_code:"USD",value:"4.99"}}}]}
}]});
const premiumPurchase=()=>({id:PURCHASE,member_id:"77777777-7777-4777-8777-777777777777",
  status:"created",paypal_order_id:ORDER,custom_id:CUSTOM_PREMIUM,
  amount_cents:499,processing_fee_cents:43,computed_fee_cents:43,currency:"USD",environment:"live"});

function harness(options={}) {
  const requests=[],writes=[];
  const state={
    order:options.order||campaignOrder(),
    begin:options.begin||{ok:true,status:"initiated",order_id:null},
    intent:options.intent===undefined?campaignIntent():options.intent,
    platformIntent:options.platformIntent===undefined?platformIntent():options.platformIntent,
    platformBegin:options.platformBegin||{ok:true,support_id:SUPPORT,custom_id:CUSTOM_PLATFORM,status:"initiated",order_id:null},
    premiumPurchase:options.premiumPurchase===undefined?premiumPurchase():options.premiumPurchase,
    premiumBegin:options.premiumBegin||{purchase_id:PURCHASE,custom_id:CUSTOM_PREMIUM,status:"initiated"},
  };
  const context=vm.createContext({
    Response,Request,URL,TextEncoder,TextDecoder,crypto:globalThis.crypto,
    btoa,atob,Date,console
  });
  vm.runInContext(code.replace("export default {","globalThis.__worker = {"),context);
  context.__paypal=async(_env,path,method="GET",body,requestId)=>{
    requests.push({path,method,body,requestId});
    if(method==="GET"&&path.startsWith("/v1/notifications/webhooks/"))
      return {id:"WH-12345678",url:"https://example.invalid/webhook",
        event_types:[{name:"PAYMENT.CAPTURE.COMPLETED"},{name:"PAYMENT.CAPTURE.REFUNDED"},{name:"PAYMENT.CAPTURE.REVERSED"}]};
    if(method==="GET"&&path.startsWith("/v2/checkout/orders/"))return state.order;
    if(method==="POST"&&path==="/v2/checkout/orders")return {id:ORDER,status:"CREATED"};
    if(method==="POST"&&path.endsWith("/capture"))return {id:ORDER,status:"COMPLETED"};
    throw new Error("Provider call not stubbed: "+method+" "+path);
  };
  context.__ledger=async(_env,op,payload)=>{
    writes.push({op,payload});
    if(op==="begin")return state.begin;
    if(op==="bind")return {ok:true};
    if(op==="get")return {ok:true,intent:state.intent};
    if(op==="finalize")return {ok:true,donation_id:DONATION};
    if(op==="event")return {ok:true,recorded:true};
    if(op==="platform_support_begin")return state.platformBegin;
    if(op==="platform_support_bind")return {ok:true};
    if(op==="platform_support_get")return {ok:true,intent:state.platformIntent};
    if(op==="platform_support_finalize")
      return {ok:true,support_id:SUPPORT,status:"captured",duplicate:false};
    if(op==="premium_one_time_readiness")return {ok:true,enabled:true,version:1};
    if(op==="premium_one_time_begin")return state.premiumBegin;
    if(op==="premium_one_time_bind")return {ok:true};
    throw new Error("Unexpected broker op "+op);
  };
  context.__atomic=async()=>({ready:true,merchant_id:"MERCHANT12345"});
  vm.runInContext("paypal=__paypal;signLedger=__ledger;subscriptionAtomicReadiness=__atomic;",context);
  return {fn:name=>vm.runInContext(name,context),worker:context.__worker,requests,writes,state};
}

test("fee math matches the evidenced 2.89% + $0.29 schedule in integer cents",()=>{
  const h=harness();
  const fee=h.fn("paypalFeeCents");
  assert.equal(fee({},100),32,"$1.00 -> 32c");
  assert.equal(fee({},550),45,"$5.50 -> 45c (dashboard sample 2026-11-25)");
  assert.equal(fee({},1100),61,"$10 gift + $1 support -> 61c");
  assert.equal(fee({},499),43,"Premium $4.99 -> 43c");
  assert.equal(fee({},2500),101,"$25.00 -> 101c");
  assert.equal(fee({},100000000),2890029,"$1,000,000 maximum stays exact");
  assert.equal(fee({},333),39,"$3.33 rounds to the cent");
  const quote=h.fn("quote");
  assert.equal(quote({},1000,100),1161);
  assert.equal(quote({},100,0),132);
  assert.equal(quote({},499,0),542);
  // The cover is donor-chosen: absent it defaults to the full computed fee.
  assert.equal(quote({},1000,100,0),1100,"cover $0 -> gift + support only");
  assert.equal(quote({},1000,100,30),1130,"partial cover");
  assert.equal(quote({},1000,100,61),1161,"full cover");
  assert.throws(()=>quote({},1000,100,62),/invalid_processing_fee_cover/,"above the computed fee");
  assert.throws(()=>quote({},1000,100,-1),/invalid_processing_fee_cover/,"negative cover");
  assert.throws(()=>quote({},1000,100,41.5),/invalid_processing_fee_cover/,"fractional cover");
  assert.throws(()=>quote({},1000,100,"61"),/invalid_processing_fee_cover/,"string cover");
});

test("fee schedule is env-configured and an invalid configuration fails closed",()=>{
  const h=harness();
  const fee=h.fn("paypalFeeCents");
  assert.equal(fee({IFUND_PAYPAL_FEE_PCT:"1.5",IFUND_PAYPAL_FEE_FIXED_CENTS:"30"},10000),180);
  for(const env of [
    {IFUND_PAYPAL_FEE_PCT:"abc"},
    {IFUND_PAYPAL_FEE_PCT:"0"},
    {IFUND_PAYPAL_FEE_PCT:"101"},
    {IFUND_PAYPAL_FEE_PCT:"-1"},
    {IFUND_PAYPAL_FEE_FIXED_CENTS:"-1"},
    {IFUND_PAYPAL_FEE_FIXED_CENTS:"49.5"},
    {IFUND_PAYPAL_FEE_FIXED_CENTS:"10001"},
  ])assert.throws(()=>fee(env,1000),/paypal_fee_config_invalid/);
});

test("config endpoint publishes the server fee schedule for checkout display",async()=>{
  const h=harness();
  const response=await h.worker.fetch(new Request(ORIGIN+"/api/payments/config",{
    headers:{origin:ORIGIN}}),
    {IFUND_PAYMENTS_ENABLED:"true",IFUND_PAYPAL_MODE:"live",
     IFUND_ALLOWED_ORIGINS:ORIGIN,PAYPAL_CLIENT_ID:"synthetic-client"});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.client_id,"synthetic-client");
  assert.deepEqual(body.processing_fee,{percent:2.89,fixed_cents:29});
  const bad=await h.worker.fetch(new Request(ORIGIN+"/api/payments/config",{
    headers:{origin:ORIGIN}}),
    {IFUND_PAYMENTS_ENABLED:"true",IFUND_PAYPAL_MODE:"live",
     IFUND_ALLOWED_ORIGINS:ORIGIN,PAYPAL_CLIENT_ID:"synthetic-client",
     IFUND_PAYPAL_FEE_PCT:"not-a-rate"});
  assert.equal(bad.status,503);
  assert.equal((await bad.json()).error,"paypal_config_unavailable");
});

test("campaign create carries the cover in the ledger intent, the PayPal order, and the response",async()=>{
  const h=harness();
  const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,cover_tip_cents:61,
      payment_channel:"paypal",request_key:"donor-fee-test-0001",checkout_token:TOKEN})});
  const response=await h.fn("createOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,1161);
  assert.equal(body.fee_cents,61);
  assert.equal(body.cover_tip_cents,61);
  assert.equal(body.gift_cents,1000);
  assert.equal(body.optional_support_cents,100);
  assert.deepEqual(h.writes.map(x=>x.op),["begin","bind"]);
  assert.equal(h.writes[0].payload.total_cents,1161);
  assert.equal(h.writes[0].payload.processing_fee_cents,61);
  assert.equal(h.writes[0].payload.computed_fee_cents,61);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  assert.ok(orderCall);
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.custom_id,["ifund",CAMPAIGN,1000,100,61,"paypal"].join("|"));
  assert.equal(unit.amount.value,"11.61");
  assert.equal(unit.amount.breakdown.item_total.value,"11.61");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["IFund campaign gift","10.00"],
    ["Optional IFund support","1.00"],
    ["PayPal fees & handling","0.61"],
  ]);
});

test("campaign create without a cover defaults to the full computed fee",async()=>{
  const h=harness();
  const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,
      payment_channel:"paypal",request_key:"donor-fee-test-0004",checkout_token:TOKEN})});
  const response=await h.fn("createOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,1161);
  assert.equal(body.fee_cents,61);
  assert.equal(body.cover_tip_cents,61);
  assert.equal(h.writes[0].payload.processing_fee_cents,61);
  assert.equal(h.writes[0].payload.computed_fee_cents,61);
});

test("campaign create with a $0 cover charges gift + support only and omits the fee line",async()=>{
  const h=harness();
  const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,cover_tip_cents:0,
      payment_channel:"paypal",request_key:"donor-fee-test-0002",checkout_token:TOKEN})});
  const response=await h.fn("createOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,1100);
  assert.equal(body.fee_cents,0);
  assert.equal(body.cover_tip_cents,0);
  assert.equal(h.writes[0].payload.total_cents,1100);
  assert.equal(h.writes[0].payload.processing_fee_cents,0);
  assert.equal(h.writes[0].payload.computed_fee_cents,61);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.custom_id,["ifund",CAMPAIGN,1000,100,0,"paypal"].join("|"));
  assert.equal(unit.amount.value,"11.00");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["IFund campaign gift","10.00"],
    ["Optional IFund support","1.00"],
  ]);
});

test("campaign create with a partial cover charges gift + support + the chosen cover",async()=>{
  const h=harness();
  const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,cover_tip_cents:30,
      payment_channel:"paypal",request_key:"donor-fee-test-0005",checkout_token:TOKEN})});
  const response=await h.fn("createOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,1130);
  assert.equal(body.fee_cents,30);
  assert.equal(body.cover_tip_cents,30);
  assert.equal(h.writes[0].payload.processing_fee_cents,30);
  assert.equal(h.writes[0].payload.computed_fee_cents,61);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.custom_id,["ifund",CAMPAIGN,1000,100,30,"paypal"].join("|"));
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["IFund campaign gift","10.00"],
    ["Optional IFund support","1.00"],
    ["PayPal fees & handling","0.30"],
  ]);
});

test("campaign create rejects a cover above the computed fee, a negative cover, and a fractional cover",async()=>{
  for(const cover of [62,-1,30.5,"61"]){
    const h=harness();
    const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,cover_tip_cents:cover,
        payment_channel:"paypal",request_key:"donor-fee-test-0003",checkout_token:TOKEN})});
    const response=await h.fn("createOrder")(request,{});
    assert.equal(response.status,400);
    assert.equal((await response.json()).error,"invalid_donation_request");
    assert.equal(h.requests.length,0);
    assert.equal(h.writes.length,0);
  }
});

test("campaign retry with the same request key returns the fee-inclusive order without a second PayPal order",async()=>{
  const h=harness({begin:{ok:true,status:"created",order_id:ORDER}});
  const request=new Request(ORIGIN+"/api/payments/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({campaign_id:CAMPAIGN,gift_cents:1000,optional_support_cents:100,cover_tip_cents:61,
      payment_channel:"paypal",request_key:"donor-fee-test-0001",checkout_token:TOKEN})});
  const response=await h.fn("createOrder")(request,{});
  assert.equal(response.status,200);
  const retryBody=await response.json();
  assert.equal(retryBody.amount_cents,1161);
  assert.equal(retryBody.fee_cents,61);
  assert.equal(retryBody.cover_tip_cents,61);
  assert.equal(h.requests.length,0);
  assert.deepEqual(h.writes.map(x=>x.op),["begin"]);
});

test("campaign capture records the actual PayPal fee for reconciliation",async()=>{
  // PayPal took 90c while the donor covered 61c (the full computed fee):
  // the worker passes the actual fee to the ledger, which absorbs the 29c
  // estimate-vs-actual excess — the campaign still receives the full gift.
  const h=harness({order:campaignOrder("0.90")});
  const request=new Request(ORIGIN+"/api/payments/capture-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({order_id:ORDER,checkout_token:TOKEN})});
  const response=await h.fn("captureOrder")(request,{});
  assert.equal(response.status,200);
  assert.equal((await response.json()).status,"captured");
  const finalize=h.writes.find(x=>x.op==="finalize");
  assert.ok(finalize);
  assert.equal(finalize.payload.captured_cents,1161);
  assert.equal(finalize.payload.provider_fee_cents,90);
});

test("campaign capture without a provider fee breakdown records a null actual fee",async()=>{
  const h=harness({order:campaignOrder("0.61",false)});
  const request=new Request(ORIGIN+"/api/payments/capture-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({order_id:ORDER,checkout_token:TOKEN})});
  const response=await h.fn("captureOrder")(request,{});
  assert.equal(response.status,200);
  const finalize=h.writes.find(x=>x.op==="finalize");
  assert.equal(finalize.payload.provider_fee_cents,null);
});

test("campaign capture fails closed when the intent has no stored processing fee",async()=>{
  const intent=campaignIntent();delete intent.processing_fee_cents;
  const h=harness({intent});
  const request=new Request(ORIGIN+"/api/payments/capture-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({order_id:ORDER,checkout_token:TOKEN})});
  await assert.rejects(h.fn("captureOrder")(request,{}));
  assert.equal(h.writes.filter(x=>x.op==="finalize").length,0);
});

test("platform support create carries the cover in the ledger intent, the PayPal order, and the response",async()=>{
  const h=harness({order:platformOrder()});
  const request=new Request(ORIGIN+"/api/payments/platform-support/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({amount_cents:2500,cover_tip_cents:101,payment_channel:"card",
      request_key:"donor-fee-platform-0001",checkout_token:TOKEN})});
  const response=await h.fn("createPlatformSupportOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,2601);
  assert.equal(body.fee_cents,101);
  assert.equal(body.cover_tip_cents,101);
  assert.equal(body.support_cents,2500);
  assert.equal(h.writes[0].payload.total_cents,2601);
  assert.equal(h.writes[0].payload.processing_fee_cents,101);
  assert.equal(h.writes[0].payload.computed_fee_cents,101);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.amount.value,"26.01");
  assert.equal(unit.amount.breakdown.item_total.value,"26.01");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["IFund platform support","25.00"],
    ["PayPal fees & handling","1.01"],
  ]);
});

test("platform support create with a $0 cover charges the amount only and omits the fee line",async()=>{
  const h=harness({order:platformOrder()});
  const request=new Request(ORIGIN+"/api/payments/platform-support/create-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({amount_cents:2500,cover_tip_cents:0,payment_channel:"card",
      request_key:"donor-fee-platform-0002",checkout_token:TOKEN})});
  const response=await h.fn("createPlatformSupportOrder")(request,{});
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,2500);
  assert.equal(body.fee_cents,0);
  assert.equal(body.cover_tip_cents,0);
  assert.equal(h.writes[0].payload.processing_fee_cents,0);
  assert.equal(h.writes[0].payload.computed_fee_cents,101);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.amount.value,"25.00");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["IFund platform support","25.00"],
  ]);
});

test("platform support create rejects a cover above the computed fee and a negative cover",async()=>{
  for(const cover of [125,-1]){
    const h=harness({order:platformOrder()});
    const request=new Request(ORIGIN+"/api/payments/platform-support/create-order",{method:"POST",
      headers:{"content-type":"application/json"},
      body:JSON.stringify({amount_cents:2500,cover_tip_cents:cover,payment_channel:"card",
        request_key:"donor-fee-platform-0003",checkout_token:TOKEN})});
    const response=await h.fn("createPlatformSupportOrder")(request,{});
    assert.equal(response.status,400);
    assert.equal((await response.json()).error,"invalid_platform_support_request");
    assert.equal(h.requests.length,0);
    assert.equal(h.writes.length,0);
  }
});

test("platform support capture verifies the fee-inclusive total and records the actual fee",async()=>{
  const h=harness({order:platformOrder()});
  const request=new Request(ORIGIN+"/api/payments/platform-support/capture-order",{method:"POST",
    headers:{"content-type":"application/json"},
    body:JSON.stringify({order_id:ORDER,checkout_token:TOKEN})});
  const response=await h.fn("capturePlatformSupportOrder")(request,{});
  assert.equal(response.status,200);
  assert.equal((await response.json()).status,"captured");
  const finalize=h.writes.find(x=>x.op==="platform_support_finalize");
  assert.equal(finalize.payload.provider_fee_cents,101);
});

test("premium capture verifies the fee-inclusive $5.42 receipt and rejects a price-only $4.99 order",async()=>{
  // The member covered the full computed fee (43c); a $4.99 order is
  // price-only and cannot activate Premium under this purchase.
  const h=harness({order:premiumOrder("5.42")});
  const proof=await h.fn("verifyPremiumOneTimeCapture")({},ORDER,premiumPurchase());
  assert.equal(proof.paypal_capture_id,CAPTURE);
  assert.equal(proof.provider_fee_cents,43);
  const priceOnly=harness({order:premiumOrder("4.99")});
  await assert.rejects(priceOnly.fn("verifyPremiumOneTimeCapture")({},ORDER,premiumPurchase()));
  const noFee=harness({order:premiumOrder("5.42")});
  const purchase=premiumPurchase();delete purchase.processing_fee_cents;
  await assert.rejects(noFee.fn("verifyPremiumOneTimeCapture")({},ORDER,purchase));
});

const PREMIUM_ENV={IFUND_PREMIUM_ONE_TIME_ENABLED:"true",IFUND_PAYMENTS_ENABLED:"true",
  IFUND_PAYPAL_MODE:"live",PAYPAL_WEBHOOK_ID:"WH-12345678"};
const premiumCreateRequest=(cover)=>new Request(ORIGIN+"/api/payments/premium-one-time/create-order",{method:"POST",
  headers:{"content-type":"application/json","authorization":"Bearer "+"x".repeat(45)},
  body:JSON.stringify({request_key:"donor-fee-premium-0001",checkout_token:TOKEN,
    payment_channel:"paypal",amount_cents:499,cover_tip_cents:cover,currency:"USD"})});

test("premium create carries the cover in the ledger intent, the PayPal order, and the response",async()=>{
  const h=harness();
  const response=await h.fn("startPremiumOneTime")(premiumCreateRequest(43),PREMIUM_ENV);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,542);
  assert.equal(body.fee_cents,43);
  assert.equal(body.cover_tip_cents,43);
  assert.equal(body.price_cents,499);
  const begin=h.writes.find(x=>x.op==="premium_one_time_begin");
  assert.ok(begin);
  assert.equal(begin.payload.processing_fee_cents,43);
  assert.equal(begin.payload.computed_fee_cents,43);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  assert.ok(orderCall);
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.amount.value,"5.42");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["Interplanetary Fund Premium — one month","4.99"],
    ["PayPal fees & handling","0.43"],
  ]);
});

test("premium create with a $0 cover charges $4.99 only and omits the fee line",async()=>{
  const h=harness();
  const response=await h.fn("startPremiumOneTime")(premiumCreateRequest(0),PREMIUM_ENV);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.amount_cents,499);
  assert.equal(body.fee_cents,0);
  assert.equal(body.cover_tip_cents,0);
  const begin=h.writes.find(x=>x.op==="premium_one_time_begin");
  assert.equal(begin.payload.processing_fee_cents,0);
  assert.equal(begin.payload.computed_fee_cents,43);
  const orderCall=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  const unit=orderCall.body.purchase_units[0];
  assert.equal(unit.amount.value,"4.99");
  assert.deepEqual(JSON.parse(JSON.stringify(unit.items.map(i=>[i.name,i.unit_amount.value]))),[
    ["Interplanetary Fund Premium — one month","4.99"],
  ]);
});

test("premium create rejects a cover above the computed fee and a negative cover",async()=>{
  for(const cover of [65,-1]){
    const h=harness();
    const response=await h.fn("startPremiumOneTime")(premiumCreateRequest(cover),PREMIUM_ENV);
    assert.equal(response.status,400);
    assert.equal((await response.json()).error,"invalid_nonrecurring_purchase");
    assert.equal(h.writes.filter(x=>x.op==="premium_one_time_begin").length,0);
  }
});
