// Synthetic read-only proof harness. Never calls PayPal or moves funds.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const code=readFileSync(new URL("./worker.js",import.meta.url),"utf8");
const ORDER="ORDER12345678",CAPTURE="CAPTURE12345678",REFUND="REFUND12345678";
const PURCHASE="11111111-1111-4111-8111-111111111111";
const MEMBER="22222222-2222-4222-8222-222222222222";
const CUSTOM="IFUND-PLANET-33333333-3333-4333-8333-333333333333";
const time=()=>new Date(Date.now()-10000).toISOString();
// 10 planets at $1 = $10.00 exactly; no fee cover is ever charged.
const purchase=(changes={})=>({id:PURCHASE,member_id:MEMBER,status:"created",
  paypal_order_id:ORDER,paypal_capture_id:null,custom_id:CUSTOM,planets:10,
  amount_cents:1000,processing_fee_cents:0,computed_fee_cents:79,total_cents:1000,
  currency:"USD",environment:"live",provider_merchant_id:"MERCHANT12345",...changes});
const providerOrder=()=>({id:ORDER,status:"COMPLETED",purchase_units:[{
  reference_id:"ifund-planet-purchase",custom_id:CUSTOM,
  payee:{merchant_id:"MERCHANT12345"},
  amount:{currency_code:"USD",value:"10.00"},
  items:[{name:"Interplanetary Fund planets (points, no cash value)",quantity:"10",
    category:"DIGITAL_GOODS",unit_amount:{currency_code:"USD",value:"1.00"}}],
  payments:{captures:[{id:CAPTURE,status:"COMPLETED",
    amount:{currency_code:"USD",value:"10.00"},create_time:time(),
    seller_receivable_breakdown:{gross_amount:{currency_code:"USD",value:"10.00"},
      paypal_fee:{currency_code:"USD",value:"0.79"}}}]}
}]});
const env=(changes={})=>({IFUND_PLANET_PURCHASE_ENABLED:"true",
  IFUND_PAYMENTS_ENABLED:"true",IFUND_PAYPAL_MODE:"live",
  PAYPAL_WEBHOOK_ID:"WEBHOOK12345",...changes});
function harness({order=providerOrder(),claim=null,lookupMiss=false,
  refundAmount="10.00",beginClaim=null}={}){
  const requests=[],writes=[];
  const context=vm.createContext({
    Response,Request,URL,TextEncoder,TextDecoder,crypto:globalThis.crypto,
    btoa,atob,Date,console
  });
  vm.runInContext(code.replace("export default {","globalThis.__worker = {"),context);
  context.__paypal=async(_env,path,method="GET",body,requestId)=>{
    requests.push({path,method,body,requestId});
    if(method==="GET"&&path.includes("/v1/notifications/webhooks/"))
      return {id:"WEBHOOK12345",url:"https://example.invalid/hook",event_types:[
        {name:"PAYMENT.CAPTURE.COMPLETED"},{name:"PAYMENT.CAPTURE.REFUNDED"},
        {name:"PAYMENT.CAPTURE.REVERSED"}]};
    if(method==="GET"&&path.includes("/v2/checkout/orders/"))return order;
    if(method==="POST"&&path==="/v2/checkout/orders")return {id:ORDER,status:"CREATED"};
    if(method==="POST"&&path.endsWith("/capture"))return {id:ORDER,status:"COMPLETED"};
    if(method==="GET"&&path.includes("/v2/payments/refunds/"))
      return {id:REFUND,status:"COMPLETED",
        amount:{currency_code:"USD",value:refundAmount},
        supplementary_data:{related_ids:{capture_id:CAPTURE}}};
    throw Error("Provider call not stubbed");
  };
  context.__ledger=async(_env,op,payload)=>{
    writes.push({op,payload});
    if(lookupMiss&&(op==="planet_purchase_lookup"||op==="planet_purchase_lookup_capture")){
      const error=new Error("ledger_rejected");error.status=404;throw error;
    }
    if(op==="planet_purchase_readiness")return {ok:true,enabled:true,version:1};
    if(op==="planet_purchase_test_eligible")return {ok:true,eligible:true};
    if(op==="planet_purchase_get"||op==="planet_purchase_lookup"
      ||op==="planet_purchase_lookup_capture")
      return {ok:true,purchase:claim||purchase()};
    if(op==="planet_purchase_begin")
      return beginClaim||{ok:true,purchase_id:PURCHASE,custom_id:CUSTOM,status:"initiated",order_id:null};
    if(op==="planet_purchase_bind")return {ok:true};
    if(op==="planet_purchase_finalize")
      return {ok:true,status:"captured",planets:10,balance:25,duplicate:false};
    if(op==="planet_purchase_refund")return {ok:true,status:"refunded",planets:10,balance:15};
    if(op==="planet_purchase_reverse")return {ok:true,status:"reversed",planets:10,balance:15};
    if(op==="planet_purchase_status")
      return {ok:true,purchase:purchase({status:"captured"}),balance:25};
    throw Error("Unexpected broker op "+op);
  };
  context.__atomic=async()=>({ready:true,merchant_id:"MERCHANT12345"});
  vm.runInContext("paypal=__paypal;signLedger=__ledger;subscriptionAtomicReadiness=__atomic;",context);
  return {fn:name=>vm.runInContext(name,context),requests,writes,worker:context.__worker};
}
const authRequest=(path,body)=>new Request("https://interplanetaryfund.com"+path,{
  method:"POST",
  headers:{"authorization":"Bearer "+"x".repeat(45),"content-type":"application/json"},
  body:JSON.stringify(body)
});

test("Planet checkout is closed without explicit enablement, payments and live mode",()=>{
  const h=harness();
  const enabled=h.fn("planetPurchaseEnabled");
  assert.equal(enabled({IFUND_PAYMENTS_ENABLED:"true",IFUND_PAYPAL_MODE:"live"}),false);
  assert.equal(enabled({IFUND_PLANET_PURCHASE_ENABLED:"true",IFUND_PAYPAL_MODE:"live"}),false);
  assert.equal(enabled({IFUND_PLANET_PURCHASE_ENABLED:"true",IFUND_PAYMENTS_ENABLED:"true",IFUND_PAYPAL_MODE:"sandbox"}),false);
  assert.equal(enabled(env()),true);
});
test("Readiness advertises fixed packs at $1 with no auto-renewal",async()=>{
  const h=harness();
  const response=await h.worker.fetch(new Request(
    "https://interplanetaryfund.com/api/payments/planets/readiness"),env());
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.ready,true);
  assert.equal(body.unit_amount_cents,100);
  assert.deepEqual(body.packs,[5,10,25,50]);
  assert.equal(body.currency,"USD");
  assert.equal(body.auto_renews,false);
  const closed=harness();
  const off=await closed.worker.fetch(new Request(
    "https://interplanetaryfund.com/api/payments/planets/readiness"),env({IFUND_PLANET_PURCHASE_ENABLED:"false"}));
  assert.equal((await off.json()).ready,false);
});
test("Create-order sends only the token hash, records the computed fee, and builds a pack order with no fee line",async()=>{
  const h=harness();
  const result=await h.fn("startPlanetPurchase")(
    authRequest("/api/payments/planets/create-order",{
      request_key:"synthetic_planet_0001",payment_channel:"paypal",planets:10,
      checkout_token:"a".repeat(64)}),env());
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.id,ORDER);
  assert.equal(body.purchase_id,PURCHASE);
  assert.equal(body.planets,10);
  assert.equal(body.amount_cents,1000);
  assert.equal(body.fee_cents,0);
  const begin=h.writes.find(x=>x.op==="planet_purchase_begin");
  assert.match(begin.payload.checkout_token_hash,/^[0-9a-f]{64}$/);
  assert.equal(begin.payload.checkout_token,undefined);
  assert.equal(begin.payload.planets,10);
  assert.equal(begin.payload.processing_fee_cents,0);
  assert.equal(begin.payload.total_cents,1000);
  // Computed fee (2.99% + $0.49 on $10.00) is recorded, never charged.
  assert.equal(begin.payload.computed_fee_cents,79);
  const create=h.requests.find(x=>x.method==="POST"&&x.path==="/v2/checkout/orders");
  assert.equal(create.requestId,"planet-purchase-"+PURCHASE);
  const unit=create.body.purchase_units[0];
  assert.equal(unit.reference_id,"ifund-planet-purchase");
  assert.equal(unit.custom_id,CUSTOM);
  assert.equal(unit.amount.value,"10.00");
  assert.equal(unit.items.length,1);
  assert.equal(unit.items[0].quantity,"10");
  assert.equal(unit.items[0].unit_amount.value,"1.00");
  assert.equal(unit.items[0].category,"DIGITAL_GOODS");
  assert.match(unit.description,/no cash value/);
  assert.deepEqual(h.writes.map(x=>x.op),
    ["planet_purchase_readiness","planet_purchase_begin","planet_purchase_bind"]);
});
test("Create-order reuses a bound order instead of creating a second PayPal order",async()=>{
  const h=harness({beginClaim:{ok:true,purchase_id:PURCHASE,custom_id:CUSTOM,status:"created",order_id:ORDER}});
  const result=await h.fn("startPlanetPurchase")(
    authRequest("/api/payments/planets/create-order",{
      request_key:"synthetic_planet_0001",payment_channel:"card",planets:25,
      checkout_token:"a".repeat(64)}),env());
  assert.equal(result.status,200);
  assert.equal((await result.json()).id,ORDER);
  assert.equal(h.requests.filter(x=>x.path==="/v2/checkout/orders").length,0);
  assert.equal(h.writes.filter(x=>x.op==="planet_purchase_bind").length,0);
});
test("Create-order rejects wrong packs, prices, totals and any fee cover before the ledger begin",async()=>{
  for(const changes of [{planets:7},{planets:0},{planets:"10"},{planets:10.5},
    {amount_cents:999},{amount_cents:1001},{total_cents:1079},
    {cover_tip_cents:79},{processing_fee_cents:79},{currency:"EUR"},
    {payment_channel:"venmo"}]){
    const h=harness();
    const result=await h.fn("startPlanetPurchase")(
      authRequest("/api/payments/planets/create-order",{
        request_key:"synthetic_planet_0001",payment_channel:"paypal",planets:10,
        checkout_token:"a".repeat(64),...changes}),env());
    assert.equal(result.status,400,JSON.stringify(changes));
    assert.equal(h.writes.filter(x=>x.op==="planet_purchase_begin").length,0);
    assert.equal(h.requests.filter(x=>x.path==="/v2/checkout/orders").length,0);
  }
});
test("Verified $10.00 receipt has immutable merchant, order, custom id, capture, provider fee and time",async()=>{
  const h=harness();
  const proof=await h.fn("verifyPlanetPurchaseCapture")({},ORDER,purchase());
  assert.equal(proof.paypal_capture_id,CAPTURE);
  assert.equal(proof.merchant_id,"MERCHANT12345");
  assert.equal(proof.custom_id,CUSTOM);
  assert.equal(proof.purchase_id,PURCHASE);
  assert.equal(proof.provider_fee_cents,79);
  assert.equal(h.requests.length,1);
  assert.equal(h.writes.length,0);
});
for(const [label,mutate] of [
  ["wrong merchant",o=>{o.purchase_units[0].payee.merchant_id="OTHER";}],
  ["fee-inclusive amount",o=>{o.purchase_units[0].amount.value="10.79";o.purchase_units[0].payments.captures[0].amount.value="10.79";}],
  ["wrong capture amount",o=>{o.purchase_units[0].payments.captures[0].amount.value="9.00";}],
  ["wrong custom identity",o=>{o.purchase_units[0].custom_id="OTHER";}],
  ["wrong reference",o=>{o.purchase_units[0].reference_id="ifund-premium-one-time";}],
  ["unsettled capture",o=>{o.purchase_units[0].payments.captures[0].status="PENDING";}],
  ["unsettled order",o=>{o.status="APPROVED";}],
  ["multiple captures",o=>{o.purchase_units[0].payments.captures.push({...o.purchase_units[0].payments.captures[0]});}],
  ["wrong pack quantity",o=>{o.purchase_units[0].items[0].quantity="5";}],
  ["fee line item",o=>{o.purchase_units[0].items.push({name:"fee",quantity:"1",category:"DIGITAL_GOODS",unit_amount:{currency_code:"USD",value:"0.79"}});}],
  ["stale capture time",o=>{o.purchase_units[0].payments.captures[0].create_time=new Date(Date.now()-8*86400000).toISOString();}],
  ["future capture time",o=>{o.purchase_units[0].payments.captures[0].create_time=new Date(Date.now()+3600000).toISOString();}]
])test("Provider "+label+" cannot credit planets",async()=>{
  const o=providerOrder();mutate(o);
  const h=harness({order:o});
  await assert.rejects(h.fn("verifyPlanetPurchaseCapture")({},ORDER,purchase()));
  assert.equal(h.writes.length,0);
});
test("A stored fee cover or non-pack purchase can never verify",async()=>{
  const h=harness();
  await assert.rejects(h.fn("verifyPlanetPurchaseCapture")({},ORDER,
    purchase({processing_fee_cents:79})));
  await assert.rejects(h.fn("verifyPlanetPurchaseCapture")({},ORDER,
    purchase({planets:7})));
});
test("Capture POST only finalizes after provider-backed receipt check",async()=>{
  const h=harness();
  const result=await h.fn("capturePlanetPurchase")(
    authRequest("/api/payments/planets/capture-order",
      {order_id:ORDER,checkout_token:"a".repeat(64)}),env());
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.status,"captured");
  assert.equal(body.planets,10);
  assert.equal(body.balance,25);
  assert.equal(h.requests[0].path.endsWith("/capture"),true);
  assert.equal(h.requests[0].requestId,"planet-capture-"+ORDER);
  assert.equal(h.requests[1].path.endsWith("/"+ORDER),true);
  assert.deepEqual(h.writes.map(x=>x.op),["planet_purchase_get","planet_purchase_finalize"]);
  const get=h.writes[0];
  assert.match(get.payload.checkout_token_hash,/^[0-9a-f]{64}$/);
  assert.equal(get.payload.checkout_token,undefined);
});
test("Captured purchase replay re-verifies and re-finalizes without capturing again",async()=>{
  const h=harness({claim:purchase({status:"captured",paypal_capture_id:CAPTURE})});
  const result=await h.fn("capturePlanetPurchase")(
    authRequest("/api/payments/planets/capture-order",
      {order_id:ORDER,checkout_token:"a".repeat(64)}),env());
  assert.equal(result.status,200);
  assert.equal(h.requests.filter(x=>x.path.endsWith("/capture")).length,0);
  assert.deepEqual(h.writes.map(x=>x.op),["planet_purchase_get","planet_purchase_finalize"]);
});
test("Payment does not finalize when PayPal receipt mismatches",async()=>{
  const o=providerOrder();o.purchase_units[0].payee.merchant_id="INVALID";
  const h=harness({order:o});
  await assert.rejects(h.fn("capturePlanetPurchase")(
    authRequest("/api/payments/planets/capture-order",
      {order_id:ORDER,checkout_token:"a".repeat(64)}),env()));
  assert.equal(h.writes.filter(x=>x.op==="planet_purchase_finalize").length,0);
});
test("Status returns the latest purchase and wallet balance",async()=>{
  const h=harness();
  const result=await h.fn("planetPurchaseStatus")(new Request(
    "https://interplanetaryfund.com/api/payments/planets/status",
    {headers:{"authorization":"Bearer "+"x".repeat(45)}}),env());
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.balance,25);
  assert.equal(body.purchase.planets,10);
});
test("Webhook lookup miss falls through (null) for other products' captures",async()=>{
  const h=harness({lookupMiss:true});
  const completed=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.COMPLETED",
    resource:{id:CAPTURE,supplementary_data:{related_ids:{order_id:ORDER}}}},env());
  assert.equal(completed,null);
  const refunded=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REFUNDED",
    resource:{id:REFUND}},env());
  assert.equal(refunded,null);
  const reversed=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REVERSED",
    resource:{id:CAPTURE,amount:{currency_code:"USD",value:"10.00"}}},env());
  assert.equal(reversed,null);
  assert.equal(h.writes.filter(x=>/finalize|refund|reverse/.test(x.op)).length,0);
});
test("Webhook completed finalizes after exact receipt verification",async()=>{
  const h=harness();
  const result=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.COMPLETED",
    resource:{id:CAPTURE,supplementary_data:{related_ids:{order_id:ORDER}}}},env());
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.recorded,true);
  assert.equal(body.balance,25);
  assert.deepEqual(h.writes.map(x=>x.op),["planet_purchase_lookup","planet_purchase_finalize"]);
});
test("Stale completed webhook for a refunded purchase is ack-ignored, never revived",async()=>{
  const h=harness({claim:purchase({status:"refunded",paypal_capture_id:CAPTURE})});
  const result=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.COMPLETED",
    resource:{id:CAPTURE,supplementary_data:{related_ids:{order_id:ORDER}}}},env());
  assert.equal(result.status,200);
  assert.equal((await result.json()).ignored,true);
  assert.equal(h.writes.filter(x=>x.op==="planet_purchase_finalize").length,0);
  const mismatch=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.COMPLETED",
    resource:{id:"OTHERCAPTURE1",supplementary_data:{related_ids:{order_id:ORDER}}}},env());
  assert.equal(mismatch.status,409);
});
test("Full refund reconciles; a partial refund never does",async()=>{
  const captured=purchase({status:"captured",paypal_capture_id:CAPTURE});
  const h=harness({claim:captured});
  const result=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REFUNDED",
    resource:{id:REFUND}},env());
  assert.equal(result.status,200);
  assert.equal((await result.json()).status,"refunded");
  const refund=h.writes.find(x=>x.op==="planet_purchase_refund");
  assert.equal(refund.payload.paypal_capture_id,CAPTURE);
  assert.equal(refund.payload.paypal_refund_id,REFUND);
  assert.equal(refund.payload.merchant_id,"MERCHANT12345");

  const partial=harness({claim:captured,refundAmount:"5.00"});
  const rejected=await partial.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REFUNDED",
    resource:{id:REFUND}},env());
  assert.equal(rejected.status,409);
  assert.equal(partial.writes.filter(x=>x.op==="planet_purchase_refund").length,0);
});
test("Full reversal reconciles under the reconciliation flag while sales are paused",async()=>{
  const captured=purchase({status:"captured",paypal_capture_id:CAPTURE});
  const paused=env({IFUND_PLANET_PURCHASE_ENABLED:"false",
    IFUND_PLANET_PURCHASE_RECONCILIATION_ENABLED:"true"});
  const h=harness({claim:captured});
  const result=await h.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REVERSED",
    resource:{id:CAPTURE,amount:{currency_code:"USD",value:"10.00"}}},paused);
  assert.equal(result.status,200);
  assert.equal((await result.json()).status,"reversed");
  assert.equal(h.writes.find(x=>x.op==="planet_purchase_reverse")
    .payload.paypal_reversal_event_id,"WH-12345678");

  const partial=harness({claim:captured});
  const rejected=await partial.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REVERSED",
    resource:{id:CAPTURE,amount:{currency_code:"USD",value:"5.00"}}},paused);
  assert.equal(rejected.status,409);
  assert.equal(partial.writes.filter(x=>x.op==="planet_purchase_reverse").length,0);

  // With both flags off the handler stays out of the way entirely.
  const off=harness({claim:captured});
  assert.equal(await off.fn("planetPurchaseWebhook")({
    id:"WH-12345678",event_type:"PAYMENT.CAPTURE.REVERSED",
    resource:{id:CAPTURE,amount:{currency_code:"USD",value:"10.00"}}},
    env({IFUND_PLANET_PURCHASE_ENABLED:"false"})),null);
});
test("Planet checkout failure codes preserve member verification and duplicate-order details",async()=>{
  const h=harness();
  const safe=h.fn("planetCheckoutFailure");
  const forbidden=new Error("ledger_rejected");forbidden.status=403;
  let response=safe(forbidden,"start");
  assert.equal(response.status,403);
  assert.equal((await response.json()).error,"planet_verified_member_required");
  const pending=new Error("ledger_rejected");pending.status=409;
  response=safe(pending,"start");
  assert.equal(response.status,409);
  assert.equal((await response.json()).error,"planet_existing_purchase_review_required");
  response=safe(new Error("internal_secret_value_should_never_escape"),"capture");
  assert.equal((await response.json()).error,"planet_capture_requires_receipt_review");
});
