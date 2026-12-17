// iFund Cloudflare payment API — verified PayPal Orders v2; no browser card data.
// Live activation requires IFUND_PAYMENTS_ENABLED=true after independent checkout
// and webhook/ledger verification. Existing secrets remain in Cloudflare Secrets Store.
const PAYPAL_API = "https://api-m.paypal.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_ID = /^[A-Za-z0-9_-]{8,100}$/;
const INTENT = /^[A-Za-z0-9_-]{16,100}$/;
const EDGE_FUNCTION = "/functions/v1/ifund-payment-ledger";
const SUBSCRIPTION_ID = /^I-[A-Z0-9]{10,30}$/;
const PAYPAL_PLAN_ID = /^P-[A-Z0-9]{20,32}$/;
const PAYPAL_EVENT_ID = /^WH-[A-Z0-9-]{8,90}$/;
// ENROLLMENT SAFETY (tier-final 2026-12-15): deploying this code must never
// close enrollment that is purchasable today. The current monthly plan
// (1-day $0 trial, verified live 2026-12-13) stays the default and stays
// purchasable until a replacement 14-day-trial plan actually exists at
// PayPal AND its ID is configured in IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID.
// Only then does the monthly contract require the 14-day trial, and the
// readiness writer stamps the replacement into the catalog (the ledger
// allows that one provider-verified plan replacement). Unlimited plans do
// not exist yet: they enter the registry only when their plan IDs are
// configured (IFUND_UNLIMITED_MONTHLY_PLAN_ID /
// IFUND_UNLIMITED_ANNUAL_PLAN_ID) and then still must pass the exact
// provider contract before anyone can enroll. Absent or malformed env IDs
// mean "not registered yet" -- never a guessed ID, never a closed shop.
const CURRENT_BASIC_MONTHLY_PLAN = Object.freeze({tier:"basic",interval:"monthly",amount_cents:499,plan_id:"P-6PL39489G7497582WNMPTOAQ",trial_days:1});
const BASIC_ANNUAL_PLAN = Object.freeze({tier:"basic",interval:"annual",amount_cents:4999,plan_id:"P-77828359FT9590437NMFTFLI",trial_days:null});
function configuredPlanId(env,name){
  const value=typeof env?.[name]==="string"?env[name].trim():"";
  return PAYPAL_PLAN_ID.test(value)?value:null;
}
function subscriptionPlanRegistry(env){
  const replacement=configuredPlanId(env,"IFUND_PREMIUM_MONTHLY_14DAY_PLAN_ID");
  const monthly=replacement&&replacement!==CURRENT_BASIC_MONTHLY_PLAN.plan_id
    ?Object.freeze({tier:"basic",interval:"monthly",amount_cents:499,plan_id:replacement,trial_days:14})
    :CURRENT_BASIC_MONTHLY_PLAN;
  const plans=[monthly,BASIC_ANNUAL_PLAN];
  const unlimitedMonthly=configuredPlanId(env,"IFUND_UNLIMITED_MONTHLY_PLAN_ID");
  if(unlimitedMonthly)plans.push(Object.freeze({tier:"unlimited",interval:"monthly",amount_cents:999,plan_id:unlimitedMonthly,trial_days:null}));
  const unlimitedAnnual=configuredPlanId(env,"IFUND_UNLIMITED_ANNUAL_PLAN_ID");
  if(unlimitedAnnual)plans.push(Object.freeze({tier:"unlimited",interval:"annual",amount_cents:9999,plan_id:unlimitedAnnual,trial_days:null}));
  return plans;
}
// Back-compat aliases for the currently purchasable contracts.
const BASIC_MONTHLY_PLAN = CURRENT_BASIC_MONTHLY_PLAN;
const BASIC_PLANS = [BASIC_MONTHLY_PLAN,BASIC_ANNUAL_PLAN];
// Standalone platform support: one PayPal purchase unit, never a campaign
// gift. Amount bounds match the campaign gift bounds (min $1.00).
const PLATFORM_SUPPORT_REFERENCE_ID="ifund-platform-support";
const PLATFORM_SUPPORT_MIN_CENTS=100;
const PLATFORM_SUPPORT_MAX_CENTS=100000000;
const PAYOUT_SCOPE = "https://uri.paypal.com/payments/payouts";
const PAYOUT_EVENTS = new Set([
  "PAYMENT.PAYOUTSBATCH.DENIED","PAYMENT.PAYOUTSBATCH.PROCESSING","PAYMENT.PAYOUTSBATCH.SUCCESS",
  "PAYMENT.PAYOUTS-ITEM.BLOCKED","PAYMENT.PAYOUTS-ITEM.CANCELED","PAYMENT.PAYOUTS-ITEM.FAILED",
  "PAYMENT.PAYOUTS-ITEM.HELD","PAYMENT.PAYOUTS-ITEM.REFUNDED","PAYMENT.PAYOUTS-ITEM.RETURNED",
  "PAYMENT.PAYOUTS-ITEM.SUCCEEDED","PAYMENT.PAYOUTS-ITEM.UNCLAIMED"
]);
const SUBSCRIPTION_EVENTS = new Set([
  "BILLING.SUBSCRIPTION.ACTIVATED","BILLING.SUBSCRIPTION.UPDATED",
  "BILLING.SUBSCRIPTION.SUSPENDED","BILLING.SUBSCRIPTION.CANCELLED",
  "BILLING.SUBSCRIPTION.EXPIRED","BILLING.SUBSCRIPTION.PAYMENT.FAILED",
  "PAYMENT.SALE.COMPLETED","PAYMENT.SALE.REFUNDED","PAYMENT.SALE.REVERSED"
]);

// Uniform transport marker (2026-12-17 Worker audit): health and the
// x-ifund-worker-release header prove which bundle is serving. Bump on
// every deploy of this Worker. No secret or member data is exposed.
const IFUND_WORKER_RELEASE="2026.12.17-1";
const asJson=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-ifund-worker-release":IFUND_WORKER_RELEASE,...headers}});
// Additive machine-readable code mirrors the existing error token; the
// historical {ok:false,error} shape is unchanged for existing clients.
const asError=(code,status=400)=>asJson({ok:false,error:code,code},status);
// Bound every upstream call (signed ledger broker, PayPal OAuth/API) so a
// hung provider fails as a coded 503 instead of hanging until the platform
// kills the request. The timer covers the JSON body read too. Aborting the
// client request does not cancel provider-side work: money-moving callers
// keep their existing unknown-outcome/reconciliation handling (see the
// payout POST timeout branch in executePayout).
async function upstreamJson(url,init,timeoutMs,fallback){
  if(typeof AbortController==="undefined"||typeof setTimeout==="undefined"){
    const response=await fetch(url,init);
    return {response,data:await response.json().catch(()=>fallback)};
  }
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetch(url,{...init,signal:controller.signal});
    const data=await response.json().catch(()=>fallback);
    return {response,data};
  }catch(error){
    if(controller.signal.aborted){
      const timeout=new Error("upstream_timeout");
      timeout.code="upstream_timeout";timeout.status=503;
      throw timeout;
    }
    throw error;
  }finally{clearTimeout(timer)}
}
// A body-cap rejection must surface as 413, not be flattened into each
// route's generic provider-failure error.
function transportFailure(error,cors={}){
  if(error?.code!=="payload_too_large")return null;
  const response=asError("payload_too_large",413);
  for(const [k,v] of Object.entries(cors))response.headers.set(k,v);
  return response;
}
const cents=value=>Math.round(Number(value)*100);
const encode64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const toHex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const hash=async s=>toHex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));

async function getSecret(binding) {
  if (!binding) return "";
  if (typeof binding==="string") return binding;
  return typeof binding.get==="function" ? await binding.get() : "";
}
async function signLedger(env,op,data) {
  const privateSource=await getSecret(env.IFUND_PAYMENTS_EDGE_SIGNING_PRIVATE_JWK);
  if(!privateSource) throw new Error("ledger_signing_unavailable");
  const key=await crypto.subtle.importKey("jwk",JSON.parse(privateSource),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const body=JSON.stringify({op,data});
  const time=String(Math.floor(Date.now()/1000));
  const signature=encode64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(time+"\n"+body)));
  const {response,data:content}=await upstreamJson(String(env.IFUND_SUPABASE_URL)+EDGE_FUNCTION,{
    method:"POST",headers:{"content-type":"application/json","x-ifund-timestamp":time,"x-ifund-signature":signature},
    body,
  },15000,{ok:false});
  if(!response.ok||content.ok!==true){const error=new Error("ledger_rejected");error.status=response.status;throw error}
  return content;
}
async function oauthDetails(env) {
  const id=await getSecret(env.PAYPAL_CLIENT_ID), secret=await getSecret(env.PAYPAL_CLIENT_SECRET);
  if(!id||!secret) throw new Error("paypal_credentials_unavailable");
  const {response,data}=await upstreamJson(PAYPAL_API+"/v1/oauth2/token",{
    method:"POST",headers:{"authorization":"Basic "+btoa(id+":"+secret),"content-type":"application/x-www-form-urlencoded"},
    body:"grant_type=client_credentials",
  },15000,null);
  if(!response.ok)throw new Error("paypal_oauth_rejected");
  if(!data?.access_token)throw new Error("paypal_oauth_token_missing");
  return data;
}
async function accessToken(env) {
  return (await oauthDetails(env)).access_token;
}
async function paypal(env,path,method="GET",body,requestId) {
  const token=await accessToken(env);
  const headers={"authorization":"Bearer "+token,"content-type":"application/json"};
  if(requestId)headers["PayPal-Request-Id"]=requestId;
  const {response,data}=await upstreamJson(PAYPAL_API+path,
    {method,headers,body:body===undefined?undefined:JSON.stringify(body)},30000,{});
  if(!response.ok){const error=new Error("paypal_request_failed");error.status=response.status;
    const retryAfter=Number(response.headers.get("retry-after"));
    if(Number.isSafeInteger(retryAfter)&&retryAfter>0)error.retry_after=Math.min(retryAfter,86400);
    throw error}
  return data;
}
async function paypalDetailed(env,path,method="GET",body) {
  const token=await accessToken(env);
  const {response,data}=await upstreamJson(PAYPAL_API+path,{
    method,headers:{"authorization":"Bearer "+token,"content-type":"application/json"},
    body:body===undefined?undefined:JSON.stringify(body)
  },30000,{});
  return {ok:response.ok,status:response.status,data};
}
function payoutBatchIdFromLinks(links) {
  for(const link of Array.isArray(links)?links:[]){
    if(typeof link?.href!=="string")continue;
    try{
      const u=new URL(link.href);
      if(u.protocol!=="https:"||u.port||!["api.paypal.com","api-m.paypal.com"].includes(u.hostname))continue;
      const m=u.pathname.match(/^\/v1\/payments\/payouts\/([A-Za-z0-9_-]{8,64})$/);
      if(m)return m[1];
    }catch(_){}
  }
  return null;
}
function providerItemId(resource) {
  const direct=resource?.payout_item_id||resource?.id;
  if(typeof direct==="string"&&ORDER_ID.test(direct))return direct;
  for(const link of Array.isArray(resource?.links)?resource.links:[]){
    if(typeof link?.href!=="string")continue;
    try{
      const u=new URL(link.href);
      if(u.protocol!=="https:"||u.port||!["api.paypal.com","api-m.paypal.com"].includes(u.hostname))continue;
      const m=u.pathname.match(/^\/v1\/payments\/payouts-item\/([A-Za-z0-9_-]{8,128})$/);
      if(m)return m[1];
    }catch(_){}
  }
  return null;
}
// Donor-covers-fee (owner decision 2026-11-28; shape revised 2026-11-30):
// covering the PayPal processing fee is OPTIONAL and donor-chosen, never
// imposed. The dialogs offer a pre-selected "Cover the processing fee"
// option at the computed fee (2.89% + $0.29 default, server-configured via
// IFUND_PAYPAL_FEE_PCT / IFUND_PAYPAL_FEE_FIXED_CENTS, never hardcoded in
// the frontend); the donor may lower it to $0 or any amount up to the
// computed fee. Rate basis (dashboard evidence 2026-12-13): a Nov 25 2026
// Direct Card Payments (VISA) donation, gross $5.50, fee $0.45, net $5.05,
// matches 2.89% + $0.29 exactly (round(550*0.0289)+29=45) and NOT the prior
// provisional 2.99% + $0.49 (~$0.65). One card sample cannot settle every
// payment type: PayPal-balance/Venmo/checkout-button donations may settle
// on a higher schedule (earlier $1.00 receipts carried a $0.52 fee), so the
// computed cover is an estimate and IFund absorbs any actual excess over
// it (absorbed_fee_cents) rather than restating the donor's amount. The
// rate stays env-configured, so correcting it needs no code change. An
// invalid configuration fails closed:
// no checkout starts.
// The optional shape resolves the anti-surcharge conflict: PayPal's U.S.
// User Agreement prohibits imposing a surcharge for accepting PayPal, and an
// optional, donor-chosen tip imposes nothing — the donor may pay $0 extra.
// processing_fee_cents is the donor-chosen COVER, stored on every intent /
// purchase row. computed_fee_cents is the fee the schedule computes for the
// amount (the suggestion and the cap); the ledger stores it at begin so
// finalize can split the actual fee into the part the donor covered and the
// part that came out of the gift. Uncovered-fee policy (owner default):
// when the donor covers less than the actual fee PayPal took, the shortfall
// comes OUT OF THE GIFT — the creator receives gift minus the uncovered
// part of the estimated fee. IFund absorbs only the estimate-vs-actual
// excess (actual above the computed fee), recorded as absorbed_fee_cents.
// This PR is review-only and nothing here enables production by itself.
function paypalFeeConfig(env) {
  const percent=Number(env.IFUND_PAYPAL_FEE_PCT??"2.89");
  const fixedCents=Number(env.IFUND_PAYPAL_FEE_FIXED_CENTS??"29");
  if(!Number.isFinite(percent)||percent<=0||percent>100
    ||!Number.isSafeInteger(fixedCents)||fixedCents<0||fixedCents>10000)
    throw new Error("paypal_fee_config_invalid");
  return {percent,fixedCents};
}
function paypalFeeCents(env,baseCents) {
  const fee=paypalFeeConfig(env);
  return Math.round(baseCents*fee.percent/100)+fee.fixedCents;
}
// The donor-chosen cover defaults to the full computed fee when absent
// (what the dialogs send while the pre-selected option is left on). A cover
// outside 0..computed fee is invalid and fails closed here.
function quote(env,gift,tip,cover) {
  const fee=paypalFeeCents(env,gift+tip);
  const chosen=cover===undefined?fee:cover;
  if(!Number.isSafeInteger(chosen)||chosen<0||chosen>fee)
    throw new Error("invalid_processing_fee_cover");
  return gift+tip+chosen;
}
function usd(centsValue) { return (centsValue / 100).toFixed(2); }
function paypalOrderBreakdown(gift,tip,fee) {
  const amount = {currency_code:"USD",value:usd(gift+tip+fee)};
  const items = [{
    name:"IFund campaign gift",quantity:"1",category:"DONATION",
    unit_amount:{currency_code:"USD",value:usd(gift)},
  }];
  if (tip > 0) items.push({
    name:"Optional IFund support",quantity:"1",category:"DONATION",
    unit_amount:{currency_code:"USD",value:usd(tip)},
  });
  if (fee > 0) items.push({
    name:"PayPal fees & handling",quantity:"1",category:"DONATION",
    unit_amount:{currency_code:"USD",value:usd(fee)},
  });
  return {amount:{...amount,breakdown:{item_total:amount}},items};
}
// The capture's seller_receivable_breakdown carries the fee PayPal actually
// took. It is recorded for reconciliation; a missing breakdown is not a
// failure (PayPal may omit it), but the displayed fee is never restated to
// the donor. The ledger splits the actual fee: the part the donor chose not
// to cover comes out of the gift, and only the excess over the computed fee
// is absorbed by IFund (recorded as absorbed_fee_cents).
function captureProviderFeeCents(capture) {
  const fee=capture?.seller_receivable_breakdown?.paypal_fee;
  if(fee?.currency_code!=="USD"||!/^\d+(?:\.\d{1,2})?$/.test(String(fee?.value||"")))return null;
  const value=cents(fee.value);
  return Number.isSafeInteger(value)&&value>=0?value:null;
}


function memberToken(req) {
  const header=req.headers.get("authorization")||"";
  if(!/^Bearer [A-Za-z0-9._-]{40,8192}$/.test(header)) return "";
  return header.slice(7);
}
// Full plan contract (owner decisions 2026-12-13/14, enrollment-safety
// revision 2026-12-15): exact amount/interval, no setup fee, and the trial
// must match the registered plan's trial_days exactly -- 1 day for the
// current monthly plan (still purchasable), 14 days once the replacement
// plan ID is configured, no trial for annual/Unlimited. A plan that does
// not match its registered contract fails readiness for that plan only.
function basicPlanContract(plan,known) {
  const fail={ready:false,trial:null};
  const cycles=plan?.billing_cycles;
  if(plan?.id!==known.plan_id||plan?.status!=="ACTIVE"||
    typeof plan?.product_id!=="string"||plan.product_id.length<6||
    !Array.isArray(cycles)||cycles.length<1||cycles.length>2)return fail;
  const setup=plan.payment_preferences?.setup_fee;
  if(setup&&!(setup.currency_code==="USD"&&cents(setup.value)===0))return fail;
  const regular=cycles.filter(row=>row?.tenure_type==="REGULAR");
  const trials=cycles.filter(row=>row?.tenure_type==="TRIAL");
  if(regular.length!==1||trials.length!==cycles.length-1)return fail;
  const cycle=regular[0];
  const unit=known.interval==="annual"?"YEAR":"MONTH";
  if(cycle?.frequency?.interval_unit!==unit||
    Number(cycle?.frequency?.interval_count)!==1||
    Number(cycle?.total_cycles)!==0||
    cycle?.pricing_scheme?.fixed_price?.currency_code!=="USD"||
    cents(cycle?.pricing_scheme?.fixed_price?.value)!==known.amount_cents)return fail;
  let trial=null;
  if(trials.length===1){
    const t=trials[0];
    const price=t?.pricing_scheme?.fixed_price;
    // A trial cycle must be free: $0.00 USD (or no fixed price at all, which
    // PayPal uses for a free trial). Any nonzero trial price is an upfront
    // charge and fails the contract. Sequence must precede the regular cycle.
    if(price&&!(price.currency_code==="USD"&&cents(price.value)===0))return fail;
    if(!["DAY","WEEK","MONTH","YEAR"].includes(t?.frequency?.interval_unit)||
      !Number.isSafeInteger(Number(t?.frequency?.interval_count))||
      Number(t.frequency.interval_count)<1||Number(t.frequency.interval_count)>366||
      !Number.isSafeInteger(Number(t?.total_cycles))||
      Number(t.total_cycles)<1||Number(t.total_cycles)>12)return fail;
    if(Number.isSafeInteger(Number(t.sequence))&&Number.isSafeInteger(Number(cycle.sequence))&&
      Number(t.sequence)>=Number(cycle.sequence))return fail;
    trial={interval_unit:t.frequency.interval_unit,
      interval_count:Number(t.frequency.interval_count),
      total_cycles:Number(t.total_cycles)};
  }
  if(known.trial_days==null){
    if(trial)return fail;
  }else if(!(trial&&trial.interval_unit==="DAY"&&
      trial.interval_count===known.trial_days&&trial.total_cycles===1))return fail;
  return {ready:true,trial};
}
function exactBasicPlan(plan) {
  return basicPlanContract(plan,BASIC_MONTHLY_PLAN).ready;
}
function exactBasicAnnualPlan(plan) {
  return basicPlanContract(plan,BASIC_ANNUAL_PLAN).ready;
}
async function payoutReadiness(env) {
  const [oauth, webhookId] = await Promise.all([
    oauthDetails(env),
    getSecret(env.PAYPAL_WEBHOOK_ID)
  ]);
  const scopes=new Set(String(oauth.scope||"").split(/\s+/).filter(Boolean));
  let webhookReady=false;
  if(webhookId){
    try{
      const hook=await paypal(env,"/v1/notifications/webhooks/"+encodeURIComponent(webhookId));
      const names=new Set(Array.isArray(hook?.event_types)?hook.event_types.map(x=>x?.name):[]);
      webhookReady=hook?.id===webhookId&&[...PAYOUT_EVENTS].every(name=>names.has(name)||names.has("*"));
    }catch(_){}
  }
  return {ok:true,environment:env.IFUND_PAYPAL_MODE||"unset",
    payouts_scope:scopes.has(PAYOUT_SCOPE),payout_webhook_ready:webhookReady,
    ready:scopes.has(PAYOUT_SCOPE)&&webhookReady};
}

async function applyPayoutItem(env,item,paypalEventId=null) {
  const request=item?.payout_item||{};
  const withdrawalId=request.sender_item_id;
  if(!UUID.test(withdrawalId||"")||!ORDER_ID.test(item?.payout_item_id||""))
    throw new Error("payout_item_identity_invalid");
  const lookup=await signLedger(env,"payout_lookup",{withdrawal_id:withdrawalId});
  const expected=lookup.payout;
  const amount=request.amount;
  if(!expected||String(request.receiver||"").toLowerCase()!==String(expected.receiver_email||"").toLowerCase()
    || amount?.currency!=="USD"||!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(String(amount?.value||""))
    || cents(amount.value)!==Number(expected.net_cents))
    throw new Error("payout_item_mismatch");
  const batchId=item.payout_batch_id||expected.payout_batch_id;
  if(!ORDER_ID.test(batchId||""))throw new Error("payout_batch_unresolved");
  if(expected.payout_batch_id&&expected.payout_batch_id!==batchId)
    throw new Error("payout_batch_mismatch");
  const fee=item.payout_item_fee;
  const feeCents=fee?.currency==="USD"&&/^[0-9]+(?:\.[0-9]{1,2})?$/.test(String(fee.value||""))
    ?cents(fee.value):null;
  const status=String(item.transaction_status||"").toUpperCase();
  const allowed=["SUCCESS","FAILED","PENDING","UNCLAIMED","RETURNED","ONHOLD","BLOCKED","REFUNDED","CANCELED"];
  if(!allowed.includes(status))throw new Error("payout_status_unrecognized");
  await signLedger(env,"payout_state",{
    withdrawal_id:withdrawalId,payout_batch_id:batchId,payout_item_id:item.payout_item_id,
    transaction_status:status,provider_fee_cents:feeCents,paypal_event_id:paypalEventId
  });
  return {ok:true,withdrawal_id:withdrawalId,payout_batch_id:batchId,
    payout_item_id:item.payout_item_id,status};
}
async function reconcilePayoutBatch(env,withdrawalId,batchId,paypalEventId=null) {
  const lookup=await signLedger(env,"payout_lookup",{withdrawal_id:withdrawalId});
  const expected=lookup.payout;
  const batch=await paypal(env,"/v1/payments/payouts/"+encodeURIComponent(batchId)+"?page=1&page_size=10&total_required=true");
  if(batch?.batch_header?.payout_batch_id!==batchId
    ||batch?.batch_header?.sender_batch_header?.sender_batch_id!==expected.sender_batch_id)
    throw new Error("payout_batch_identity_mismatch");
  const items=Array.isArray(batch.items)?batch.items:[];
  const matches=items.filter(row=>row?.payout_item?.sender_item_id===withdrawalId);
  if(matches.length===1)return await applyPayoutItem(env,matches[0],paypalEventId);
  if(matches.length>1)throw new Error("duplicate_provider_payout_items");
  const batchStatus=String(batch?.batch_header?.batch_status||"").toUpperCase();
  if(batchStatus==="DENIED"){
    await signLedger(env,"payout_submission_outcome",{
      withdrawal_id:withdrawalId,payout_batch_id:batchId,outcome:"failed",error_code:"PAYPAL_BATCH_DENIED"
    });
    return {ok:false,withdrawal_id:withdrawalId,payout_batch_id:batchId,status:"DENIED"};
  }
  return {ok:true,withdrawal_id:withdrawalId,payout_batch_id:batchId,status:batchStatus||"PENDING"};
}
async function payoutItemWebhook(payload,env) {
  const itemId=providerItemId(payload.resource);
  if(!itemId||!ORDER_ID.test(payload.id||""))return asError("payout_item_reference_missing",409);
  const item=await paypal(env,"/v1/payments/payouts-item/"+encodeURIComponent(itemId));
  if(item?.payout_item_id!==itemId)return asError("payout_item_identity_mismatch",409);
  const result=await applyPayoutItem(env,item,payload.id);
  return asJson({...result,recorded:true});
}
async function payoutBatchWebhook(payload,env) {
  if(!ORDER_ID.test(payload.id||""))return asError("payout_batch_event_invalid",409);
  const resource=payload.resource||{};
  let batchId=resource.batch_header?.payout_batch_id||resource.payout_batch_id||resource.id||null;
  if(!ORDER_ID.test(batchId||"")) batchId=payoutBatchIdFromLinks(resource.links);
  if(!ORDER_ID.test(batchId||""))return asError("payout_batch_reference_missing",409);
  const batch=await paypal(env,"/v1/payments/payouts/"+encodeURIComponent(batchId)+"?page=1&page_size=10&total_required=true");
  const senderBatchId=batch?.batch_header?.sender_batch_header?.sender_batch_id;
  if(typeof senderBatchId!=="string"||!/^ifund-[0-9a-f]{32}$/.test(senderBatchId))
    return asError("payout_sender_batch_unresolved",409);
  const lookup=await signLedger(env,"payout_lookup_batch",{sender_batch_id:senderBatchId});
  const withdrawalId=lookup.payout?.withdrawal_id;
  if(!UUID.test(withdrawalId||""))return asError("payout_withdrawal_unresolved",409);
  if(String(batch?.batch_header?.batch_status||"").toUpperCase()==="DENIED"){
    await signLedger(env,"payout_submission_outcome",{
      withdrawal_id:withdrawalId,payout_batch_id:batchId,outcome:"failed",error_code:"PAYPAL_BATCH_DENIED"
    });
    return asJson({ok:true,recorded:true,status:"DENIED",withdrawal_id:withdrawalId});
  }
  return asJson({...await reconcilePayoutBatch(env,withdrawalId,batchId,payload.id),recorded:true});
}
async function executePayout(req,env) {
  // Defense in depth: never permit a provider payout from an internal caller
  // unless the independent execution switch is explicitly enabled.
  if(env.IFUND_PAYOUT_EXECUTION_ENABLED!=="true")return asError("payout_execution_disabled",503);
  if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")return asError("payments_disabled",503);
  const token=memberToken(req);
  if(!token)return asError("verified_super_admin_required",401);
  const input=await readBody(req);
  if(!UUID.test(input.withdrawal_id||""))return asError("invalid_withdrawal_reference");
  const readiness=await payoutReadiness(env);
  if(!readiness.ready)return asError("paypal_payouts_not_ready",503);
  const prepared=await signLedger(env,"payout_prepare",{
    withdrawal_id:input.withdrawal_id,admin_access_token:token
  });
  const payout=prepared.payout;
  if(!payout)return asError("payout_preparation_failed",409);
  if(payout.current_status==="paid")
    return asJson({ok:true,status:"SUCCESS",withdrawal_id:payout.withdrawal_id,payout_batch_id:payout.payout_batch_id});
  if(payout.payout_batch_id)
    return asJson(await reconcilePayoutBatch(env,payout.withdrawal_id,payout.payout_batch_id));

  // A timed-out provider POST may have succeeded. Only independent provider
  // reconciliation can resolve uncertainty; never create another payout here.
  if(payout.current_status==="provider_status_unknown")
    return asError("payout_status_unknown_manual_provider_reconciliation_required",409);

  let response;
  try{response=await paypalDetailed(env,"/v1/payments/payouts","POST",{
    sender_batch_header:{
      sender_batch_id:payout.sender_batch_id,recipient_type:"EMAIL",
      email_subject:"Your Interplanetary Fund withdrawal",
      email_message:"Your verified campaign withdrawal is being processed through PayPal."
    },
    items:[{
      recipient_type:"EMAIL",
      amount:{currency:"USD",value:usd(Number(payout.net_cents))},
      receiver:payout.receiver_email,
      sender_item_id:payout.sender_item_id,
      note:"Interplanetary Fund campaign withdrawal after the platform fee.",
      purpose:"DONATIONS"
    }]
  });}catch(error){
    // A timed-out payout POST may have succeeded provider-side. Record the
    // unknown outcome exactly like a provider 5xx so reconciliation, never
    // a blind resubmission, resolves it.
    if(error?.code!=="upstream_timeout")throw error;
    await signLedger(env,"payout_submission_outcome",{
      withdrawal_id:payout.withdrawal_id,payout_batch_id:null,
      outcome:"unknown",error_code:"PAYPAL_PAYOUT_TIMEOUT"
    });
    return asError("payout_status_unknown_reconcile_before_retry",502);
  }

  if(!response.ok){
    const duplicateBatch=payoutBatchIdFromLinks(response.data?.links);
    if(duplicateBatch){
      await signLedger(env,"payout_submitted",{withdrawal_id:payout.withdrawal_id,payout_batch_id:duplicateBatch});
      return asJson(await reconcilePayoutBatch(env,payout.withdrawal_id,duplicateBatch));
    }
    const code=String(response.data?.name||response.data?.message||("HTTP_"+response.status)).slice(0,120);
    await signLedger(env,"payout_submission_outcome",{
      withdrawal_id:payout.withdrawal_id,payout_batch_id:null,
      outcome:response.status>=500?"unknown":"failed",error_code:code||"PAYPAL_PAYOUT_REJECTED"
    });
    return asError(response.status>=500?"payout_status_unknown_reconcile_before_retry":"payout_rejected",
      response.status>=500?502:409);
  }

  const batchId=response.data?.batch_header?.payout_batch_id;
  if(!ORDER_ID.test(batchId||"")){
    await signLedger(env,"payout_submission_outcome",{
      withdrawal_id:payout.withdrawal_id,payout_batch_id:null,outcome:"unknown",
      error_code:"PAYPAL_ACCEPTED_WITHOUT_BATCH_ID"
    });
    return asError("payout_status_unknown_reconcile_before_retry",502);
  }
  await signLedger(env,"payout_submitted",{withdrawal_id:payout.withdrawal_id,payout_batch_id:batchId});
  return asJson(await reconcilePayoutBatch(env,payout.withdrawal_id,batchId));
}

async function retryApprovedPayout(env,withdrawalId) {
  // Cron and reconciliation are READ-ONLY with respect to new money movement.
  // A provider_status_unknown batch must NOT be resubmitted automatically,
  // even if the separate manual execution flag is enabled: the first request
  // might have succeeded without returning its batch ID.
  if(!UUID.test(withdrawalId||""))return {ok:false,status:"INVALID_REFERENCE"};
  const lookup=await signLedger(env,"payout_lookup",{withdrawal_id:withdrawalId});
  const payout=lookup.payout;
  if(!payout)return {ok:false,status:"NOT_FOUND"};
  if(payout.current_status==="paid")return {ok:true,status:"SUCCESS"};
  if(payout.payout_batch_id)
    return await reconcilePayoutBatch(env,withdrawalId,payout.payout_batch_id);
  if(payout.current_status==="provider_status_unknown")
    return {ok:false,status:"MANUAL_PROVIDER_RECONCILIATION_REQUIRED"};
  return {ok:true,status:payout.current_status};
}
async function reconcilePendingPayouts(env) {
  if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")return;
  const readiness=await payoutReadiness(env);
  if(!readiness.ready)return;
  const pending=await signLedger(env,"payout_pending",{});
  for(const withdrawalId of (pending.withdrawals||[]).slice(0,25)){
    try{await retryApprovedPayout(env,withdrawalId)}catch(_){}
  }
}

async function subscriptionAtomicReadiness(env) {
  if(env.IFUND_SUBSCRIPTION_ATOMIC_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
    return {ready:false};
  try{
    const result=await signLedger(env,"subscription_atomic_readiness",{});
    return {ready:result.enabled===true&&result.version===1&&ORDER_ID.test(result.merchant_id||""),
      merchant_id:result.merchant_id||null};
  }catch(_){return {ready:false};}
}
// Availability is PER PLAN: one broken plan must not kill the other. The
// webhook is per-merchant, so each plan's readiness still requires it.
// `ready` means at least one plan can enroll; `plan_ready` keeps its
// historical both-plans meaning for existing consumers. Catalog writes
// happen only on the explicit verification path (startSubscription and the
// scheduled refresh) — GET routes never mutate catalog readiness.

async function subscriptionReadiness(env,{write=false}={}) {
  const registry=subscriptionPlanRegistry(env);
  const blank={ready:false,plan_ready:false,monthly_plan_ready:false,annual_plan_ready:false,monthly_ready:false,annual_ready:false,unlimited_monthly_ready:false,unlimited_annual_ready:false,webhook_ready:false,atomic_ready:false,monthly_trial:null,annual_trial:null,monthly_trial_days:registry[0].trial_days};
  const atomic=await subscriptionAtomicReadiness(env);
  if(!atomic.ready)return blank;
  const webhookId=await getSecret(env.PAYPAL_WEBHOOK_ID);
  const [providerPlans,hook]=await Promise.all([
    Promise.all(registry.map(known=>
      paypal(env,"/v1/billing/plans/"+encodeURIComponent(known.plan_id)).catch(()=>null))),
    paypal(env,"/v1/notifications/webhooks/"+encodeURIComponent(webhookId)).catch(()=>null),
  ]);
  const evaluated=registry.map((known,index)=>({known,providerPlan:providerPlans[index],
    contract:basicPlanContract(providerPlans[index],known)}));
  const names=new Set(Array.isArray(hook?.event_types)?hook.event_types.map(x=>x?.name):[]);
  const webhookReady=Boolean(webhookId&&hook?.id===webhookId&&typeof hook?.url==="string"&&
    [...SUBSCRIPTION_EVENTS].every(name=>names.has(name)||names.has("*")));
  if(write){
    // The webhook is per-merchant, not per-plan. Each registered plan is
    // verified against the live provider independently; a staged-but-
    // unverified plan never activates, and a plan that stops matching is
    // recorded not-ready so a stale verified label cannot keep selling it.
    // Unregistered plans (no configured ID) are never written, so their
    // catalog rows stay inactive and unpurchasable.
    for(const {known,providerPlan,contract} of evaluated){
      if(!contract.ready&&!providerPlan)continue;
      const write=signLedger(env,"subscription_plan_readiness",{
        tier:known.tier,interval:known.interval,
        amount_cents:known.amount_cents,paypal_plan_id:known.plan_id,
        paypal_product_id:typeof providerPlan?.product_id==="string"&&providerPlan.product_id.length>=6?providerPlan.product_id:null,
        plan_ready:contract.ready,webhook_ready:webhookReady,
        paypal_webhook_id:webhookReady?webhookId:null,
        trial:contract.trial
      });
      // A ready plan's catalog stamp must land before enrollment begins; a
      // not-ready stamp is best-effort deactivation of a stale label.
      if(contract.ready)await write; else await write.catch(()=>null);
    }
  }
  const available=(tier,interval)=>{
    const row=evaluated.find(e=>e.known.tier===tier&&e.known.interval===interval);
    return Boolean(row&&row.contract.ready&&webhookReady);
  };
  const monthly=evaluated.find(e=>e.known.tier==="basic"&&e.known.interval==="monthly");
  const annual=evaluated.find(e=>e.known.tier==="basic"&&e.known.interval==="annual");
  const monthlyAvailable=available("basic","monthly");
  const annualAvailable=available("basic","annual");
  const unlimitedMonthlyAvailable=available("unlimited","monthly");
  const unlimitedAnnualAvailable=available("unlimited","annual");
  return {ready:monthlyAvailable||annualAvailable||unlimitedMonthlyAvailable||unlimitedAnnualAvailable,
    plan_ready:monthly.contract.ready&&annual.contract.ready,
    monthly_plan_ready:monthly.contract.ready,annual_plan_ready:annual.contract.ready,
    monthly_ready:monthlyAvailable,annual_ready:annualAvailable,
    unlimited_monthly_ready:unlimitedMonthlyAvailable,
    unlimited_annual_ready:unlimitedAnnualAvailable,
    webhook_ready:webhookReady,atomic_ready:true,
    monthly_trial:monthly.contract.trial,annual_trial:annual.contract.trial,
    monthly_trial_days:monthly.known.trial_days};
}
async function reconcileSubscription(env,subscriptionReference,token="",financial=null) {
  const atomic=await subscriptionAtomicReadiness(env);
  if(!atomic.ready)throw new Error("subscription_atomic_ledger_unavailable");
  if(financial&&financial.merchant_id!==atomic.merchant_id)
    throw new Error("subscription_merchant_changed_during_verification");
  const lookup=await signLedger(env,token?"subscription_get":"subscription_lookup",{
    paypal_subscription_id:subscriptionReference,...(token?{member_access_token:token}:{})
  });
  const intent=lookup.intent;
  const subscription=await paypal(env,"/v1/billing/subscriptions/"+encodeURIComponent(subscriptionReference));
  if(subscription?.id!==subscriptionReference||subscription?.plan_id!==intent.paypal_plan_id||
    subscription?.custom_id!==intent.custom_id)throw new Error("subscription_provider_identity_mismatch");
  const statusAt=new Date(subscription.status_update_time||"");
  if(!Number.isFinite(statusAt.getTime()))throw new Error("subscription_status_timestamp_unverified");
  // Trialing entitlement: only when the live plan contract carries a $0
  // TRIAL cycle, the provider reports ACTIVE, no verified payment exists
  // yet, and the next billing time is in the future. The ledger RPC makes
  // the final decision; a $0 sale never creates paid entitlement.
  const nextBilling=subscription?.billing_info?.next_billing_time||null;
  const nextBillingAt=nextBilling?new Date(nextBilling):null;
  let trialEnd=null;
  if(!financial&&String(subscription.status||"").toUpperCase()==="ACTIVE"&&
    !intent.last_payment_at&&nextBillingAt&&Number.isFinite(nextBillingAt.getTime())&&
    nextBillingAt.getTime()>Date.now()){
    const known=[...subscriptionPlanRegistry(env),...BASIC_PLANS]
      .find(k=>k.tier===intent.tier&&k.interval===intent.interval&&k.plan_id===intent.paypal_plan_id);
    if(known){
      const providerPlan=await paypal(env,"/v1/billing/plans/"+encodeURIComponent(known.plan_id)).catch(()=>null);
      if(basicPlanContract(providerPlan,known).trial)trialEnd=nextBillingAt.toISOString();
    }
  }
  const result=await signLedger(env,"subscription_atomic_event",{event:{
    kind:"status",...financial,intent_id:intent.id,member_id:intent.member_id,
    subscription_id:subscriptionReference,plan_id:intent.paypal_plan_id,custom_id:intent.custom_id,
    merchant_id:atomic.merchant_id,currency:"USD",environment:"live",
    provider_status:String(subscription.status||"").toUpperCase(),status_at:statusAt.toISOString(),
    next_billing_time:nextBillingAt&&Number.isFinite(nextBillingAt.getTime())?nextBillingAt.toISOString():null,
    trial_end:trialEnd
  }});
  // Mandatory browser-claim reconciliation bookkeeping: a provider-confirmed
  // trialing/active outcome reconciles the provisional grant; anything else
  // (approval never completed, suspended, cancelled, charge failed) revokes
  // it immediately -- no grace. The atomic event above already moved the
  // intent/entitlement; these calls only settle the claim record, and the
  // scheduled sweep retries any that fail here.
  if(intent.browser_claim_at&&!intent.browser_claim_reconciled_at&&!intent.browser_claim_revoked_at){
    const claimOp=["trialing","active"].includes(result.status)
      ?"subscription_browser_claim_reconciled":"subscription_browser_claim_revoke";
    await signLedger(env,claimOp,{intent_id:intent.id,
      paypal_subscription_id:subscriptionReference}).catch(()=>null);
  }
  return {ok:true,status:result.status,tier:intent.tier,interval:intent.interval,
    subscription_id:subscriptionReference,next_billing_time:subscription?.billing_info?.next_billing_time||null,
    trial_end:trialEnd};
}
// GET /subscriptions/plans is READ-ONLY: it serves the catalog plus the
// cached readiness stamped by the last explicit verification (start or
// scheduled refresh). It never writes catalog readiness and never calls
// PayPal. Live re-verification happens in startSubscription before any
// enrollment, so a stale cached label cannot sell a changed plan.
async function subscriptionPlans(env) {
  const catalog=await signLedger(env,"subscription_plans",{});
  const rows=catalog.plans||[];
  const registry=subscriptionPlanRegistry(env);
  const cached=(tier,interval)=>{
    const row=rows.find(r=>r.tier===tier&&r.interval===interval);
    const known=registry.find(k=>k.tier===tier&&k.interval===interval);
    return Boolean(known&&row&&row.active&&row.verified_at&&row.webhook_verified_at&&
      row.currency==="USD"&&row.paypal_plan_id===known.plan_id&&
      Number(row.amount_cents)===known.amount_cents);
  };
  const monthlyReady=cached("basic","monthly"),annualReady=cached("basic","annual");
  const unlimitedMonthlyReady=cached("unlimited","monthly");
  const unlimitedAnnualReady=cached("unlimited","annual");
  const readiness={ready:monthlyReady||annualReady||unlimitedMonthlyReady||unlimitedAnnualReady,
    plan_ready:monthlyReady&&annualReady,
    monthly_plan_ready:monthlyReady,annual_plan_ready:annualReady,
    monthly_ready:monthlyReady,annual_ready:annualReady,
    unlimited_monthly_ready:unlimitedMonthlyReady,
    unlimited_annual_ready:unlimitedAnnualReady,
    monthly_trial_days:registry[0].trial_days,
    webhook_ready:monthlyReady||annualReady||unlimitedMonthlyReady||unlimitedAnnualReady,cached:true};
  // Legacy tiers (outreach/professional/enterprise/nonprofit) are retired:
  // inactive catalog rows server-side, hidden from every catalog surface.
  // Free, Premium, Unlimited and the $1 email add-on are the whole story.
  // Unlimited rows display as not-yet-available until a configured plan ID
  // has been provider-verified and stamped; they are never buyable before.
  return {ok:true,readiness,plans:rows.filter(row=>["basic","unlimited"].includes(row.tier)).map(row=>({
    tier:row.tier,interval:row.interval,amount_cents:row.amount_cents,currency:row.currency,
    available:Boolean(row.active&&row.verified_at&&row.webhook_verified_at&&row.currency==="USD"&&
      registry.some(known=>row.tier===known.tier&&row.interval===known.interval&&
        row.paypal_plan_id===known.plan_id&&Number(row.amount_cents)===known.amount_cents)),
    verified:Boolean(row.active&&row.verified_at&&
      registry.some(known=>row.tier===known.tier&&row.interval===known.interval&&
        row.paypal_plan_id===known.plan_id)),
    trial:row.trial_interval_unit?{interval_unit:row.trial_interval_unit,
      interval_count:row.trial_interval_count,total_cycles:row.trial_total_cycles}:null
  }))};
}
async function startSubscription(req,env,origin) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const body=await readBody(req);
  // Only registered, provider-verified contracts are enrollable: Premium
  // $4.99/mo + $49.99/yr today; Unlimited $9.99/mo + $99.99/yr only once
  // its plan IDs are configured and verified. Legacy tiers never enroll.
  const knownPlan=subscriptionPlanRegistry(env)
    .some(known=>body.tier===known.tier&&body.interval===known.interval);
  if(!knownPlan)return asError("subscription_plan_unavailable",409);
  const readiness=await subscriptionReadiness(env,{write:true});
  const planAvailable=body.tier==="unlimited"
    ?(body.interval==="annual"?readiness.unlimited_annual_ready:readiness.unlimited_monthly_ready)
    :(body.interval==="annual"?readiness.annual_ready:readiness.monthly_ready);
  if(!planAvailable)return asError("subscription_billing_not_ready",503);
  const intent=await signLedger(env,"subscription_begin",{
    member_access_token:token,tier:body.tier,interval:body.interval
  });
  const created=await paypal(env,"/v1/billing/subscriptions","POST",{
    plan_id:intent.plan_id,custom_id:intent.custom_id,
    application_context:{
      brand_name:"Interplanetary Fund",user_action:"SUBSCRIBE_NOW",
      return_url:origin+"/subscriptions?paypal_checkout=return",
      cancel_url:origin+"/subscriptions?paypal_checkout=cancel"
    }
  },"ifund-sub-"+intent.intent_id);
  const approve=Array.isArray(created?.links)?created.links.find(x=>x?.rel==="approve")?.href:"";
  if(!SUBSCRIPTION_ID.test(created?.id||"")||typeof approve!=="string")
    return asError("subscription_approval_unavailable",502);
  let approved;
  try{approved=new URL(approve)}catch(_){return asError("subscription_approval_unavailable",502)}
  if(approved.protocol!=="https:"||!["www.paypal.com","paypal.com"].includes(approved.hostname))
    return asError("subscription_approval_unavailable",502);
  await signLedger(env,"subscription_bind",{intent_id:intent.intent_id,paypal_subscription_id:created.id});
  return asJson({ok:true,approval_url:approve,subscription_id:created.id});
}
async function confirmSubscription(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const body=await readBody(req);
  if(!SUBSCRIPTION_ID.test(body.subscription_id||""))return asError("invalid_subscription_reference");
  // Browser-claim instant grant (owner override 2026-12-14): returning from
  // PayPal approval grants the trialing Premium immediately through
  // the signed ledger, bound to the server-created intent. Reconciliation
  // runs in the same request and revokes the provisional grant at once if
  // PayPal does not confirm an active trial; the scheduled sweep covers
  // claims whose confirm never arrives. Annual has no trial and no claim.
  let claim=null;
  try{
    claim=await signLedger(env,"subscription_browser_claim",{
      paypal_subscription_id:body.subscription_id,member_access_token:token});
  }catch(_){claim=null;}
  try{
    const reconciled=await reconcileSubscription(env,body.subscription_id,token);
    return asJson({...reconciled,
      browser_claim_granted:claim?.granted===true,
      trial_end:reconciled.trial_end||claim?.trial_end||null});
  }catch(error){
    if(claim?.granted===true&&claim.intent_id){
      await signLedger(env,"subscription_browser_claim_revoke",{
        intent_id:claim.intent_id,paypal_subscription_id:body.subscription_id
      }).catch(()=>null);
    }
    throw error;
  }
}
async function reconcilePendingBrowserClaims(env) {
  if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")return;
  let pending;
  try{pending=await signLedger(env,"subscription_browser_claim_pending",{});}
  catch(_){return;}
  for(const claim of (pending.claims||[]).slice(0,25)){
    try{
      await reconcileSubscription(env,claim.paypal_subscription_id);
    }catch(_){
      await signLedger(env,"subscription_browser_claim_revoke",{
        intent_id:claim.intent_id,paypal_subscription_id:claim.paypal_subscription_id
      }).catch(()=>null);
    }
  }
}
async function subscriptionStatus(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const stored=await signLedger(env,"subscription_status",{member_access_token:token});
  if(!stored.subscription?.paypal_subscription_id)return asJson({ok:true,subscription:stored.subscription||null});
  try{
    const refreshed=await reconcileSubscription(env,stored.subscription.paypal_subscription_id,token);
    const latest=await signLedger(env,"subscription_status",{member_access_token:token});
    return asJson({ok:true,subscription:latest.subscription||null,provider_verified:true,provider_status:refreshed.status});
  }catch(_){
    return asJson({ok:true,subscription:stored.subscription,provider_verified:false});
  }
}
// Saved payment methods (PayPal Vault v3). Card details are entered ONLY in
// PayPal-hosted card fields in the browser; this Worker never receives, logs,
// or forwards a card number or CVV. It creates a one-time vault setup token,
// exchanges it server-to-server for a reusable PayPal payment token, and
// stores only that token reference plus display descriptors through the
// signed ledger broker.
const VAULT_TOKEN_ID = /^[A-Za-z0-9_-]{6,100}$/;
function savedMethodFailure(error) {
  if(error?.code==="payload_too_large")return asError("payload_too_large",413);
  // Forward only stable reason categories. Never reflect provider payloads,
  // payment details, or member identities in a public error.
  if(error?.message==="ledger_rejected"){
    if(error.status===401)return asError("sign_in_required",401);
    if(error.status===403)return asError("saved_method_forbidden",403);
    if(error.status===404)return asError("saved_method_not_found",404);
    if(error.status===409)return asError("saved_method_conflict",409);
  }
  if(error?.message==="paypal_request_failed")return asError("paypal_vault_unavailable",502);
  return asError("saved_method_unavailable",503);
}
async function savedMethodSetupToken(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  // Prove the caller is a verified member before asking PayPal to vault a card.
  await signLedger(env,"saved_method_list",{member_access_token:token});
  const created=await paypal(env,"/v3/vault/setup-tokens","POST",{
    payment_source:{card:{}}
  });
  if(!VAULT_TOKEN_ID.test(created?.id||""))return asError("vault_setup_unavailable",502);
  return asJson({ok:true,setup_token_id:created.id});
}
async function savedMethodExchange(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const body=await readBody(req);
  if(!VAULT_TOKEN_ID.test(body.setup_token_id||""))return asError("invalid_setup_token");
  const vaulted=await paypal(env,"/v3/vault/payment-tokens","POST",{
    payment_source:{token:{id:body.setup_token_id,type:"SETUP_TOKEN"}}
  });
  const card=vaulted?.payment_source?.card;
  const expiry=typeof card?.expiry==="string"?card.expiry.match(/^(\d{4})-(\d{2})$/):null;
  if(!VAULT_TOKEN_ID.test(vaulted?.id||"")||!card
    ||!/^[0-9]{4}$/.test(card.last_digits||"")||!expiry
    ||typeof card.brand!=="string"||!card.brand)
    return asError("vault_exchange_unverified",502);
  const recorded=await signLedger(env,"saved_method_record",{
    member_access_token:token,payment_token_id:vaulted.id,
    paypal_customer_id:typeof vaulted?.customer?.id==="string"?vaulted.customer.id:null,
    brand:card.brand.toUpperCase(),last4:card.last_digits,
    expiry_month:Number(expiry[2]),expiry_year:Number(expiry[1]),
    cardholder_name:typeof card.name==="string"?card.name:null
  });
  // Descriptors only: the payment token id never leaves the server.
  return asJson({ok:true,method:recorded.method});
}
async function savedMethodList(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const result=await signLedger(env,"saved_method_list",{member_access_token:token});
  return asJson({ok:true,methods:result.methods||[]});
}
async function savedMethodDelete(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const body=await readBody(req);
  if(!UUID.test(body.saved_method_id||""))return asError("invalid_saved_method_reference");
  // Ledger first: once the broker marks the method removed, iFund can never
  // reference the token again. The PayPal-side token deletion that follows is
  // best-effort cleanup; its failure leaves an orphaned provider token that
  // nothing in iFund can reach or charge.
  const result=await signLedger(env,"saved_method_delete",{
    member_access_token:token,saved_method_id:body.saved_method_id
  });
  if(result.payment_token_id){
    try{await paypal(env,"/v3/vault/payment-tokens/"+encodeURIComponent(result.payment_token_id),"DELETE")}
    catch(_){/* best-effort provider cleanup; the ledger removal is authoritative */}
  }
  return asJson({ok:true,removed:true});
}
async function savedMethodSetDefault(req,env) {
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const body=await readBody(req);
  if(!UUID.test(body.saved_method_id||""))return asError("invalid_saved_method_reference");
  const result=await signLedger(env,"saved_method_set_default",{
    member_access_token:token,saved_method_id:body.saved_method_id
  });
  return asJson({ok:true,method:result.method});
}
async function cancelSubscription(req,env) {
  if(!(await subscriptionAtomicReadiness(env)).ready)return asError("subscription_atomic_ledger_unavailable",503);
  const token=memberToken(req);
  if(!token)return asError("sign_in_required",401);
  const stored=await signLedger(env,"subscription_status",{member_access_token:token});
  const id=stored.subscription?.paypal_subscription_id;
  if(!SUBSCRIPTION_ID.test(id||""))return asError("no_active_subscription",409);
  await signLedger(env,"subscription_get",{paypal_subscription_id:id,member_access_token:token});
  await paypal(env,"/v1/billing/subscriptions/"+encodeURIComponent(id)+"/cancel","POST",
    {reason:"Canceled by Interplanetary Fund member"},"ifund-cancel-"+id);
  return asJson(await reconcileSubscription(env,id,token));
}
// Verify the authenticated merchant's immutable sale receipt and its subscription.
async function verifiedSubscriptionSale(env,saleId,subscriptionId,merchantId,allowRefunded=false) {
  const sale=await paypal(env,"/v1/payments/sale/"+encodeURIComponent(saleId));
  if(sale?.id!==saleId||sale?.billing_agreement_id!==subscriptionId||!(allowRefunded?["completed","refunded","partially_refunded"]:["completed"]).includes(sale?.state)
    ||sale?.amount?.currency!=="USD"||!/^\d+(?:\.\d{1,2})?$/.test(String(sale?.amount?.total||""))
    ||!Number.isSafeInteger(cents(sale.amount.total))||cents(sale.amount.total)<0)
    throw new Error("subscription_sale_receipt_unverified");
  let actualMerchant=sale.payee?.merchant_id;
  if(!actualMerchant){
    const parent=Array.isArray(sale.links)?sale.links.find(link=>link?.rel==="parent_payment"):null;
    let path;
    try{
      const url=new URL(parent?.href||"");
      if(url.origin!==PAYPAL_API||url.search||url.hash||!/^\/v1\/payments\/payment\/PAY-[A-Za-z0-9_-]+$/.test(url.pathname))
        throw new Error("Invalid parent payment URL");
      path=url.pathname;
    }catch(_){throw new Error("subscription_merchant_receipt_unverified");}
    const payment=await paypal(env,path);
    const transactions=(payment?.transactions||[]).filter(transaction=>
      transaction.related_resources?.some(resource=>resource.sale?.id===saleId));
    if(transactions.length!==1)throw new Error("subscription_merchant_receipt_unverified");
    actualMerchant=transactions[0].payee?.merchant_id;
  }
  if(actualMerchant!==merchantId)throw new Error("subscription_merchant_identity_mismatch");
  return sale;
}
async function subscriptionWebhook(payload,env) {
  const kind=String(payload.event_type||"");
  const id=kind.startsWith("PAYMENT.SALE.")?String(payload.resource?.billing_agreement_id||""):
    String(payload.resource?.id||"");
  if(!SUBSCRIPTION_ID.test(id))return asError("subscription_reference_unverified",409);
  if(!PAYPAL_EVENT_ID.test(String(payload.id||"")))return asError("invalid_paypal_event",400);
  if(kind==="PAYMENT.SALE.REVERSED")return asError("subscription_reversal_event_unverified",409);
  const atomic=await subscriptionAtomicReadiness(env);
  if(!atomic.ready)return asError("subscription_atomic_ledger_unavailable",503);
  if(kind==="PAYMENT.SALE.COMPLETED"||kind==="PAYMENT.SALE.REFUNDED"){
    const resource=payload.resource,resourceId=resource?.id;
    if(!ORDER_ID.test(resourceId||"")||resourceId===payload.id)
      return asError("subscription_economic_identity_unverified",409);
    let receipt,parentId=null;
    if(kind==="PAYMENT.SALE.REFUNDED"){
      parentId=resource?.sale_id;
      if(!ORDER_ID.test(parentId||"")||parentId===resourceId)return asError("subscription_refund_identity_unverified",409);
      receipt=await paypal(env,"/v1/payments/refund/"+encodeURIComponent(resourceId));
      if(receipt?.id!==resourceId||receipt?.sale_id!==parentId||receipt?.state!=="completed")
        return asError("subscription_refund_receipt_unverified",409);
      await verifiedSubscriptionSale(env,parentId,id,atomic.merchant_id,true);
    }else receipt=await verifiedSubscriptionSale(env,resourceId,id,atomic.merchant_id);
    const amount=receipt?.amount;
    if(amount?.currency!=="USD"||!/^\d+(?:\.\d{1,2})?$/.test(String(amount?.total||""))
      ||!Number.isSafeInteger(cents(amount.total))||cents(amount.total)<0)
      return asError("subscription_economic_amount_unverified",409);
    if(kind==="PAYMENT.SALE.COMPLETED"){
      // Known amount mismatch (e.g. a legacy setup-fee sale, a $0 trial
      // sale, or a wrong-price charge): ack-and-flag instead of a 503 retry
      // loop. The sale receipt is provider-verified and the subscription is
      // a known intent, so this is safely distinguishable from a transient
      // failure. No entitlement and no ledger credit are granted; the
      // incident is recorded for manual financial review.
      const lookup=await signLedger(env,"subscription_lookup",{paypal_subscription_id:id}).catch(()=>null);
      const expected=lookup?.intent?.amount_cents;
      if(!Number.isSafeInteger(expected))
        return asError("subscription_economic_amount_unverified",409);
      if(cents(amount.total)!==expected){
        await signLedger(env,"financial_review_intake",{
          event_id:payload.id,event_type:kind,provider_reference:resourceId,
          amount_cents:cents(amount.total)>=1?cents(amount.total):null
        });
        return asJson({ok:true,flagged:true,reason:"subscription_amount_mismatch"});
      }
    }
    const occurred=new Date(receipt.create_time||"");
    if(!Number.isFinite(occurred.getTime()))return asError("subscription_economic_time_unverified",409);
    const result=await reconcileSubscription(env,id,"",{
      kind:kind==="PAYMENT.SALE.COMPLETED"?"payment":"refund",resource_id:resourceId,merchant_id:atomic.merchant_id,
      parent_resource_id:parentId,event_id:payload.id,amount_cents:cents(amount.total),occurred_at:occurred.toISOString()
    });
    return asJson({ok:true,subscription_status:result.status});
  }
  if(kind==="BILLING.SUBSCRIPTION.PAYMENT.FAILED"){
    // No grace (owner decision 2026-12-14): a failed charge ends Premium
    // immediately, even if PayPal keeps the subscription ACTIVE for retry.
    // Identity is verified against PayPal first; the signed ledger then
    // records past_due and the entitlement cancels in the same transaction.
    const lookup=await signLedger(env,"subscription_lookup",{paypal_subscription_id:id});
    const intent=lookup.intent;
    const subscription=await paypal(env,"/v1/billing/subscriptions/"+encodeURIComponent(id));
    if(subscription?.id!==id||subscription?.plan_id!==intent.paypal_plan_id||
      subscription?.custom_id!==intent.custom_id)
      return asError("subscription_provider_identity_mismatch",409);
    const failed=await signLedger(env,"subscription_payment_failed",{event:{
      intent_id:intent.id,member_id:intent.member_id,subscription_id:id,
      plan_id:intent.paypal_plan_id,custom_id:intent.custom_id,
      merchant_id:atomic.merchant_id,event_id:payload.id}});
    return asJson({ok:true,subscription_status:failed.status});
  }
  const reconciled=await reconcileSubscription(env,id);
  return asJson({ok:true,subscription_status:reconciled.status});
}

function captureFromOrder(order) {
  const units=order?.purchase_units;
  if(!Array.isArray(units)||units.length!==1)return null;
  const captures=units[0]?.payments?.captures;
  if(!Array.isArray(captures)||captures.length!==1)return null;
  return {unit:units[0],capture:captures[0]};
}
async function verifyCapture(env,orderId,intent) {
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(orderId));
  const receipt=captureFromOrder(order);
  if(order.status!=="COMPLETED"||!receipt||receipt.capture.status!=="COMPLETED") throw new Error("paypal_capture_unconfirmed");
  // The stored processing fee is part of the order identity: a missing or
  // non-integer fee means the intent predates the donor-fee build and cannot
  // be verified against a fee-inclusive order.
  if(!Number.isSafeInteger(intent.processing_fee_cents)||intent.processing_fee_cents<0)
    throw new Error("paypal_receipt_mismatch");
  const expectedCustom=["ifund",intent.campaign_id,intent.gift_cents,intent.optional_support_cents,intent.processing_fee_cents,intent.payment_channel].join("|");
  const amount=receipt.capture.amount;
  if(receipt.unit.custom_id!==expectedCustom
    || receipt.unit.reference_id!==intent.campaign_id
    || amount?.currency_code!=="USD"
    || !/^\d+(?:\.\d{1,2})?$/.test(String(amount.value||""))
    || cents(amount.value)!==intent.total_cents
    || !ORDER_ID.test(receipt.capture.id)) throw new Error("paypal_receipt_mismatch");
  return {order_id:orderId,capture_id:receipt.capture.id,cents:intent.total_cents,
    provider_fee_cents:captureProviderFeeCents(receipt.capture)};
}
async function finalize(env,reference,intent) {
  const proof=await verifyCapture(env,reference,intent);
  const applied=await signLedger(env,"finalize",{
    paypal_order_id:proof.order_id,paypal_capture_id:proof.capture_id,
    captured_cents:proof.cents,capture_status:"COMPLETED",currency:"USD",
    provider_fee_cents:proof.provider_fee_cents,
  });
  return {ok:true,status:"captured",donation_id:applied.donation_id,order_id:reference,capture_id:proof.capture_id};
}
async function readBody(req) {
  // Hard 32 KiB cap enforced while streaming (the previous check ran only
  // after the whole body was already in memory, in characters not bytes).
  const tooLarge=()=>{const error=new Error("payload_too_large");
    error.code="payload_too_large";error.status=413;return error};
  const declared=Number(req.headers?.get?.("content-length"));
  if(Number.isSafeInteger(declared)&&declared>32768)throw tooLarge();
  let raw;
  if(req.body&&typeof req.body.getReader==="function"){
    const reader=req.body.getReader();
    const chunks=[];let total=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>32768){await reader.cancel().catch(()=>null);throw tooLarge()}
      chunks.push(value);
    }
    const bytes=new Uint8Array(total);let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
    raw=await new Response(bytes).text();
  }else{
    // Non-streaming fallback (synthetic callers); real Worker requests
    // with a body always take the streamed byte-capped path above.
    raw=await req.text();
    if(raw.length>32768)throw tooLarge();
  }
  return JSON.parse(raw);
}
async function webhook(req,env) {
  const webhookId=await getSecret(env.PAYPAL_WEBHOOK_ID);
  if(!webhookId)return asError("webhook_not_configured",503);
  const payload=await readBody(req);
  const headers=req.headers;
  const required=["paypal-transmission-id","paypal-transmission-time","paypal-cert-url","paypal-auth-algo","paypal-transmission-sig"];
  if(required.some(k=>!headers.get(k))) return asError("unsigned_webhook",401);
  const verification=await paypal(env,"/v1/notifications/verify-webhook-signature","POST",{
    transmission_id:headers.get("paypal-transmission-id"),transmission_time:headers.get("paypal-transmission-time"),
    cert_url:headers.get("paypal-cert-url"),auth_algo:headers.get("paypal-auth-algo"),
    transmission_sig:headers.get("paypal-transmission-sig"),webhook_id:webhookId,webhook_event:payload,
  });
  if(verification.verification_status!=="SUCCESS")return asError("invalid_paypal_signature",401);
  const kind=payload.event_type;
  if(PAYOUT_EVENTS.has(kind)){
    if(kind.startsWith("PAYMENT.PAYOUTS-ITEM."))return await payoutItemWebhook(payload,env);
    return await payoutBatchWebhook(payload,env);
  }
  if(SUBSCRIPTION_EVENTS.has(kind))return await subscriptionWebhook(payload,env);
  if(["PAYMENT.CAPTURE.COMPLETED","PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED"].includes(kind)){
    // Each handler returns null on a ledger lookup miss so the next product
    // (then campaign/platform handling below) still sees its own captures.
    const planet=await planetPurchaseWebhook(payload,env);
    if(planet)return planet;
    const premium=await premiumOneTimeWebhook(payload,env);
    if(premium)return premium;
  }
  if(kind==="PAYMENT.CAPTURE.COMPLETED"){
    const orderId=payload.resource?.supplementary_data?.related_ids?.order_id;
    if(!ORDER_ID.test(orderId||""))return asError("webhook_order_unresolved",409);
    const platform=await platformSupportWebhook(env,orderId,payload);
    if(platform)return platform;
    const claim=await signLedger(env,"get",{paypal_order_id:orderId});
    if(claim.intent.environment!=="live")return asError("unexpected_payment_environment",409);
    // Reject invalid capture references before any ledger mutation.
    if(!ORDER_ID.test(payload.id||"")||!ORDER_ID.test(payload.resource?.id||""))
      return asError("webhook_capture_reference_mismatch",409);
    // Check the signed notification's capture against PayPal's current order
    // BEFORE posting any financial ledger mutation.
    const proof=await verifyCapture(env,orderId,claim.intent);
    if(payload.resource.id!==proof.capture_id)
      return asError("webhook_capture_reference_mismatch",409);
    const completed=await finalize(env,orderId,claim.intent);
    await signLedger(env,"event",{paypal_event_id:payload.id,paypal_order_id:orderId,
      paypal_capture_id:completed.capture_id,event_type:kind});
    return asJson({ok:true,recorded:true,donation_id:completed.donation_id});
  }
  if(["PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED"].includes(kind)){
    // A completed refund event identifies a REFUND in resource.id, not a capture.
    // Its canonical capture may be carried by the provider's rel=up link.
    const related=payload.resource?.supplementary_data?.related_ids?.capture_id;
    const links=Array.isArray(payload.resource?.links)?payload.resource.links:[];
    const linkedCaptures=new Set();
    for(const link of links){
      if(link?.rel!=="up"||typeof link.href!=="string")continue;
      try{
        const u=new URL(link.href);
        if(u.protocol!=="https:"||u.port||u.search||u.hash
          ||!["api.paypal.com","api-m.paypal.com"].includes(u.hostname))continue;
        const match=u.pathname.match(/^\/v2\/payments\/captures\/([A-Za-z0-9_-]{8,100})$/);
        if(match)linkedCaptures.add(match[1]);
      }catch(_){}
    }
    const linked=linkedCaptures.size===1?[...linkedCaptures][0]:null;
    // Capture reversal events may identify a capture, but that is NOT an
    // immutable refund resource ID. Never substitute it for refund identity.
    const refundId=kind==="PAYMENT.CAPTURE.REFUNDED"?payload.resource?.id:null;
    const captureId=related||linked||(kind==="PAYMENT.CAPTURE.REVERSED"?payload.resource?.id:null);
    if(kind==="PAYMENT.CAPTURE.REFUNDED"
      &&(!ORDER_ID.test(refundId||"")||refundId===captureId||refundId===payload.id))
      return asError("capture_refund_identity_unverified",409);
    if(!ORDER_ID.test(captureId||"")||!ORDER_ID.test(payload.id||"")
      ||(linked&&related&&linked!==related)||linkedCaptures.size>1)
      return asError("reversal_reference_missing",409);
    // Supabase requires a verified amount to reject partial or mismatched reversals.
    // A signed event with missing amount must be reconciled, not silently accepted.
    const amount=payload.resource?.amount;
    if(amount?.currency_code!=="USD"||!/^\d+(?:\.\d{1,2})?$/.test(String(amount.value||""))
      ||cents(amount.value)<1)return asError("reversal_amount_unverified",409);
    // The legacy reverse operation lacks provider-refund resource replay identity,
    // parent-capture cumulative ceilings and an independently verified receipt.
    // A signed notification is not sufficient authorization to mutate the ledger.
    // Retain this fail-closed response until the atomic A2 contract is accepted.
    return asError("capture_refund_atomic_ledger_unavailable",503);
  }
  return asJson({ok:true,ignored:true});
}
async function createOrder(req,env) {
  const input=await readBody(req);
  const gift=input.gift_cents,tip=input.optional_support_cents||0,channel=input.payment_channel||"paypal";
  if(!UUID.test(input.campaign_id||"")||!INTENT.test(input.request_key||"")
   ||!["paypal","card","googlepay","applepay","venmo"].includes(channel)
   ||!Number.isSafeInteger(gift)||gift<100||gift>100000000
   ||!Number.isSafeInteger(tip)||tip<0||tip>Math.round(gift*0.1))return asError("invalid_donation_request");
  // The donor chooses how much of the computed processing fee to cover
  // (0..computed fee); an absent cover defaults to the full computed fee,
  // which is what the dialogs send while the pre-selected option is left
  // on. An invalid cover is a client error, not a provider failure.
  const computedFee=paypalFeeCents(env,gift+tip);
  const cover=input.cover_tip_cents===undefined?computedFee:input.cover_tip_cents;
  if(!Number.isSafeInteger(cover)||cover<0||cover>computedFee)return asError("invalid_donation_request");
  const total=quote(env,gift,tip,cover);
  const fee=cover;
  // Carry a browser session only to the trusted signed-ledger broker. Never
  // trust a donor UUID supplied by checkout and never persist the bearer token.
  const authHeader=req.headers.get("authorization");
  if(authHeader && !/^Bearer [A-Za-z0-9._-]{40,8192}$/.test(authHeader))
    return asError("invalid_donor_session",401);
  const donorToken=authHeader?authHeader.slice(7):null;
  // The browser supplies a cryptographically random token that remains stable
  // across retries of the same payment request. Old clients can still use the
  // server-generated token until all existing deployments have refreshed.
  if(input.checkout_token!==undefined &&
     (typeof input.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(input.checkout_token)))
    return asError("invalid_checkout_token");
  const checkoutToken=input.checkout_token||
    (crypto.randomUUID().replace(/-/g,"")+crypto.randomUUID().replace(/-/g,""));
  const tokenHash=await hash(checkoutToken);
  const claim=await signLedger(env,"begin",{campaign_id:input.campaign_id,request_key:input.request_key,
    gift_cents:gift,optional_support_cents:tip,total_cents:total,processing_fee_cents:fee,
    computed_fee_cents:computedFee,
    payment_channel:channel,environment:"live",checkout_token_hash:tokenHash,
    donor_access_token:donorToken});
  // A completed bind is authoritative. Never create another PayPal order
  // after an HTTP timeout or retry with the same request key.
  if(claim.order_id){
    if(!ORDER_ID.test(claim.order_id)||!["created","approved","captured"].includes(claim.status))
      return asError("checkout_requires_reconciliation",409);
    return asJson({ok:true,id:claim.order_id,checkout_token:checkoutToken,
      amount_cents:total,fee_cents:fee,cover_tip_cents:fee,gift_cents:gift,optional_support_cents:tip,currency:"USD",environment:"live"});
  }
  const customId=["ifund",input.campaign_id,gift,tip,fee,channel].join("|");
  const order=await paypal(env,"/v2/checkout/orders","POST",{
    intent:"CAPTURE",
    purchase_units:[{reference_id:input.campaign_id,custom_id:customId,
      description:"Interplanetary Fund · campaign donation",
      ...paypalOrderBreakdown(gift,tip,fee)}],
  },input.request_key);
  if(!ORDER_ID.test(order.id||""))return asError("invalid_provider_order",502);
  await signLedger(env,"bind",{request_key:input.request_key,paypal_order_id:order.id});
  return asJson({ok:true,id:order.id,checkout_token:checkoutToken,
    amount_cents:total,fee_cents:fee,cover_tip_cents:fee,gift_cents:gift,optional_support_cents:tip,currency:"USD",environment:"live"});
}
async function captureOrder(req,env) {
  const p=await readBody(req);
  if(!ORDER_ID.test(p.order_id||"")||typeof p.checkout_token!=="string"
    ||p.checkout_token.length!==64)return asError("invalid_capture_request");
  const claim=await signLedger(env,"get",{paypal_order_id:p.order_id});
  const intent=claim.intent;
  if(intent.environment!=="live"||intent.checkout_token_hash!==await hash(p.checkout_token))
    return asError("checkout_not_authorized",403);
  if(!["created","approved","captured"].includes(intent.status))return asError("checkout_requires_reconciliation",409);
  if(intent.status==="captured")return asJson(await finalize(env,p.order_id,intent));
  try { await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(p.order_id)+"/capture","POST",{},("capture-"+p.order_id).slice(0,108)); }
  catch(error) {
    // An earlier capture may have succeeded despite a timeout; look up provider evidence.
    try {return asJson(await finalize(env,p.order_id,intent));}
    catch(_) {return asError("capture_unverified_check_paypal_before_retry",502);}
  }
  return asJson(await finalize(env,p.order_id,intent));
}
// Standalone platform-support donations. Never a campaign gift: no campaign
// ID is accepted, stored, or attributed, and no row ever enters campaign
// donations, campaign totals, or owner withdrawals. The 7% withdrawal fee
// never applies: there is no withdrawal of platform support.
async function verifyPlatformSupportCapture(env,orderId,intent) {
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(orderId));
  const receipt=captureFromOrder(order);
  if(order.status!=="COMPLETED"||!receipt||receipt.capture.status!=="COMPLETED") throw new Error("paypal_capture_unconfirmed");
  // The captured amount is the fee-inclusive total (support + the
  // donor-chosen fee cover), not the support amount alone.
  if(!Number.isSafeInteger(intent.total_cents)||intent.total_cents<100)
    throw new Error("paypal_receipt_mismatch");
  const amount=receipt.capture.amount;
  if(receipt.unit.custom_id!==intent.custom_id
    || receipt.unit.reference_id!==PLATFORM_SUPPORT_REFERENCE_ID
    || amount?.currency_code!=="USD"
    || !/^\d+(?:\.\d{1,2})?$/.test(String(amount.value||""))
    || cents(amount.value)!==intent.total_cents
    || !ORDER_ID.test(receipt.capture.id)) throw new Error("paypal_receipt_mismatch");
  const merchant=receipt.unit.payee?.merchant_id||receipt.capture.payee?.merchant_id||null;
  return {order_id:orderId,capture_id:receipt.capture.id,cents:intent.total_cents,
    merchant_id:typeof merchant==="string"?merchant:null,
    captured_at:receipt.capture.create_time||null,
    provider_fee_cents:captureProviderFeeCents(receipt.capture)};
}
async function finalizePlatformSupport(env,reference,intent) {
  const proof=await verifyPlatformSupportCapture(env,reference,intent);
  const applied=await signLedger(env,"platform_support_finalize",{
    support_id:intent.support_id,paypal_order_id:proof.order_id,paypal_capture_id:proof.capture_id,
    merchant_id:proof.merchant_id,captured_at:proof.captured_at,custom_id:intent.custom_id,
    provider_fee_cents:proof.provider_fee_cents,
  });
  return {ok:true,status:"captured",support_id:applied.support_id||intent.support_id,order_id:reference,capture_id:proof.capture_id};
}
async function platformSupportWebhook(env,orderId,payload) {
  let claim;
  try{claim=await signLedger(env,"platform_support_lookup",{paypal_order_id:orderId})}
  catch(_){return null}
  const intent=claim.intent;
  if(!intent||intent.environment!=="live")return null;
  // Reject invalid capture references before any ledger mutation.
  if(!ORDER_ID.test(payload.id||"")||!ORDER_ID.test(payload.resource?.id||""))
    return asError("webhook_capture_reference_mismatch",409);
  const proof=await verifyPlatformSupportCapture(env,orderId,intent);
  if(payload.resource.id!==proof.capture_id)
    return asError("webhook_capture_reference_mismatch",409);
  const completed=await finalizePlatformSupport(env,orderId,intent);
  await signLedger(env,"platform_support_event",{paypal_event_id:payload.id,paypal_order_id:orderId,
    paypal_capture_id:completed.capture_id,event_type:"PAYMENT.CAPTURE.COMPLETED"});
  return asJson({ok:true,recorded:true,support_id:completed.support_id});
}
async function createPlatformSupportOrder(req,env) {
  const input=await readBody(req);
  // A campaign ID is never valid here. Reject it outright instead of
  // ignoring it: silently dropping an attribution field could misroute a gift.
  if(input.campaign_id!==undefined)return asError("invalid_platform_support_request");
  const amount=input.amount_cents,channel=input.payment_channel||"paypal";
  if(!INTENT.test(input.request_key||"")
   ||!["paypal","card","googlepay","applepay","venmo"].includes(channel)
   ||!Number.isSafeInteger(amount)||amount<PLATFORM_SUPPORT_MIN_CENTS||amount>PLATFORM_SUPPORT_MAX_CENTS)
    return asError("invalid_platform_support_request");
  // Carry a browser session only to the trusted signed-ledger broker. Never
  // trust a donor UUID supplied by checkout and never persist the bearer token.
  const authHeader=req.headers.get("authorization");
  if(authHeader && !/^Bearer [A-Za-z0-9._-]{40,8192}$/.test(authHeader))
    return asError("invalid_donor_session",401);
  const donorToken=authHeader?authHeader.slice(7):null;
  if(input.checkout_token!==undefined &&
     (typeof input.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(input.checkout_token)))
    return asError("invalid_checkout_token");
  const checkoutToken=input.checkout_token||
    (crypto.randomUUID().replace(/-/g,"")+crypto.randomUUID().replace(/-/g,""));
  const tokenHash=await hash(checkoutToken);
  // The donor chooses how much of the computed processing fee to cover
  // (0..computed fee); an absent cover defaults to the full computed fee.
  const computedFee=paypalFeeCents(env,amount);
  const cover=input.cover_tip_cents===undefined?computedFee:input.cover_tip_cents;
  if(!Number.isSafeInteger(cover)||cover<0||cover>computedFee)return asError("invalid_platform_support_request");
  const fee=cover;
  const total=amount+fee;
  const claim=await signLedger(env,"platform_support_begin",{request_key:input.request_key,
    amount_cents:amount,total_cents:total,processing_fee_cents:fee,computed_fee_cents:computedFee,
    payment_channel:channel,environment:"live",checkout_token_hash:tokenHash,
    donor_access_token:donorToken});
  // A completed bind is authoritative. Never create another PayPal order
  // after an HTTP timeout or retry with the same request key.
  if(claim.order_id){
    if(!ORDER_ID.test(claim.order_id)||!["created","approved","captured"].includes(claim.status))
      return asError("checkout_requires_reconciliation",409);
    return asJson({ok:true,id:claim.order_id,checkout_token:checkoutToken,
      support_id:claim.support_id,amount_cents:total,fee_cents:fee,cover_tip_cents:fee,support_cents:amount,currency:"USD",environment:"live"});
  }
  const order=await paypal(env,"/v2/checkout/orders","POST",{
    intent:"CAPTURE",
    purchase_units:[{reference_id:PLATFORM_SUPPORT_REFERENCE_ID,custom_id:claim.custom_id,
      description:"Interplanetary Fund · platform support",
      amount:{currency_code:"USD",value:usd(total),breakdown:{item_total:{currency_code:"USD",value:usd(total)}}},
      items:[{name:"IFund platform support",quantity:"1",category:"DONATION",
        unit_amount:{currency_code:"USD",value:usd(amount)}},
        // The fee line appears only when the donor covers part of the fee;
        // a $0 cover is a support-only order.
        ...(fee>0?[{name:"PayPal fees & handling",quantity:"1",category:"DONATION",
        unit_amount:{currency_code:"USD",value:usd(fee)}}]:[])]}],
  },input.request_key);
  if(!ORDER_ID.test(order.id||""))return asError("invalid_provider_order",502);
  await signLedger(env,"platform_support_bind",{support_id:claim.support_id,paypal_order_id:order.id});
  return asJson({ok:true,id:order.id,checkout_token:checkoutToken,
    support_id:claim.support_id,amount_cents:total,fee_cents:fee,cover_tip_cents:fee,support_cents:amount,currency:"USD",environment:"live"});
}
async function capturePlatformSupportOrder(req,env) {
  const p=await readBody(req);
  if(!ORDER_ID.test(p.order_id||"")||typeof p.checkout_token!=="string"
    ||!/^[a-f0-9]{64}$/.test(p.checkout_token))return asError("invalid_platform_support_capture");
  const claim=await signLedger(env,"platform_support_get",{paypal_order_id:p.order_id});
  const intent=claim.intent;
  if(intent.environment!=="live"||intent.checkout_token_hash!==await hash(p.checkout_token))
    return asError("checkout_not_authorized",403);
  if(!["created","approved","captured"].includes(intent.status))return asError("checkout_requires_reconciliation",409);
  if(intent.status==="captured")return asJson(await finalizePlatformSupport(env,p.order_id,intent));
  try { await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(p.order_id)+"/capture","POST",{},("capture-"+p.order_id).slice(0,108)); }
  catch(error) {
    // An earlier capture may have succeeded despite a timeout; look up provider evidence.
    try {return asJson(await finalizePlatformSupport(env,p.order_id,intent));}
    catch(_) {return asError("capture_unverified_check_paypal_before_retry",502);}
  }
  return asJson(await finalizePlatformSupport(env,p.order_id,intent));
}
// An optional one-time Premium purchase uses Orders v2, like campaign card
// donations, but never enters donation totals or recurring subscription intents.
const PREMIUM_ONE_TIME_CENTS=499;
function premiumOneTimeEnabled(env) {
  return env.IFUND_PREMIUM_ONE_TIME_ENABLED==="true" &&
    env.IFUND_PAYMENTS_ENABLED==="true" && env.IFUND_PAYPAL_MODE==="live";
}
async function premiumOneTimeReadiness(env,req){
  if(!premiumOneTimeEnabled(env))return {ready:false};
  // First live acceptance is restricted to verified super administrators.
  // A public request never advertises an available one-time checkout.
  if(env.IFUND_PREMIUM_ONE_TIME_TEST_ONLY==="true"){
    const token=memberToken(req);
    if(!token)return {ready:false};
    const check=await signLedger(env,"premium_one_time_test_eligible",{member_access_token:token}).catch(()=>null);
    if(check?.eligible!==true)return {ready:false};
  }
  const webhookId=await getSecret(env.PAYPAL_WEBHOOK_ID);
  if(!webhookId)return {ready:false};
  const [atomic,edge,hook]=await Promise.all([
    subscriptionAtomicReadiness(env),
    signLedger(env,"premium_one_time_readiness",{}).catch(()=>null),
    paypal(env,"/v1/notifications/webhooks/"+encodeURIComponent(webhookId)).catch(()=>null)
  ]);
  const events=new Set(Array.isArray(hook?.event_types)?hook.event_types.map(x=>x?.name):[]);
  const webhookReady=hook?.id===webhookId&&typeof hook?.url==="string"&&
    ["PAYMENT.CAPTURE.COMPLETED","PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED"].every(x=>events.has(x)||events.has("*"));
  return {ready:atomic.ready===true&&Boolean(atomic.merchant_id)&&
     edge?.enabled===true&&edge?.version===1&&webhookReady,
     merchant_id:atomic.merchant_id};
}
async function verifyPremiumOneTimeCapture(env,orderId,intent){
  const atomic=await subscriptionAtomicReadiness(env);
  if(!atomic.ready||!atomic.merchant_id)throw Error("premium_merchant_unverified");
  if(intent.paypal_order_id!==orderId||intent.status==="refunded")
    throw Error("premium_purchase_identity_unverified");
  // The verified receipt is the fee-inclusive total (Premium price + the
  // donor-chosen fee cover). A purchase without a stored processing fee
  // predates the donor-fee build and cannot be verified against a
  // fee-inclusive order.
  if(!Number.isSafeInteger(intent.processing_fee_cents)||intent.processing_fee_cents<0)
    throw Error("premium_receipt_unverified");
  const total=intent.amount_cents+intent.processing_fee_cents;
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(orderId));
  const units=Array.isArray(order?.purchase_units)?order.purchase_units:[];
  const unit=units.length===1?units[0]:null;
  const captures=Array.isArray(unit?.payments?.captures)?unit.payments.captures:[];
  const capture=captures.length===1?captures[0]:null;
  if(order?.id!==orderId||order.status!=="COMPLETED"||!unit
    ||unit.custom_id!==intent.custom_id||unit.reference_id!=="ifund-premium-one-time"
    ||(unit.payee?.merchant_id||capture?.payee?.merchant_id)!==atomic.merchant_id
    ||(unit.payee?.merchant_id&&capture?.payee?.merchant_id&&unit.payee.merchant_id!==capture.payee.merchant_id)
    ||unit.amount?.currency_code!=="USD"||cents(unit.amount.value)!==total
    ||capture?.status!=="COMPLETED"||!ORDER_ID.test(capture.id||"")
    ||capture.amount?.currency_code!=="USD"||cents(capture.amount.value)!==total
    ||(capture.seller_receivable_breakdown?.gross_amount &&
      (capture.seller_receivable_breakdown.gross_amount.currency_code!=="USD"||
       cents(capture.seller_receivable_breakdown.gross_amount.value)!==total))
    ||(capture.payee?.merchant_id&&capture.payee.merchant_id!==atomic.merchant_id))
    throw Error("premium_receipt_unverified");
  const capturedAt=new Date(capture.create_time||"");
  if(!Number.isFinite(capturedAt.getTime())||
    capturedAt.getTime()>Date.now()+300000||capturedAt.getTime()<Date.now()-7*86400000)
    throw Error("premium_capture_timestamp_invalid");
  return {purchase_id:intent.id,paypal_order_id:orderId,paypal_capture_id:capture.id,
    merchant_id:atomic.merchant_id,captured_at:capturedAt.toISOString(),custom_id:intent.custom_id,
    provider_fee_cents:captureProviderFeeCents(capture)};
}
function premiumCheckoutFailure(error,phase="start"){
  if(error?.code==="payload_too_large")return asError("payload_too_large",413);
  // Forward only stable reason categories. Do not reflect provider payloads,
  // credentials, payment details or member identities in a public error.
  if(error?.message==="ledger_rejected"){
    if(error.status===401||error.status===403)
      return asError("premium_verified_member_required",403);
    if(error.status===409)return asError("premium_existing_purchase_review_required",409);
  }
  if(error?.message==="paypal_request_failed"){
    if(error.status===422)return asError("premium_provider_payment_unavailable",422);
    if(error.status===401||error.status===403)
      return asError("premium_merchant_authorization_unavailable",503);
  }
  return phase==="capture"
    ?asError("premium_capture_requires_receipt_review",503)
    :asError("premium_purchase_start_unavailable",503);
}
async function startPremiumOneTime(req,env){
  const readiness=await premiumOneTimeReadiness(env,req);
  if(!readiness.ready)return asError("premium_one_time_merchant_not_ready",503);
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  const p=await readBody(req);
  if(!INTENT.test(p.request_key||"")||!["paypal","card","googlepay"].includes(p.payment_channel)
    ||p.amount_cents!==PREMIUM_ONE_TIME_CENTS||p.currency!=="USD"
    ||typeof p.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(p.checkout_token))
    return asError("invalid_nonrecurring_purchase");
  // The donor chooses how much of the computed processing fee to cover
  // (0..computed fee); an absent cover defaults to the full computed fee.
  const computedFee=paypalFeeCents(env,PREMIUM_ONE_TIME_CENTS);
  const cover=p.cover_tip_cents===undefined?computedFee:p.cover_tip_cents;
  if(!Number.isSafeInteger(cover)||cover<0||cover>computedFee)return asError("invalid_nonrecurring_purchase");
  const fee=cover;
  const total=PREMIUM_ONE_TIME_CENTS+fee;
  const claim=await signLedger(env,"premium_one_time_begin",{
    member_access_token:access,request_key:p.request_key,checkout_token_hash:await hash(p.checkout_token),
    payment_channel:p.payment_channel,amount_cents:PREMIUM_ONE_TIME_CENTS,
    total_cents:total,processing_fee_cents:fee,computed_fee_cents:computedFee,currency:"USD",environment:"live"
  });
  if(claim.order_id){
    if(claim.status!=="created"||!ORDER_ID.test(claim.order_id))return asError("purchase_requires_reconciliation",409);
    return asJson({ok:true,id:claim.order_id,purchase_id:claim.purchase_id,
      amount_cents:total,fee_cents:fee,cover_tip_cents:fee,price_cents:PREMIUM_ONE_TIME_CENTS,currency:"USD"});
  }
  const created=await paypal(env,"/v2/checkout/orders","POST",{
    intent:"CAPTURE",purchase_units:[{
      reference_id:"ifund-premium-one-time",custom_id:claim.custom_id,
      description:"Interplanetary Fund Premium — one month, no auto-renewal",
      amount:{currency_code:"USD",value:usd(total),breakdown:{item_total:{currency_code:"USD",value:usd(total)}}},
      items:[
        {name:"Interplanetary Fund Premium — one month",quantity:"1",category:"DIGITAL_GOODS",
         unit_amount:{currency_code:"USD",value:usd(PREMIUM_ONE_TIME_CENTS)}},
        // The fee line appears only when the member covers part of the fee;
        // a $0 cover is a price-only order.
        ...(fee>0?[{name:"PayPal fees & handling",quantity:"1",category:"DIGITAL_GOODS",
         unit_amount:{currency_code:"USD",value:usd(fee)}}]:[])
      ]
    }]
  },"premium-onetime-"+claim.purchase_id);
  if(!ORDER_ID.test(created?.id||""))return asError("premium_paypal_order_unavailable",502);
  await signLedger(env,"premium_one_time_bind",{purchase_id:claim.purchase_id,paypal_order_id:created.id});
  return asJson({ok:true,id:created.id,purchase_id:claim.purchase_id,amount_cents:total,
    fee_cents:fee,cover_tip_cents:fee,price_cents:PREMIUM_ONE_TIME_CENTS,currency:"USD"});
}
async function capturePremiumOneTime(req,env){
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  const p=await readBody(req);
  if(!ORDER_ID.test(p.order_id||"")||
     typeof p.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(p.checkout_token))
    return asError("invalid_nonrecurring_capture");
  const lookup=await signLedger(env,"premium_one_time_get",{
    member_access_token:access,paypal_order_id:p.order_id,
    checkout_token_hash:await hash(p.checkout_token)
  });
  const intent=lookup.purchase;
  if(intent.status==="refunded")return asError("premium_purchase_refunded",409);
  if(intent.status==="captured"){
    const evidence=await verifyPremiumOneTimeCapture(env,p.order_id,intent);
    const result=await signLedger(env,"premium_one_time_finalize",evidence);
    return asJson({...result,order_id:p.order_id,capture_id:evidence.paypal_capture_id});
  }
  if(intent.status!=="created")return asError("premium_purchase_not_capturable",409);
  try{
    await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(p.order_id)+"/capture",
      "POST",{},"premium-capture-"+p.order_id);
  }catch(_){
    // If PayPal captured before a network timeout, read the provider first.
    // The browser must check status rather than create a second purchase.
    try{
      const evidence=await verifyPremiumOneTimeCapture(env,p.order_id,intent);
      const result=await signLedger(env,"premium_one_time_finalize",evidence);
      return asJson({...result,order_id:p.order_id,capture_id:evidence.paypal_capture_id});
    }catch(_){return asError("premium_capture_requires_receipt_review",502)}
  }
  const evidence=await verifyPremiumOneTimeCapture(env,p.order_id,intent);
  const result=await signLedger(env,"premium_one_time_finalize",evidence);
  return asJson({...result,order_id:p.order_id,capture_id:evidence.paypal_capture_id});
}
async function premiumOneTimeStatus(req,env){
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  return asJson(await signLedger(env,"premium_one_time_status",{member_access_token:access}));
}
async function verifyPremiumCaptureOwnership(env,purchase,captureId){
  if(!ORDER_ID.test(purchase?.paypal_order_id||"")||!ORDER_ID.test(captureId||""))
    throw Error("premium_capture_owner_unresolved");
  if(!Number.isSafeInteger(purchase.processing_fee_cents)||purchase.processing_fee_cents<0)
    throw Error("premium_capture_ownership_unverified");
  const total=purchase.amount_cents+purchase.processing_fee_cents;
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(purchase.paypal_order_id));
  const units=Array.isArray(order?.purchase_units)?order.purchase_units:[];
  const unit=units.length===1?units[0]:null;
  const captures=Array.isArray(unit?.payments?.captures)?unit.payments.captures:[];
  if(order?.id!==purchase.paypal_order_id||!unit
    ||unit.reference_id!=="ifund-premium-one-time"
    ||unit.custom_id!==purchase.custom_id
    ||unit.payee?.merchant_id!==purchase.provider_merchant_id
    ||unit.amount?.currency_code!=="USD"||cents(unit.amount.value)!==total
    ||captures.length!==1||captures[0]?.id!==captureId)
    throw Error("premium_capture_ownership_unverified");
  return true;
}
async function premiumOneTimeWebhook(payload,env){
  // Refunds and already-completed purchases must reconcile after enrollment
  // is paused. Never abandon financial events when a feature flag is turned off.
  if(env.IFUND_PAYPAL_MODE!=="live"||
     (env.IFUND_PREMIUM_ONE_TIME_ENABLED!=="true"&&
      env.IFUND_PREMIUM_ONE_TIME_RECONCILIATION_ENABLED!=="true"))return null;
  const kind=String(payload.event_type||"");
  if(kind==="PAYMENT.CAPTURE.COMPLETED"){
    const orderId=payload.resource?.supplementary_data?.related_ids?.order_id;
    if(!ORDER_ID.test(orderId||""))return null;
    let claim;
    try{claim=await signLedger(env,"premium_one_time_lookup",{paypal_order_id:orderId})}
    catch(_){return null}
    // A delayed capture notification must never revive a refunded/reversed
    // purchase. Verify it identifies the same immutable capture and acknowledge.
    if(["refunded","reversed"].includes(claim.purchase.status)){
      if(payload.resource?.id!==claim.purchase.paypal_capture_id)
        return asError("premium_stale_capture_identity_mismatch",409);
      return asJson({ok:true,ignored:true,reason:"purchase_already_reversed"});
    }
    const proof=await verifyPremiumOneTimeCapture(env,orderId,claim.purchase);
    if(payload.resource?.id!==proof.paypal_capture_id)
      return asError("premium_capture_webhook_mismatch",409);
    const record=await signLedger(env,"premium_one_time_finalize",proof);
    return asJson({...record,recorded:true});
  }
  if(kind==="PAYMENT.CAPTURE.REFUNDED"){
    const refundId=payload.resource?.id;
    if(!ORDER_ID.test(refundId||""))return null;
    // Read the immutable PayPal refund: webhooks may omit capture_id, and
    // PayPal can expose it through the refund's supplementary related_ids.
    const receipt=await paypal(env,"/v2/payments/refunds/"+encodeURIComponent(refundId));
    const captureId=receipt?.supplementary_data?.related_ids?.capture_id||
      payload.resource?.supplementary_data?.related_ids?.capture_id;
    if(!ORDER_ID.test(captureId||""))return null;
    const eventCapture=payload.resource?.supplementary_data?.related_ids?.capture_id;
    if(eventCapture&&eventCapture!==captureId)
      return asError("premium_refund_capture_identity_conflict",409);
    let claim;
    try{claim=await signLedger(env,"premium_one_time_lookup_capture",{paypal_capture_id:captureId})}
    catch(_){return null}
    // A refund returns the full amount the member paid (Premium price +
    // the donor-chosen fee cover), not the price alone.
    const purchaseTotal=Number.isSafeInteger(claim.purchase.processing_fee_cents)&&claim.purchase.processing_fee_cents>=0
      ? claim.purchase.amount_cents+claim.purchase.processing_fee_cents : null;
    if(purchaseTotal===null||receipt?.id!==refundId||receipt.status!=="COMPLETED"||
      receipt.amount?.currency_code!=="USD"||
      cents(receipt.amount.value)!==purchaseTotal)
      return asError("premium_refund_receipt_unverified",409);
    await verifyPremiumCaptureOwnership(env,claim.purchase,captureId);
    const record=await signLedger(env,"premium_one_time_refund",{
      paypal_capture_id:captureId,paypal_refund_id:refundId,
      merchant_id:claim.purchase.provider_merchant_id
    });
    return asJson({...record,recorded:true});
  }
  if(kind==="PAYMENT.CAPTURE.REVERSED"){
    const captureId=payload.resource?.id,eventId=payload.id;
    if(!ORDER_ID.test(captureId||"")||!PAYPAL_EVENT_ID.test(eventId||""))
      return null;
    let claim;
    try{claim=await signLedger(env,"premium_one_time_lookup_capture",{paypal_capture_id:captureId})}
    catch(_){return null}
    const amount=payload.resource?.amount;
    // A reversal reverses the full amount the member paid (Premium price +
    // the donor-chosen fee cover), not the price alone.
    const purchaseTotal=Number.isSafeInteger(claim.purchase.processing_fee_cents)&&claim.purchase.processing_fee_cents>=0
      ? claim.purchase.amount_cents+claim.purchase.processing_fee_cents : null;
    if(purchaseTotal===null||amount?.currency_code!=="USD"||cents(amount.value)!==purchaseTotal)
      return asError("premium_reversal_amount_unverified",409);
    await verifyPremiumCaptureOwnership(env,claim.purchase,captureId);
    const result=await signLedger(env,"premium_one_time_reverse",{
      paypal_capture_id:captureId,paypal_reversal_event_id:eventId,
      merchant_id:claim.purchase.provider_merchant_id
    });
    return asJson({...result,recorded:true});
  }
  return null;
}
// Planet purchases: fixed packs of points at $1 each, no cash value, no
// auto-renewal. Unlike donations/Premium there is NO fee cover: the member
// pays exactly planets*100, processing_fee_cents is always 0, and IFund
// absorbs the provider fee (computed fee recorded at begin, actual provider
// fee recorded at finalize). Never enters donation totals or subscriptions.
const PLANET_PACKS=Object.freeze([5,10,25,50]);
const PLANET_UNIT_CENTS=100;
const PLANET_REFERENCE_ID="ifund-planet-purchase";
function planetPurchaseEnabled(env) {
  return env.IFUND_PLANET_PURCHASE_ENABLED==="true" &&
    env.IFUND_PAYMENTS_ENABLED==="true" && env.IFUND_PAYPAL_MODE==="live";
}
async function planetPurchaseReadiness(env,req){
  if(!planetPurchaseEnabled(env))return {ready:false};
  // First live acceptance is restricted to verified super administrators.
  // A public request never advertises an available planet checkout.
  if(env.IFUND_PLANET_PURCHASE_TEST_ONLY==="true"){
    const token=memberToken(req);
    if(!token)return {ready:false};
    const check=await signLedger(env,"planet_purchase_test_eligible",{member_access_token:token}).catch(()=>null);
    if(check?.eligible!==true)return {ready:false};
  }
  const webhookId=await getSecret(env.PAYPAL_WEBHOOK_ID);
  if(!webhookId)return {ready:false};
  const [atomic,edge,hook]=await Promise.all([
    subscriptionAtomicReadiness(env),
    signLedger(env,"planet_purchase_readiness",{}).catch(()=>null),
    paypal(env,"/v1/notifications/webhooks/"+encodeURIComponent(webhookId)).catch(()=>null)
  ]);
  const events=new Set(Array.isArray(hook?.event_types)?hook.event_types.map(x=>x?.name):[]);
  const webhookReady=hook?.id===webhookId&&typeof hook?.url==="string"&&
    ["PAYMENT.CAPTURE.COMPLETED","PAYMENT.CAPTURE.REFUNDED","PAYMENT.CAPTURE.REVERSED"].every(x=>events.has(x)||events.has("*"));
  return {ready:atomic.ready===true&&Boolean(atomic.merchant_id)&&
     edge?.enabled===true&&edge?.version===1&&webhookReady,
     merchant_id:atomic.merchant_id};
}
function planetPurchaseTotal(purchase){
  // The verified receipt is exactly planets*$1: no fee cover is ever added.
  if(!PLANET_PACKS.includes(purchase?.planets))return null;
  if(purchase.processing_fee_cents!==undefined&&purchase.processing_fee_cents!==null
    &&purchase.processing_fee_cents!==0)return null;
  return purchase.planets*PLANET_UNIT_CENTS;
}
async function verifyPlanetPurchaseCapture(env,orderId,intent){
  const atomic=await subscriptionAtomicReadiness(env);
  if(!atomic.ready||!atomic.merchant_id)throw Error("planet_merchant_unverified");
  if(intent.paypal_order_id!==orderId||["refunded","reversed"].includes(intent.status))
    throw Error("planet_purchase_identity_unverified");
  const total=planetPurchaseTotal(intent);
  if(total===null)throw Error("planet_receipt_unverified");
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(orderId));
  const units=Array.isArray(order?.purchase_units)?order.purchase_units:[];
  const unit=units.length===1?units[0]:null;
  const captures=Array.isArray(unit?.payments?.captures)?unit.payments.captures:[];
  const capture=captures.length===1?captures[0]:null;
  const items=Array.isArray(unit?.items)?unit.items:null;
  if(order?.id!==orderId||order.status!=="COMPLETED"||!unit
    ||unit.custom_id!==intent.custom_id||unit.reference_id!==PLANET_REFERENCE_ID
    ||(unit.payee?.merchant_id||capture?.payee?.merchant_id)!==atomic.merchant_id
    ||(unit.payee?.merchant_id&&capture?.payee?.merchant_id&&unit.payee.merchant_id!==capture.payee.merchant_id)
    ||unit.amount?.currency_code!=="USD"||cents(unit.amount.value)!==total
    ||capture?.status!=="COMPLETED"||!ORDER_ID.test(capture.id||"")
    ||capture.amount?.currency_code!=="USD"||cents(capture.amount.value)!==total
    ||(capture.seller_receivable_breakdown?.gross_amount &&
      (capture.seller_receivable_breakdown.gross_amount.currency_code!=="USD"||
       cents(capture.seller_receivable_breakdown.gross_amount.value)!==total))
    ||(capture.payee?.merchant_id&&capture.payee.merchant_id!==atomic.merchant_id)
    // When PayPal echoes the line item it must be the exact pack: quantity
    // planets at $1.00, digital goods, no fee line.
    ||(items!==null&&(items.length!==1||Number(items[0]?.quantity)!==intent.planets
      ||items[0]?.category!=="DIGITAL_GOODS"
      ||items[0]?.unit_amount?.currency_code!=="USD"
      ||cents(items[0]?.unit_amount?.value)!==PLANET_UNIT_CENTS)))
    throw Error("planet_receipt_unverified");
  const capturedAt=new Date(capture.create_time||"");
  if(!Number.isFinite(capturedAt.getTime())||
    capturedAt.getTime()>Date.now()+300000||capturedAt.getTime()<Date.now()-7*86400000)
    throw Error("planet_capture_timestamp_invalid");
  return {purchase_id:intent.id,paypal_order_id:orderId,paypal_capture_id:capture.id,
    merchant_id:atomic.merchant_id,captured_at:capturedAt.toISOString(),custom_id:intent.custom_id,
    provider_fee_cents:captureProviderFeeCents(capture)};
}
function planetCheckoutFailure(error,phase="start"){
  if(error?.code==="payload_too_large")return asError("payload_too_large",413);
  // Forward only stable reason categories. Do not reflect provider payloads,
  // credentials, payment details or member identities in a public error.
  if(error?.message==="ledger_rejected"){
    if(error.status===401||error.status===403)
      return asError("planet_verified_member_required",403);
    if(error.status===409)return asError("planet_existing_purchase_review_required",409);
  }
  if(error?.message==="paypal_request_failed"){
    if(error.status===422)return asError("planet_provider_payment_unavailable",422);
    if(error.status===401||error.status===403)
      return asError("planet_merchant_authorization_unavailable",503);
  }
  return phase==="capture"
    ?asError("planet_capture_requires_receipt_review",503)
    :asError("planet_purchase_start_unavailable",503);
}
async function startPlanetPurchase(req,env){
  const readiness=await planetPurchaseReadiness(env,req);
  if(!readiness.ready)return asError("planet_purchase_merchant_not_ready",503);
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  const p=await readBody(req);
  // Fixed packs only, exactly planets*$1. Any client-sent price/total must
  // match that; a fee cover is never accepted (IFund absorbs the fee).
  if(!INTENT.test(p.request_key||"")||!["paypal","card","googlepay"].includes(p.payment_channel)
    ||!PLANET_PACKS.includes(p.planets)
    ||(p.amount_cents!==undefined&&p.amount_cents!==p.planets*PLANET_UNIT_CENTS)
    ||(p.total_cents!==undefined&&p.total_cents!==p.planets*PLANET_UNIT_CENTS)
    ||(p.currency!==undefined&&p.currency!=="USD")
    ||(p.cover_tip_cents!==undefined&&p.cover_tip_cents!==0)
    ||(p.processing_fee_cents!==undefined&&p.processing_fee_cents!==0)
    ||typeof p.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(p.checkout_token))
    return asError("invalid_planet_purchase");
  const total=p.planets*PLANET_UNIT_CENTS;
  const computedFee=paypalFeeCents(env,total);
  // Only the checkout-token HASH reaches the ledger; the raw token and the
  // member session are never persisted.
  const claim=await signLedger(env,"planet_purchase_begin",{
    member_access_token:access,request_key:p.request_key,
    checkout_token_hash:await hash(p.checkout_token),
    payment_channel:p.payment_channel,planets:p.planets,
    amount_cents:total,total_cents:total,processing_fee_cents:0,
    computed_fee_cents:computedFee,currency:"USD",environment:"live"
  });
  const purchaseId=claim.purchase_id||claim.id;
  const boundOrder=claim.order_id||claim.paypal_order_id;
  if(boundOrder){
    // A completed bind is authoritative. Never create another PayPal order
    // after a timeout or retry with the same request key.
    if(claim.status!=="created"||!ORDER_ID.test(boundOrder)||!UUID.test(purchaseId||""))
      return asError("planet_purchase_requires_reconciliation",409);
    return asJson({ok:true,id:boundOrder,purchase_id:purchaseId,planets:p.planets,
      amount_cents:total,total_cents:total,fee_cents:0,cover_tip_cents:0,
      unit_amount_cents:PLANET_UNIT_CENTS,currency:"USD"});
  }
  if(!UUID.test(purchaseId||"")||typeof claim.custom_id!=="string"||!claim.custom_id)
    return asError("planet_purchase_start_unavailable",503);
  const created=await paypal(env,"/v2/checkout/orders","POST",{
    intent:"CAPTURE",purchase_units:[{
      reference_id:PLANET_REFERENCE_ID,custom_id:claim.custom_id,
      description:"Interplanetary Fund planets — points with no cash value, no auto-renewal",
      amount:{currency_code:"USD",value:usd(total),breakdown:{item_total:{currency_code:"USD",value:usd(total)}}},
      items:[
        {name:"Interplanetary Fund planets (points, no cash value)",
         quantity:String(p.planets),category:"DIGITAL_GOODS",
         unit_amount:{currency_code:"USD",value:usd(PLANET_UNIT_CENTS)}}
      ]
    }]
  },"planet-purchase-"+purchaseId);
  if(!ORDER_ID.test(created?.id||""))return asError("planet_paypal_order_unavailable",502);
  await signLedger(env,"planet_purchase_bind",{purchase_id:purchaseId,paypal_order_id:created.id});
  return asJson({ok:true,id:created.id,purchase_id:purchaseId,planets:p.planets,
    amount_cents:total,total_cents:total,fee_cents:0,cover_tip_cents:0,
    unit_amount_cents:PLANET_UNIT_CENTS,currency:"USD"});
}
async function capturePlanetPurchase(req,env){
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  const p=await readBody(req);
  if(!ORDER_ID.test(p.order_id||"")||
     typeof p.checkout_token!=="string"||!/^[a-f0-9]{64}$/.test(p.checkout_token))
    return asError("invalid_planet_capture");
  // Ledger get proves owner + checkout token before any provider capture.
  const lookup=await signLedger(env,"planet_purchase_get",{
    member_access_token:access,paypal_order_id:p.order_id,
    checkout_token_hash:await hash(p.checkout_token)
  });
  const intent=lookup.purchase;
  if(["refunded","reversed"].includes(intent.status))return asError("planet_purchase_refunded",409);
  const finish=async()=>{
    const evidence=await verifyPlanetPurchaseCapture(env,p.order_id,intent);
    const result=await signLedger(env,"planet_purchase_finalize",evidence);
    return asJson({...result,order_id:p.order_id,capture_id:evidence.paypal_capture_id,
      planets:intent.planets,amount_cents:intent.planets*PLANET_UNIT_CENTS,currency:"USD"});
  };
  // Idempotent replay: an already-captured purchase re-verifies the receipt
  // and re-finalizes (the RPC reports duplicate) without capturing again.
  if(intent.status==="captured")return finish();
  if(intent.status!=="created")return asError("planet_purchase_not_capturable",409);
  try{
    await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(p.order_id)+"/capture",
      "POST",{},"planet-capture-"+p.order_id);
  }catch(_){
    // If PayPal captured before a network timeout, read the provider first.
    // The browser must check status rather than create a second purchase.
    try{return await finish()}
    catch(_){return asError("planet_capture_requires_receipt_review",502)}
  }
  return finish();
}
async function planetPurchaseStatus(req,env){
  const access=memberToken(req);
  if(!access)return asError("sign_in_required",401);
  return asJson(await signLedger(env,"planet_purchase_status",{member_access_token:access}));
}
async function verifyPlanetCaptureOwnership(env,purchase,captureId){
  if(!ORDER_ID.test(purchase?.paypal_order_id||"")||!ORDER_ID.test(captureId||""))
    throw Error("planet_capture_owner_unresolved");
  const total=planetPurchaseTotal(purchase);
  if(total===null)throw Error("planet_capture_ownership_unverified");
  const order=await paypal(env,"/v2/checkout/orders/"+encodeURIComponent(purchase.paypal_order_id));
  const units=Array.isArray(order?.purchase_units)?order.purchase_units:[];
  const unit=units.length===1?units[0]:null;
  const captures=Array.isArray(unit?.payments?.captures)?unit.payments.captures:[];
  if(order?.id!==purchase.paypal_order_id||!unit
    ||unit.reference_id!==PLANET_REFERENCE_ID
    ||unit.custom_id!==purchase.custom_id
    ||(unit.payee?.merchant_id||captures[0]?.payee?.merchant_id)!==purchase.provider_merchant_id
    ||(unit.payee?.merchant_id&&captures[0]?.payee?.merchant_id
      &&unit.payee.merchant_id!==captures[0].payee.merchant_id)
    ||unit.amount?.currency_code!=="USD"||cents(unit.amount.value)!==total
    ||captures.length!==1||captures[0]?.id!==captureId)
    throw Error("planet_capture_ownership_unverified");
  return true;
}
async function planetPurchaseWebhook(payload,env){
  // Refunds, reversals and already-paid captures must reconcile after sales
  // are paused: the reconciliation flag alone keeps this handler live.
  // Never abandon financial events when a feature flag is turned off.
  if(env.IFUND_PAYPAL_MODE!=="live"||
     (env.IFUND_PLANET_PURCHASE_ENABLED!=="true"&&
      env.IFUND_PLANET_PURCHASE_RECONCILIATION_ENABLED!=="true"))return null;
  const kind=String(payload.event_type||"");
  if(kind==="PAYMENT.CAPTURE.COMPLETED"){
    const orderId=payload.resource?.supplementary_data?.related_ids?.order_id;
    if(!ORDER_ID.test(orderId||""))return null;
    let claim;
    try{claim=await signLedger(env,"planet_purchase_lookup",{paypal_order_id:orderId})}
    catch(_){return null}
    // A delayed capture notification must never revive a refunded/reversed
    // purchase. Verify it identifies the same immutable capture and acknowledge.
    if(["refunded","reversed"].includes(claim.purchase.status)){
      if(payload.resource?.id!==claim.purchase.paypal_capture_id)
        return asError("planet_stale_capture_identity_mismatch",409);
      return asJson({ok:true,ignored:true,reason:"purchase_already_reversed"});
    }
    const proof=await verifyPlanetPurchaseCapture(env,orderId,claim.purchase);
    if(payload.resource?.id!==proof.paypal_capture_id)
      return asError("planet_capture_webhook_mismatch",409);
    const record=await signLedger(env,"planet_purchase_finalize",proof);
    return asJson({...record,recorded:true});
  }
  if(kind==="PAYMENT.CAPTURE.REFUNDED"){
    const refundId=payload.resource?.id;
    if(!ORDER_ID.test(refundId||""))return null;
    // Read the immutable PayPal refund: webhooks may omit capture_id, and
    // PayPal can expose it through the refund's supplementary related_ids.
    const receipt=await paypal(env,"/v2/payments/refunds/"+encodeURIComponent(refundId));
    const captureId=receipt?.supplementary_data?.related_ids?.capture_id||
      payload.resource?.supplementary_data?.related_ids?.capture_id;
    if(!ORDER_ID.test(captureId||""))return null;
    const eventCapture=payload.resource?.supplementary_data?.related_ids?.capture_id;
    if(eventCapture&&eventCapture!==captureId)
      return asError("planet_refund_capture_identity_conflict",409);
    let claim;
    try{claim=await signLedger(env,"planet_purchase_lookup_capture",{paypal_capture_id:captureId})}
    catch(_){return null}
    // A refund returns the full amount the member paid (planets*$1, no fee
    // cover was ever charged); a partial refund never reconciles here.
    const purchaseTotal=planetPurchaseTotal(claim.purchase);
    if(purchaseTotal===null||receipt?.id!==refundId||receipt.status!=="COMPLETED"||
      receipt.amount?.currency_code!=="USD"||
      cents(receipt.amount.value)!==purchaseTotal)
      return asError("planet_refund_receipt_unverified",409);
    await verifyPlanetCaptureOwnership(env,claim.purchase,captureId);
    const record=await signLedger(env,"planet_purchase_refund",{
      paypal_capture_id:captureId,paypal_refund_id:refundId,
      merchant_id:claim.purchase.provider_merchant_id
    });
    return asJson({...record,recorded:true});
  }
  if(kind==="PAYMENT.CAPTURE.REVERSED"){
    const captureId=payload.resource?.id,eventId=payload.id;
    if(!ORDER_ID.test(captureId||"")||!PAYPAL_EVENT_ID.test(eventId||""))
      return null;
    let claim;
    try{claim=await signLedger(env,"planet_purchase_lookup_capture",{paypal_capture_id:captureId})}
    catch(_){return null}
    const amount=payload.resource?.amount;
    // A reversal reverses the full amount the member paid (planets*$1).
    const purchaseTotal=planetPurchaseTotal(claim.purchase);
    if(purchaseTotal===null||amount?.currency_code!=="USD"||cents(amount.value)!==purchaseTotal)
      return asError("planet_reversal_amount_unverified",409);
    await verifyPlanetCaptureOwnership(env,claim.purchase,captureId);
    const result=await signLedger(env,"planet_purchase_reverse",{
      paypal_capture_id:captureId,paypal_reversal_event_id:eventId,
      merchant_id:claim.purchase.provider_merchant_id
    });
    return asJson({...result,recorded:true});
  }
  return null;
}
async function paymentsFetch(request,env) {
    const url=new URL(request.url),origin=request.headers.get("origin")||"";
    const permitted=String(env.IFUND_ALLOWED_ORIGINS||"").split(",").map(x=>x.trim()).filter(Boolean);
    const cors=permitted.includes(origin)?{"access-control-allow-origin":origin,"vary":"Origin",
      "access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Content-Type,Authorization"}:{};
    if(request.method==="OPTIONS")return new Response(null,{status:permitted.includes(origin)?204:403,headers:cors});
    const path=url.pathname;
    if(path==="/api/payments/health")return asJson({ok:true,service:"ifund-payments",release:IFUND_WORKER_RELEASE,enabled:env.IFUND_PAYMENTS_ENABLED==="true",
      mode:env.IFUND_PAYPAL_MODE||"unset",version:"verified-ledger-v1",
      payout_execution_enabled:env.IFUND_PAYOUT_EXECUTION_ENABLED==="true"},200,cors);
    if(path==="/api/payments/payouts/readiness"&&request.method==="GET"){
      try{
        const readiness=await payoutReadiness(env);
        const response=asJson(readiness,200,cors);
        response.headers.set("x-ifund-payouts-scope",readiness.payouts_scope?"present":"missing");
        response.headers.set("x-ifund-payout-webhook",readiness.payout_webhook_ready?"ready":"missing");
        return response;
      }catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"payout_readiness_unavailable",code:"payout_readiness_unavailable"},503,cors)}
    }
    if(path==="/api/payments/payouts/execute"&&request.method==="POST"){
      // Explicit, independent production authorization is required for money movement.
      // Absence of this binding MUST fail closed, even when donations are live.
      if(env.IFUND_PAYOUT_EXECUTION_ENABLED!=="true")
        return asJson({ok:false,error:"payout_execution_disabled",code:"payout_execution_disabled"},503,cors);
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await executePayout(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"payout_execution_unavailable",code:"payout_execution_unavailable"},503,cors)}
    }
    if(path==="/api/payments/payouts/reconcile"&&request.method==="POST"){
      // Never route a read/reconcile request through executePayout: that path
      // can CREATE a new real-money payout. Await an independently accepted
      // authenticated reconciliation-only contract before enabling this route.
      return asJson({ok:false,error:"payout_reconcile_only_contract_unavailable",code:"payout_reconcile_only_contract_unavailable"},503,cors);
    }
    // Non-mutating provider readiness check. It never grants entitlement or
    // attempts payment; expose booleans only, never merchant/secret identifiers.
    // Separate nonrenewing Premium purchase routes. Explicit flag and the same
    // atomic signed financial broker must both be ready before creating money.
    if(path==="/api/payments/premium-one-time/readiness"&&request.method==="GET"){
      try{const r=await premiumOneTimeReadiness(env,request);
        return asJson({ok:true,ready:r.ready===true,amount_cents:499,currency:"USD",
          duration:"one_month",auto_renews:false,guest_card_eligible:"provider_decides"},200,cors);
      }catch(_){return asJson({ok:true,ready:false,auto_renews:false},200,cors)}
    }
    if(path==="/api/payments/premium-one-time/status"&&request.method==="GET"){
      try{const response=await premiumOneTimeStatus(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"premium_purchase_status_unavailable",code:"premium_purchase_status_unavailable"},503,cors)}
    }
    if(path==="/api/payments/premium-one-time/create-order"&&request.method==="POST"){
      if(!premiumOneTimeEnabled(env)||!permitted.includes(origin))
        return asJson({ok:false,error:"premium_one_time_unavailable",code:"premium_one_time_unavailable"},503,cors);
      try{const response=await startPremiumOneTime(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){const response=premiumCheckoutFailure(error,"start");for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
    }
    if(path==="/api/payments/premium-one-time/capture-order"&&request.method==="POST"){
      if(!premiumOneTimeEnabled(env)||!permitted.includes(origin))
        return asJson({ok:false,error:"premium_one_time_unavailable",code:"premium_one_time_unavailable"},503,cors);
      try{const response=await capturePremiumOneTime(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){const response=premiumCheckoutFailure(error,"capture");for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
    }
    // Planet pack purchase routes. Explicit flag and the same atomic signed
    // financial broker must both be ready before creating money.
    if(path==="/api/payments/planets/readiness"&&request.method==="GET"){
      try{const r=await planetPurchaseReadiness(env,request);
        return asJson({ok:true,ready:r.ready===true,unit_amount_cents:100,
          packs:[...PLANET_PACKS],currency:"USD",auto_renews:false},200,cors);
      }catch(_){return asJson({ok:true,ready:false,unit_amount_cents:100,
        packs:[...PLANET_PACKS],currency:"USD",auto_renews:false},200,cors)}
    }
    if(path==="/api/payments/planets/status"&&request.method==="GET"){
      try{const response=await planetPurchaseStatus(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"planet_purchase_status_unavailable",code:"planet_purchase_status_unavailable"},503,cors)}
    }
    if(path==="/api/payments/planets/create-order"&&request.method==="POST"){
      if(!planetPurchaseEnabled(env)||!permitted.includes(origin))
        return asJson({ok:false,error:"planet_purchase_unavailable",code:"planet_purchase_unavailable"},503,cors);
      try{const response=await startPlanetPurchase(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){const response=planetCheckoutFailure(error,"start");for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
    }
    if(path==="/api/payments/planets/capture-order"&&request.method==="POST"){
      if(!planetPurchaseEnabled(env)||!permitted.includes(origin))
        return asJson({ok:false,error:"planet_purchase_unavailable",code:"planet_purchase_unavailable"},503,cors);
      try{const response=await capturePlanetPurchase(request,env);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
      }catch(error){const response=planetCheckoutFailure(error,"capture");for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
    }
    if(path==="/api/payments/platform-support/create-order"&&request.method==="POST"){
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await createPlatformSupportOrder(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"platform_support_start_unavailable",code:"platform_support_start_unavailable"},503,cors)}
    }
    if(path==="/api/payments/platform-support/capture-order"&&request.method==="POST"){
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await capturePlatformSupportOrder(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"platform_support_capture_failed_check_receipt_before_retry",code:"platform_support_capture_failed_check_receipt_before_retry"},502,cors)}
    }
    if(path==="/api/payments/subscriptions/provider-readiness"&&request.method==="GET"){
      if(env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:true,live:false,plan_ready:false,webhook_ready:false,atomic_ready:false},200,cors);
      try{
        const webhookId=await getSecret(env.PAYPAL_WEBHOOK_ID);
        const registry=subscriptionPlanRegistry(env);
        const [providerPlans,hook,atomic]=await Promise.all([
          Promise.all(registry.map(known=>
            paypal(env,"/v1/billing/plans/"+encodeURIComponent(known.plan_id)).catch(()=>null))),
          webhookId?paypal(env,"/v1/notifications/webhooks/"+encodeURIComponent(webhookId)).catch(()=>null):null,
          subscriptionAtomicReadiness(env)
        ]);
        const contractFor=(tier,interval)=>{
          const index=registry.findIndex(k=>k.tier===tier&&k.interval===interval);
          return index<0?{ready:false,trial:null}:basicPlanContract(providerPlans[index],registry[index]);
        };
        const monthlyPlan=providerPlans[0],annualPlan=providerPlans[1];
        const names=new Set(Array.isArray(hook?.event_types)?hook.event_types.map(x=>x?.name):[]);
        const webhookReady=Boolean(webhookId&&hook?.id===webhookId&&
          typeof hook?.url==="string"&&
          [...SUBSCRIPTION_EVENTS].every(name=>names.has(name)||names.has("*")));
        const monthlyContract=contractFor("basic","monthly");
        const annualContract=contractFor("basic","annual");
        const unlimitedMonthlyContract=contractFor("unlimited","monthly");
        const unlimitedAnnualContract=contractFor("unlimited","annual");
        const monthlyPlanReady=monthlyContract.ready;
        const annualPlanReady=annualContract.ready;
        const planReady=monthlyPlanReady&&annualPlanReady;
        const monthlyPurchaseReady=monthlyPlanReady&&webhookReady&&atomic.ready===true;
        const annualPurchaseReady=annualPlanReady&&webhookReady&&atomic.ready===true;
        return asJson({ok:true,live:true,plan_ready:planReady,
          monthly_plan_ready:monthlyPlanReady,annual_plan_ready:annualPlanReady,
          monthly_trial:monthlyContract.trial,annual_trial:annualContract.trial,
          monthly_trial_days:registry[0].trial_days,
          unlimited_monthly_plan_ready:unlimitedMonthlyContract.ready,
          unlimited_annual_plan_ready:unlimitedAnnualContract.ready,
          unlimited_monthly_purchase_ready:unlimitedMonthlyContract.ready&&webhookReady&&atomic.ready===true,
          unlimited_annual_purchase_ready:unlimitedAnnualContract.ready&&webhookReady&&atomic.ready===true,
          webhook_ready:webhookReady,atomic_ready:atomic.ready===true,
          monthly_purchase_ready:monthlyPurchaseReady,
          annual_purchase_ready:annualPurchaseReady,
          purchase_ready:monthlyPurchaseReady||annualPurchaseReady},200,cors);
      }catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_provider_readiness_unavailable",code:"subscription_provider_readiness_unavailable"},503,cors)}
    }
    if(path==="/api/payments/subscriptions/plans"&&request.method==="GET"){
      try{const response=asJson(await subscriptionPlans(env),200,cors);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_status_unavailable",code:"subscription_status_unavailable"},503,cors)}
    }
    if(path==="/api/payments/subscriptions/status"&&request.method==="GET"){
      try{const response=await subscriptionStatus(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_status_unavailable",code:"subscription_status_unavailable"},503,cors)}
    }
    if(path==="/api/payments/subscriptions/start"&&request.method==="POST"){
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await startSubscription(request,env,origin);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_start_unavailable",code:"subscription_start_unavailable"},503,cors)}
    }
    if(path==="/api/payments/subscriptions/confirm"&&request.method==="POST"){
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await confirmSubscription(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_confirmation_unavailable",code:"subscription_confirmation_unavailable"},503,cors)}
    }
    if(path==="/api/payments/subscriptions/cancel"&&request.method==="POST"){
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await cancelSubscription(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"subscription_cancellation_unavailable",code:"subscription_cancellation_unavailable"},503,cors)}
    }
    if(path.startsWith("/api/payments/saved-methods")){
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      if(request.method==="POST"&&!permitted.includes(origin))
        return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{
        let response=null;
        if(path==="/api/payments/saved-methods"&&request.method==="GET")
          response=await savedMethodList(request,env);
        else if(path==="/api/payments/saved-methods/setup-token"&&request.method==="POST")
          response=await savedMethodSetupToken(request,env);
        else if(path==="/api/payments/saved-methods/exchange"&&request.method==="POST")
          response=await savedMethodExchange(request,env);
        else if(path==="/api/payments/saved-methods/delete"&&request.method==="POST")
          response=await savedMethodDelete(request,env);
        else if(path==="/api/payments/saved-methods/default"&&request.method==="POST")
          response=await savedMethodSetDefault(request,env);
        if(!response)return asJson({ok:false,error:"not_found",code:"not_found"},404,cors);
        for(const [k,v] of Object.entries(cors))response.headers.set(k,v);
        return response;
      }catch(error){const response=savedMethodFailure(error);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
    }
    if(path==="/api/payments/webhook"&&request.method==="POST") {
      // This provider client uses LIVE endpoints; reject sandbox/live mismatch.
      // Keep live notifications available when new checkouts are paused.
      if(env.IFUND_PAYPAL_MODE!=="live")
        return asError("webhook_environment_unavailable",503);
      try {return await webhook(request,env)}catch(error) {
        if(error?.code==="payload_too_large")return asError("payload_too_large",413);
        // PayPal redelivers on 503; Retry-After spaces the redelivery.
        return asJson({ok:false,error:"webhook_retry_required",code:"webhook_retry_required"},503,{"retry-after":"60"});
      }
    }
    if(path==="/api/payments/capture-order"&&request.method==="POST") {
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      // Webhook verification stays available while payments are paused, but
      // a paused payment switch must never allow another provider capture.
      if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
        return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
      try {const response=await captureOrder(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"capture_failed_check_receipt_before_retry",code:"capture_failed_check_receipt_before_retry"},502,cors)}
    }
    if(env.IFUND_PAYMENTS_ENABLED!=="true"||env.IFUND_PAYPAL_MODE!=="live")
      return asJson({ok:false,error:"payments_disabled",code:"payments_disabled"},503,cors);
    if(path==="/api/payments/config"&&request.method==="GET"){
      try{
        // The processing-fee schedule is server-configured and returned here
        // so checkout can display the exact fee before the donor approves
        // (Google Pay shows its total before the order is created). The rate
        // is never hardcoded in the frontend; the create-order response stays
        // authoritative and the dialogs validate against it.
        const fee=paypalFeeConfig(env);
        return asJson({ok:true,client_id:await getSecret(env.PAYPAL_CLIENT_ID),environment:"live",currency:"USD",
          processing_fee:{percent:fee.percent,fixed_cents:fee.fixedCents}},200,cors);
      }
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"paypal_config_unavailable",code:"paypal_config_unavailable"},503,cors)}
    }
    if(path==="/api/payments/create-order"&&request.method==="POST"){
      if(!permitted.includes(origin))return asJson({ok:false,error:"origin_not_allowed",code:"origin_not_allowed"},403,cors);
      try{const response=await createOrder(request,env);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response}
      catch(error){return transportFailure(error,cors)||asJson({ok:false,error:"checkout_start_unavailable",code:"checkout_start_unavailable"},503,cors)}
    }
    return asJson({ok:false,error:"not_found",code:"not_found"},404,cors);
}
// Known routes and their methods, for uniform 405/Allow and content-free
// structured logs. Unknown paths are logged as /not-found only: a
// caller-supplied path could carry member text or a token.
const PAYMENTS_ROUTES={
  "/api/payments/health":["GET","HEAD"],
  "/api/payments/payouts/readiness":["GET"],
  "/api/payments/payouts/execute":["POST"],
  "/api/payments/payouts/reconcile":["POST"],
  "/api/payments/premium-one-time/readiness":["GET"],
  "/api/payments/premium-one-time/status":["GET"],
  "/api/payments/premium-one-time/create-order":["POST"],
  "/api/payments/premium-one-time/capture-order":["POST"],
  "/api/payments/planets/readiness":["GET"],
  "/api/payments/planets/status":["GET"],
  "/api/payments/planets/create-order":["POST"],
  "/api/payments/planets/capture-order":["POST"],
  "/api/payments/platform-support/create-order":["POST"],
  "/api/payments/platform-support/capture-order":["POST"],
  "/api/payments/subscriptions/provider-readiness":["GET"],
  "/api/payments/subscriptions/plans":["GET"],
  "/api/payments/subscriptions/status":["GET"],
  "/api/payments/subscriptions/start":["POST"],
  "/api/payments/subscriptions/confirm":["POST"],
  "/api/payments/subscriptions/cancel":["POST"],
  "/api/payments/saved-methods":["GET"],
  "/api/payments/saved-methods/setup-token":["POST"],
  "/api/payments/saved-methods/exchange":["POST"],
  "/api/payments/saved-methods/delete":["POST"],
  "/api/payments/saved-methods/default":["POST"],
  "/api/payments/webhook":["POST"],
  "/api/payments/capture-order":["POST"],
  "/api/payments/config":["GET"],
  "/api/payments/create-order":["POST"],
};
export default {
  async fetch(request,env) {
    const started=Date.now();
    const supplied=request.headers.get("x-request-id")||"";
    const requestId=/^[A-Za-z0-9._-]{8,64}$/.test(supplied)?supplied:crypto.randomUUID();
    const path=new URL(request.url).pathname;
    const known=Object.hasOwn(PAYMENTS_ROUTES,path);
    let response;
    try{
      if(known&&request.method!=="OPTIONS"&&!PAYMENTS_ROUTES[path].includes(request.method)){
        response=asJson({ok:false,error:"method_not_allowed",code:"method_not_allowed"},405,
          {allow:PAYMENTS_ROUTES[path].join(", ")});
      }else{
        response=await paymentsFetch(request,env);
      }
    }catch(_){
      response=asJson({ok:false,error:"service_unavailable",code:"service_unavailable"},503);
    }
    const headers={};
    response.headers.forEach((value,name)=>{headers[name]=value});
    headers["x-request-id"]=requestId;
    headers["x-ifund-worker-release"]??=IFUND_WORKER_RELEASE;
    headers["x-content-type-options"]??="nosniff";
    if(headers["access-control-allow-origin"]&&!headers["access-control-expose-headers"])
      headers["access-control-expose-headers"]="x-request-id,x-ifund-worker-release,retry-after";
    const headHealth=path==="/api/payments/health"&&request.method==="HEAD";
    const decorated=new Response(headHealth?null:response.body,
      {status:response.status,headers});
    if(path!=="/api/payments/health"&&request.method!=="OPTIONS"){
      console.log(JSON.stringify({event:"ifund_worker_request",service:"ifund-payments",
        path:known?path:"/not-found",method:request.method,status:decorated.status,
        ms:Date.now()-started,request_id:requestId,release:IFUND_WORKER_RELEASE}));
    }
    return decorated;
  },
  async scheduled(_event,env,ctx) {
    ctx.waitUntil(reconcilePendingPayouts(env).catch(()=>console.log(JSON.stringify(
      {event:"ifund_worker_scheduled_error",service:"ifund-payments",
       job:"payout_reconciliation",release:IFUND_WORKER_RELEASE}))));
    // Explicit verification path that stamps catalog readiness (GET routes
    // are read-only). Never enrolls or charges anyone.
    ctx.waitUntil(subscriptionReadiness(env,{write:true}).catch(()=>null));
    // Mandatory reconciliation of provisional browser-claim grants.
    ctx.waitUntil(reconcilePendingBrowserClaims(env).catch(()=>null));
  },
};
