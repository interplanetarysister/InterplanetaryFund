
const PUBLIC_JWK = {"kty":"EC","crv":"P-256","x":"higwnBNoUX4hoTHyvctc85RbeUH1vuvd0xwikU-4s9M","y":"YMrYjF3lZDSfkTRhTNt7jtgrqTrY1-r3zdBECcAe13w","ext":true,"key_ops":["verify"]};
const URL_BASE = Deno.env.get("SUPABASE_URL") || "";
function key() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try { const v = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default; return typeof v === "string" ? v : (v?.key || v?.secret || ""); }
  catch (_) { return ""; }
}
function fail(message, status=400) { return Response.json({ok:false,error:message},{status}); }
function bytes64(s) { const raw=atob(s.replace(/-/g,"+").replace(/_/g,"/") + "=".repeat((4-s.length%4)%4)); return Uint8Array.from(raw,c=>c.charCodeAt(0)); }
const patternId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const subscriptionId=/^I-[A-Z0-9]{10,30}$/;
const planId=/^P-[A-Z0-9]{20,32}$/;
const eventId=/^WH-[A-Z0-9-]{8,90}$/;
const opts={cache:"no-store"};
async function db(path,method="GET",payload) {
  const k=key();if(!k||!URL_BASE) throw new Error("Database service credentials unavailable");
  const headers={"apikey":k,"content-type":"application/json","prefer":"return=representation"};
  if(k.startsWith("eyJ")) headers["authorization"]="Bearer "+k;
  const res=await fetch(URL_BASE+"/rest/v1/"+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload),...opts});
  const text=await res.text();
  let value;try{value=JSON.parse(text)}catch(_){value={error:text.slice(0,200)}}
  if(!res.ok) { const err=new Error("Database operation failed");err.status=res.status;err.code=value?.code;throw err; }
  return value;
}
async function verifiedBody(req) {
  const maximum=65536, declared=req.headers.get("content-length");
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maximum))
    throw Object.assign(new Error("Payload too large"),{status:413});
  const reader=req.body?.getReader();
  if(!reader)throw new Error("Missing service body");
  const chunks=[];let length=0;
  try {
    while(true){const {value,done}=await reader.read();if(done)break;
      if(!(value instanceof Uint8Array))throw new Error("Invalid body stream");
      length+=value.byteLength;if(length>maximum)throw Object.assign(new Error("Payload too large"),{status:413});chunks.push(value);
    }
  }catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  const time=req.headers.get("x-ifund-timestamp")||"";
  const signature=req.headers.get("x-ifund-signature")||"";
  const tick=Number(time);
  if(!Number.isInteger(tick)||Math.abs(Math.floor(Date.now()/1000)-tick)>120||!signature) throw new Error("Invalid signature timestamp");
  const publicKey=await crypto.subtle.importKey("jwk",PUBLIC_JWK,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  const valid=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},publicKey,bytes64(signature),new TextEncoder().encode(time+"\n"+raw));
  if(!valid) throw new Error("Invalid service signature");
  return JSON.parse(raw);
}
// Donor identities are resolved by Supabase Auth, never from client-provided IDs.
// A missing token represents a guest; an invalid token must not silently become a guest.
async function resolveVerifiedDonor(token) {
  if (token === null || token === undefined) return null;
  if (typeof token !== "string" || token.length < 40 || token.length > 8192 ||
      !/^[A-Za-z0-9._-]+$/.test(token))
    throw Object.assign(new Error("Malformed donor session"), {status:401});
  const response = await fetch(URL_BASE + "/auth/v1/user", {
    headers:{"apikey":key(),"authorization":"Bearer " + token},
    cache:"no-store"
  });
  if (!response.ok)
    throw Object.assign(new Error("Donor session expired or invalid"), {status:401});
  const user=await response.json();
  if (!patternId.test(user.id || "") || user.is_anonymous === true ||
      !user.email_confirmed_at)
    throw Object.assign(new Error("Verified member session required"), {status:401});
  return user.id;
}
async function resolveVerifiedSuperAdmin(token) {
  const memberId=await resolveVerifiedDonor(token);
  const response=await fetch(URL_BASE + "/auth/v1/user", {
    headers:{"apikey":key(),"authorization":"Bearer " + token},
    cache:"no-store"
  });
  if(!response.ok) throw Object.assign(new Error("Admin session expired or invalid"), {status:401});
  const user=await response.json();
  if(user.id!==memberId || user.app_metadata?.role!=="super_admin")
    throw Object.assign(new Error("Verified super administrator required"), {status:403});
  const profile=await findOne("ifund_profiles?select=id,account_status,account_deletion_pending,lifecycle_provenance&id=eq."+memberId);
  if(!profile || profile.account_status!=="active" || profile.account_deletion_pending===true
     || !["verified_source_owner_mapping","supabase_auth_signup"].includes(profile.lifecycle_provenance))
    throw Object.assign(new Error("Verified super administrator required"), {status:403});
  return memberId;
}
const findOne=async(path)=>(await db(path))[0]||null;
Deno.serve(async req=>{
  if(req.method!=="POST") return fail("Method not allowed",405);
  let body;try{body=await verifiedBody(req)}catch(_){return fail("Unauthorized payment service request",401)}
  try{
    // Provider reconciliation is signed and DB-gated; an explicitly false
    // Edge environment flag remains an emergency shutdown, while a missing
    // optional flag never overrides the verified merchant database control.
    if(["subscription_begin","subscription_bind","subscription_plan_readiness","subscription_browser_claim"].includes(body.op)){
      if(Deno.env.get("IFUND_SUBSCRIPTION_ATOMIC_ENABLED")==="false")return fail("Atomic subscription accounting is disabled",503);
      const ready=await db("rpc/ifund_subscription_atomic_readiness","POST",{});
      if(ready?.enabled!==true||ready?.version!==1)return fail("Atomic subscription accounting is not ready",503);
    }
    if(body.op==="begin"){
      const p=body.data||{};
      // computed_fee_cents is the fee the schedule computes for the amount
      // (the suggestion and the cap). It is optional here: an older worker
      // that does not send it falls back to the cover, which reproduces the
      // pre-rework behavior. When present it must be at least the cover.
      const computedFee=p.computed_fee_cents===undefined||p.computed_fee_cents===null
        ?p.processing_fee_cents:p.computed_fee_cents;
      if(!patternId.test(p.campaign_id||"")||!/^[A-Za-z0-9_-]{16,100}$/.test(p.request_key||"")
        || !["paypal","card","googlepay","applepay","venmo"].includes(p.payment_channel)
        || !["live","sandbox"].includes(p.environment)
        || !Number.isSafeInteger(p.gift_cents)||p.gift_cents<100||p.gift_cents>100000000
        || !Number.isSafeInteger(p.optional_support_cents)||p.optional_support_cents<0
        || p.optional_support_cents>Math.round(p.gift_cents*0.1)
        || !Number.isSafeInteger(p.processing_fee_cents)||p.processing_fee_cents<0
        || !Number.isSafeInteger(computedFee)||computedFee<0||computedFee<p.processing_fee_cents
        || !Number.isSafeInteger(p.total_cents)||p.total_cents!==p.gift_cents+p.optional_support_cents+p.processing_fee_cents
        || !/^[0-9a-f]{64}$/.test(p.checkout_token_hash||"")) return fail("Invalid payment quote");
      const donorId=await resolveVerifiedDonor(p.donor_access_token);
      const campaign=await findOne("ifund_campaigns?select=id,status&id=eq."+p.campaign_id);
      if(!campaign||campaign.status!=="active") return fail("Campaign is not accepting donations",409);
      let existing=await findOne("ifund_payment_intents?select=*&request_key=eq."+encodeURIComponent(p.request_key));
      if(!existing){
        try{
          const created=await db("ifund_payment_intents","POST",{request_key:p.request_key,campaign_id:p.campaign_id,
             gift_cents:p.gift_cents,optional_support_cents:p.optional_support_cents,total_cents:p.total_cents,
             processing_fee_cents:p.processing_fee_cents,computed_fee_cents:computedFee,
             environment:p.environment,payment_channel:p.payment_channel,currency:"USD",checkout_token_hash:p.checkout_token_hash,donor_id:donorId,status:"creating"});
          existing=created[0];
        }catch(error){
          if(error.status===409) existing=await findOne("ifund_payment_intents?select=*&request_key=eq."+encodeURIComponent(p.request_key));
          else throw error;
        }
      }
      if(!existing|| existing.campaign_id!==p.campaign_id||existing.environment!==p.environment
         ||existing.gift_cents!==p.gift_cents||existing.optional_support_cents!==p.optional_support_cents
         ||existing.total_cents!==p.total_cents||existing.processing_fee_cents!==p.processing_fee_cents||existing.payment_channel!==p.payment_channel
         ||(existing.computed_fee_cents!==null&&existing.computed_fee_cents!==undefined&&existing.computed_fee_cents!==computedFee)
         ||existing.checkout_token_hash!==p.checkout_token_hash || existing.donor_id!==donorId) return fail("Checkout request conflicts with existing intent",409);
      return Response.json({ok:true,status:existing.status,order_id:existing.paypal_order_id||null});
    }
    if(body.op==="bind"){
      const p=body.data||{};
      if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||"")
         ||!/^[A-Za-z0-9_-]{16,100}$/.test(p.request_key||"")) return fail("Invalid order binding");
      const rows=await db("ifund_payment_intents?request_key=eq."+encodeURIComponent(p.request_key));
      if(rows.length!==1||!["creating","created"].includes(rows[0].status)
        ||(rows[0].paypal_order_id&&rows[0].paypal_order_id!==p.paypal_order_id)) return fail("Payment intent mismatch",409);
      await db("ifund_payment_intents?request_key=eq."+encodeURIComponent(p.request_key),"PATCH",
          {paypal_order_id:p.paypal_order_id,status:"created",updated_at:new Date().toISOString()});
      return Response.json({ok:true});
    }
    if(body.op==="get"){
      const p=body.data||{};
      if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||"")) return fail("Invalid order reference");
      const row=await findOne("ifund_payment_intents?select=*&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
      if(!row) return fail("Order not found",404);
      return Response.json({ok:true,intent:{campaign_id:row.campaign_id,gift_cents:row.gift_cents,
         optional_support_cents:row.optional_support_cents,total_cents:row.total_cents,
         processing_fee_cents:row.processing_fee_cents,computed_fee_cents:row.computed_fee_cents??null,environment:row.environment,
         status:row.status,checkout_token_hash:row.checkout_token_hash,payment_channel:row.payment_channel,
         paypal_capture_id:row.paypal_capture_id}});
    }
    if(body.op==="finalize"){
      const p=body.data||{};
      if(p.provider_fee_cents!==null&&p.provider_fee_cents!==undefined
        &&(!Number.isSafeInteger(p.provider_fee_cents)||p.provider_fee_cents<0))
        return fail("Invalid captured provider fee");
      const r=await db("rpc/ifund_finalize_verified_live_paypal_capture","POST",{
         p_order_id:p.paypal_order_id,p_capture_id:p.paypal_capture_id,p_captured_cents:p.captured_cents,
         p_capture_status:p.capture_status,p_currency:p.currency,
         p_provider_fee_cents:p.provider_fee_cents??null});
      return Response.json({ok:true,donation_id:r});
    }
    if(body.op==="event"){
      const p=body.data||{};
      const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{8,100}$/.test(v);
      if(!validId(p.paypal_event_id)||!validId(p.paypal_order_id)
        ||!validId(p.paypal_capture_id)||p.event_type!=="PAYMENT.CAPTURE.COMPLETED")
        return fail("Invalid signed provider event");
      const donation=await findOne("ifund_donations?select=id,status,paypal_capture_id,paypal_capture_verified_at&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
      if(!donation||donation.status!=="captured"||!donation.paypal_capture_verified_at
        ||donation.paypal_capture_id!==p.paypal_capture_id)
        return fail("Captured donation not verified",409);
      try{
        await db("ifund_payment_events","POST",{
          paypal_event_id:p.paypal_event_id,paypal_order_id:p.paypal_order_id,
          paypal_capture_id:p.paypal_capture_id,event_type:p.event_type,
        });
      }catch(error){if(error.status!==409)throw error;}
      const recorded=await findOne("ifund_payment_events?select=paypal_order_id,paypal_capture_id,event_type&paypal_event_id=eq."+encodeURIComponent(p.paypal_event_id));
      if(!recorded||recorded.paypal_order_id!==p.paypal_order_id
        ||recorded.paypal_capture_id!==p.paypal_capture_id||recorded.event_type!==p.event_type)
        return fail("PayPal event identity conflict",409);
      return Response.json({ok:true,recorded:true});
    }
    if(body.op==="reverse"){
      const p=body.data||{};
      const r=await db("rpc/ifund_reverse_verified_live_paypal_capture","POST",{
        p_capture_id:p.paypal_capture_id,p_paypal_event_id:p.paypal_event_id,p_event_type:p.event_type,p_refunded_cents:p.refunded_cents});
      return Response.json({ok:true,donation_id:r});
    }

    if(body.op==="financial_review_intake"){
      const x=body.data||{};
      if(typeof x.event_id!=="string" || !/^[A-Za-z0-9_-]{8,128}$/.test(x.event_id)
        || typeof x.event_type!=="string"
        || (x.provider_reference!==null && x.provider_reference!==undefined &&
            (typeof x.provider_reference!=="string" || x.provider_reference.length>128))
        || (x.amount_cents!==null && x.amount_cents!==undefined &&
            (!Number.isSafeInteger(x.amount_cents) || x.amount_cents<1 || x.amount_cents>100000000000)))
        return fail("Invalid signed financial incident",400);
      const id=await db("rpc/ifund_intake_signed_financial_incident","POST",{
        p_event_id:x.event_id,p_event_type:x.event_type,
        p_reference:x.provider_reference||null,p_amount_cents:x.amount_cents??null
      });
      return Response.json({ok:true,case_id:id,manual_review_required:true});
    }

    if(body.op==="subscription_plan_readiness"){
      const p=body.data||{};
      const trial=p.trial===undefined?null:p.trial;
      const trialValid=trial===null||(trial&&typeof trial==="object"&&!Array.isArray(trial)
        &&["DAY","WEEK","MONTH","YEAR"].includes(trial.interval_unit)
        &&Number.isSafeInteger(trial.interval_count)&&trial.interval_count>=1&&trial.interval_count<=366
        &&Number.isSafeInteger(trial.total_cycles)&&trial.total_cycles>=1&&trial.total_cycles<=12);
      if(!["basic","unlimited"].includes(p.tier)
        ||!["monthly","annual"].includes(p.interval)||!planId.test(p.paypal_plan_id||"")
        ||!trialValid
        ||(p.plan_ready===true&&(typeof p.paypal_product_id!=="string"||p.paypal_product_id.length<6))
        ||(p.paypal_product_id!==null&&p.paypal_product_id!==undefined&&
          (typeof p.paypal_product_id!=="string"||p.paypal_product_id.length<6))
        ||!Number.isSafeInteger(p.amount_cents)||p.amount_cents<1
        ||typeof p.plan_ready!=="boolean"||typeof p.webhook_ready!=="boolean"
        ||(p.webhook_ready===true && (typeof p.paypal_webhook_id!=="string" || p.paypal_webhook_id.length<8))
        ||(p.paypal_webhook_id!==null&&p.paypal_webhook_id!==undefined&&
          (typeof p.paypal_webhook_id!=="string"||p.paypal_webhook_id.length<8)))
        return fail("Invalid subscription provider readiness");
      const row=await findOne("ifund_subscription_plans?select=*&tier=eq."+encodeURIComponent(p.tier)
        +"&interval=eq."+encodeURIComponent(p.interval));
      if(!row||row.amount_cents!==p.amount_cents||row.currency!=="USD")
        return fail("Subscription catalog mismatch",409);
      // Plan replacement is allowed only on a provider-verified stamp
      // (plan_ready true: the signed worker just verified the exact
      // contract at PayPal). This is the enrollment-safe flip path: the
      // current monthly plan stays purchasable until the replacement
      // 14-day plan exists, is configured, and verifies -- then this stamp
      // swaps the catalog row atomically. An unverified stamp can never
      // replace a plan ID.
      if(row.paypal_plan_id&&row.paypal_plan_id!==p.paypal_plan_id&&p.plan_ready!==true)
        return fail("Subscription provider plan conflict",409);
      const now=new Date().toISOString();
      const verified=p.plan_ready&&p.webhook_ready;
      const updated=await db("ifund_subscription_plans?tier=eq."+encodeURIComponent(p.tier)
        +"&interval=eq."+encodeURIComponent(p.interval),"PATCH",{
          paypal_plan_id:p.paypal_plan_id,
          paypal_product_id:p.paypal_product_id??row.paypal_product_id??null,
          paypal_webhook_id:p.webhook_ready?p.paypal_webhook_id:null,
          active:verified,
          verified_at:p.plan_ready?now:null,
          webhook_verified_at:p.webhook_ready?now:null,
          // Stamp the verified catalog version on successful verification so
          // a stale "awaiting-provider-verification" label never recurs; a
          // failed verification leaves the previous label untouched.
          ...(verified?{catalog_version:now.slice(0,10)+"-"+p.tier+"-"+p.interval+"-provider-verified"}:{}),
          trial_interval_unit:trial?trial.interval_unit:null,
          trial_interval_count:trial?trial.interval_count:null,
          trial_total_cycles:trial?trial.total_cycles:null,
          updated_at:now
        });
      return Response.json({ok:true,plan:updated[0]||null});
    }
    if(body.op==="subscription_plans"){
      const rows=await db("ifund_subscription_plans?select=tier,interval,amount_cents,currency,catalog_version,paypal_plan_id,paypal_product_id,active,verified_at,webhook_verified_at,trial_interval_unit,trial_interval_count,trial_total_cycles&order=tier.asc,interval.asc");
      return Response.json({ok:true,plans:rows});
    }
    // Non-renewing Premium purchases are entirely separate from campaign gifts
    // and PayPal recurring agreements. Only signed Worker messages reach here.
    if(body.op?.startsWith("premium_one_time_")){
      // Emergency pause blocks only NEW purchases. Existing paid receipts and
      // refunds must remain reconcilable to protect customer entitlements.
      if(["premium_one_time_begin","premium_one_time_bind"].includes(body.op)
        &&Deno.env.get("IFUND_PREMIUM_ONE_TIME_ENABLED")==="false")
        return fail("Non-renewing Premium purchases are not activated",503);
      const p=body.data||{};
      if(body.op==="premium_one_time_test_eligible"){
        try{
          const owner=await resolveVerifiedSuperAdmin(p.member_access_token);
          const allowed=await db("rpc/ifund_premium_one_time_test_eligible","POST",{p_member_id:owner});
          return Response.json({ok:true,eligible:allowed===true});
        }catch(_){return Response.json({ok:true,eligible:false})}
      }
      if(body.op==="premium_one_time_readiness"){
        if(Deno.env.get("IFUND_PREMIUM_ONE_TIME_ENABLED")==="false")
          return Response.json({ok:true,enabled:false,version:1});
        const ready=await db("rpc/ifund_premium_one_time_readiness","POST",{});
        return Response.json({ok:true,enabled:ready?.enabled===true&&ready?.version===1,version:1});
      }
      if(body.op==="premium_one_time_begin"){
        const owner=await resolveVerifiedDonor(p.member_access_token);
        if(!owner)return fail("Verified member required",401);
        // computed_fee_cents is the fee the schedule computes for the $4.99
        // price (the suggestion and the cap); an absent value falls back to
        // the cover. When present it must be at least the cover.
        const computedFee=p.computed_fee_cents===undefined||p.computed_fee_cents===null
          ?p.processing_fee_cents:p.computed_fee_cents;
        if(!/^[A-Za-z0-9_-]{16,100}$/.test(p.request_key||"")
          || !/^[0-9a-f]{64}$/.test(p.checkout_token_hash||"")
          || !["paypal","card","googlepay"].includes(p.payment_channel)
          || p.environment!=="live" || p.amount_cents!==499 || p.currency!=="USD"
          || !Number.isSafeInteger(p.processing_fee_cents)||p.processing_fee_cents<0
          || !Number.isSafeInteger(computedFee)||computedFee<0||computedFee<p.processing_fee_cents
          || p.total_cents!==499+p.processing_fee_cents)
          return fail("Invalid Premium purchase request");
        const profile=await findOne("ifund_profiles?select=account_status,account_deletion_pending&id=eq."+owner);
        if(profile?.account_status!=="active"||profile?.account_deletion_pending===true)
          return fail("Active member account required",403);
        // A single transactional RPC serializes by member, rejects duplicate
        // pending orders, and binds the idempotency key to the same identity.
        const claim=await db("rpc/ifund_premium_one_time_begin","POST",{
          p_member_id:owner,p_request_key:p.request_key,
          p_checkout_token_hash:p.checkout_token_hash,
          p_payment_channel:p.payment_channel,
          p_processing_fee_cents:p.processing_fee_cents,
          p_computed_fee_cents:computedFee
        });
        if(claim?.ok!==true)return fail("Premium checkout intent unavailable",503);
        return Response.json(claim);
      }
      if(body.op==="premium_one_time_bind"){
        if(!patternId.test(p.purchase_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid order binding");
        const row=await findOne("ifund_premium_one_time_purchases?select=*&id=eq."+p.purchase_id);
        if(!row||!["initiated","created"].includes(row.status)
           ||(row.paypal_order_id&&row.paypal_order_id!==p.paypal_order_id))
          return fail("Premium purchase order conflicts",409);
        await db("ifund_premium_one_time_purchases?id=eq."+p.purchase_id,"PATCH",{
          paypal_order_id:p.paypal_order_id,status:"created",updated_at:new Date().toISOString()});
        return Response.json({ok:true});
      }
      if(body.op==="premium_one_time_get"||body.op==="premium_one_time_lookup"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid Premium order");
        const row=await findOne("ifund_premium_one_time_purchases?select=*&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
        if(!row)return fail("Premium purchase not found",404);
        if(body.op==="premium_one_time_get"){
          const owner=await resolveVerifiedDonor(p.member_access_token);
          if(!owner||row.member_id!==owner||row.checkout_token_hash!==p.checkout_token_hash)
            return fail("Premium purchase not owned by member",403);
        }
        return Response.json({ok:true,purchase:{
          id:row.id,member_id:row.member_id,paypal_order_id:row.paypal_order_id,
          paypal_capture_id:row.paypal_capture_id,custom_id:row.custom_id,
          checkout_token_hash:row.checkout_token_hash,payment_channel:row.payment_channel,
          status:row.status,amount_cents:row.amount_cents,
          processing_fee_cents:row.processing_fee_cents,computed_fee_cents:row.computed_fee_cents??null,
          total_cents:row.amount_cents+(row.processing_fee_cents||0),currency:row.currency,
          environment:row.environment,captured_at:row.captured_at,valid_until:row.valid_until
        }});
      }
      if(body.op==="premium_one_time_lookup_capture"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||""))
          return fail("Invalid Premium capture reference");
        const row=await findOne("ifund_premium_one_time_purchases?select=*&paypal_capture_id=eq."
          +encodeURIComponent(p.paypal_capture_id));
        if(!row)return fail("Premium capture not found",404);
        return Response.json({ok:true,purchase:{
          id:row.id,member_id:row.member_id,custom_id:row.custom_id,
          paypal_order_id:row.paypal_order_id,paypal_capture_id:row.paypal_capture_id,
          provider_merchant_id:row.provider_merchant_id,status:row.status,
          amount_cents:row.amount_cents,processing_fee_cents:row.processing_fee_cents,
          computed_fee_cents:row.computed_fee_cents??null,
          total_cents:row.amount_cents+(row.processing_fee_cents||0),currency:row.currency
        }});
      }
      if(body.op==="premium_one_time_finalize"){
        if(!patternId.test(p.purchase_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4
          || typeof p.captured_at!=="string"||!Number.isFinite(Date.parse(p.captured_at))
          || typeof p.custom_id!=="string"
          || (p.provider_fee_cents!==null&&p.provider_fee_cents!==undefined
            &&(!Number.isSafeInteger(p.provider_fee_cents)||p.provider_fee_cents<0)))return fail("Invalid captured Premium receipt");
        const out=await db("rpc/ifund_premium_one_time_finalize","POST",{
          p_purchase_id:p.purchase_id,p_order_id:p.paypal_order_id,
          p_capture_id:p.paypal_capture_id,p_merchant_id:p.merchant_id,
          p_captured_at:p.captured_at,p_custom_id:p.custom_id,
          p_provider_fee_cents:p.provider_fee_cents??null
        });
        if(out?.ok!==true)return fail("Premium receipt could not be recorded",503);
        return Response.json(out);
      }
      if(body.op==="premium_one_time_refund"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_refund_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4)
          return fail("Invalid refunded Premium receipt");
        const out=await db("rpc/ifund_premium_one_time_refund","POST",{
          p_capture_id:p.paypal_capture_id,p_refund_id:p.paypal_refund_id,
          p_merchant_id:p.merchant_id});
        if(out?.ok!==true)return fail("Premium refund could not be reconciled",503);
        return Response.json(out);
      }
      if(body.op==="premium_one_time_reverse"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || !/^WH-[A-Z0-9-]{8,90}$/.test(p.paypal_reversal_event_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4)
          return fail("Invalid reversed Premium receipt");
        const out=await db("rpc/ifund_premium_one_time_reverse","POST",{
          p_capture_id:p.paypal_capture_id,p_reversal_event_id:p.paypal_reversal_event_id,
          p_merchant_id:p.merchant_id});
        if(out?.ok!==true)return fail("Premium reversal could not be reconciled",503);
        return Response.json(out);
      }
      if(body.op==="premium_one_time_status"){
        const owner=await resolveVerifiedDonor(p.member_access_token);
        if(!owner)return fail("Verified member required",401);
        const rows=await db("ifund_premium_one_time_purchases?select=id,status,amount_cents,currency,payment_channel,created_at,captured_at,valid_until&member_id=eq."
          +owner+"&order=created_at.desc&limit=1");
        return Response.json({ok:true,purchase:rows[0]||null});
      }
      return fail("Unknown non-recurring Premium operation",400);
    }
    // Planet purchases: fixed packs of points at $1 each, no cash value.
    // Unlike donations/Premium there is NO fee cover: the member pays exactly
    // planets*100, processing_fee_cents is always 0, and IFund absorbs the
    // provider fee (computed_fee_cents is recorded at begin, the actual
    // provider fee at finalize). Only signed Worker messages reach here.
    if(body.op?.startsWith("planet_purchase_")){
      // Emergency pause blocks only NEW purchases (begin/bind) and reports
      // not-ready; existing paid receipts, refunds and reversals must remain
      // reconcilable so credited planets are never stranded.
      if(["planet_purchase_begin","planet_purchase_bind"].includes(body.op)
        &&Deno.env.get("IFUND_PLANET_PURCHASE_ENABLED")==="false")
        return fail("Planet purchases are not activated",503);
      const p=body.data||{};
      const packs=[5,10,25,50];
      const project=row=>({
        id:row.id,member_id:row.member_id,paypal_order_id:row.paypal_order_id,
        paypal_capture_id:row.paypal_capture_id,custom_id:row.custom_id,
        checkout_token_hash:row.checkout_token_hash,payment_channel:row.payment_channel,
        status:row.status,planets:row.planets,unit_amount_cents:100,
        amount_cents:row.amount_cents??row.planets*100,
        processing_fee_cents:row.processing_fee_cents??0,
        computed_fee_cents:row.computed_fee_cents??null,
        provider_fee_cents:row.provider_fee_cents??null,
        absorbed_fee_cents:row.absorbed_fee_cents??null,
        total_cents:row.total_cents??row.planets*100,
        currency:row.currency,environment:row.environment,
        provider_merchant_id:row.provider_merchant_id??null,
        captured_at:row.captured_at,created_at:row.created_at
      });
      if(body.op==="planet_purchase_test_eligible"){
        try{
          const owner=await resolveVerifiedSuperAdmin(p.member_access_token);
          const allowed=await db("rpc/ifund_planet_purchase_test_eligible","POST",{p_member_id:owner});
          return Response.json({ok:true,eligible:allowed===true});
        }catch(_){return Response.json({ok:true,eligible:false})}
      }
      if(body.op==="planet_purchase_readiness"){
        if(Deno.env.get("IFUND_PLANET_PURCHASE_ENABLED")==="false")
          return Response.json({ok:true,enabled:false,version:1});
        const ready=await db("rpc/ifund_planet_purchase_readiness","POST",{});
        return Response.json({ok:true,enabled:ready?.enabled===true&&ready?.version===1,version:1});
      }
      if(body.op==="planet_purchase_begin"){
        const owner=await resolveVerifiedDonor(p.member_access_token);
        if(!owner)return fail("Verified member required",401);
        // Exact pack pricing only: a wrong pack, unit price, fee cover or
        // total is rejected here before any database write. The computed fee
        // is recorded for absorption accounting; it is never charged.
        if(!/^[A-Za-z0-9_-]{16,100}$/.test(p.request_key||"")
          || !/^[0-9a-f]{64}$/.test(p.checkout_token_hash||"")
          || !["paypal","card","googlepay"].includes(p.payment_channel)
          || p.environment!=="live" || p.currency!=="USD"
          || !packs.includes(p.planets)
          || p.amount_cents!==p.planets*100
          || p.processing_fee_cents!==0
          || p.total_cents!==p.planets*100
          || !Number.isSafeInteger(p.computed_fee_cents)
          || p.computed_fee_cents<0||p.computed_fee_cents>p.total_cents)
          return fail("Invalid planet purchase request");
        const profile=await findOne("ifund_profiles?select=account_status,account_deletion_pending&id=eq."+owner);
        if(profile?.account_status!=="active"||profile?.account_deletion_pending===true)
          return fail("Active member account required",403);
        // A single transactional RPC serializes by member, rejects duplicate
        // pending orders, and binds the idempotency key to the same identity.
        const claim=await db("rpc/ifund_planet_purchase_begin","POST",{
          p_member_id:owner,p_request_key:p.request_key,
          p_checkout_token_hash:p.checkout_token_hash,
          p_payment_channel:p.payment_channel,
          p_planets:p.planets,
          p_computed_fee_cents:p.computed_fee_cents
        });
        if(claim?.ok!==true)return fail("Planet checkout intent unavailable",503);
        return Response.json(claim);
      }
      if(body.op==="planet_purchase_bind"){
        if(!patternId.test(p.purchase_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid order binding");
        const row=await findOne("ifund_planet_purchases?select=*&id=eq."+p.purchase_id);
        if(!row||!["initiated","created"].includes(row.status)
           ||(row.paypal_order_id&&row.paypal_order_id!==p.paypal_order_id))
          return fail("Planet purchase order conflicts",409);
        await db("ifund_planet_purchases?id=eq."+p.purchase_id,"PATCH",{
          paypal_order_id:p.paypal_order_id,status:"created",updated_at:new Date().toISOString()});
        return Response.json({ok:true});
      }
      if(body.op==="planet_purchase_get"||body.op==="planet_purchase_lookup"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid planet order");
        const row=await findOne("ifund_planet_purchases?select=*&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
        if(!row)return fail("Planet purchase not found",404);
        if(body.op==="planet_purchase_get"){
          const owner=await resolveVerifiedDonor(p.member_access_token);
          if(!owner||row.member_id!==owner||row.checkout_token_hash!==p.checkout_token_hash)
            return fail("Planet purchase not owned by member",403);
        }
        return Response.json({ok:true,purchase:project(row)});
      }
      if(body.op==="planet_purchase_lookup_capture"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||""))
          return fail("Invalid planet capture reference");
        const row=await findOne("ifund_planet_purchases?select=*&paypal_capture_id=eq."
          +encodeURIComponent(p.paypal_capture_id));
        if(!row)return fail("Planet capture not found",404);
        return Response.json({ok:true,purchase:project(row)});
      }
      if(body.op==="planet_purchase_finalize"){
        if(!patternId.test(p.purchase_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4
          || typeof p.captured_at!=="string"||!Number.isFinite(Date.parse(p.captured_at))
          || typeof p.custom_id!=="string"||p.custom_id.length<1
          || (p.provider_fee_cents!==null&&p.provider_fee_cents!==undefined
            &&(!Number.isSafeInteger(p.provider_fee_cents)||p.provider_fee_cents<0)))return fail("Invalid captured planet receipt");
        const out=await db("rpc/ifund_planet_purchase_finalize","POST",{
          p_purchase_id:p.purchase_id,p_order_id:p.paypal_order_id,
          p_capture_id:p.paypal_capture_id,p_merchant_id:p.merchant_id,
          p_captured_at:p.captured_at,p_custom_id:p.custom_id,
          p_provider_fee_cents:p.provider_fee_cents??null
        });
        if(out?.ok!==true)return fail("Planet receipt could not be recorded",503);
        return Response.json(out);
      }
      if(body.op==="planet_purchase_refund"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_refund_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4)
          return fail("Invalid refunded planet receipt");
        const out=await db("rpc/ifund_planet_purchase_refund","POST",{
          p_capture_id:p.paypal_capture_id,p_refund_id:p.paypal_refund_id,
          p_merchant_id:p.merchant_id});
        if(out?.ok!==true)return fail("Planet refund could not be reconciled",503);
        return Response.json(out);
      }
      if(body.op==="planet_purchase_reverse"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || !/^WH-[A-Z0-9-]{8,90}$/.test(p.paypal_reversal_event_id||"")
          || typeof p.merchant_id!=="string"||p.merchant_id.length<4)
          return fail("Invalid reversed planet receipt");
        const out=await db("rpc/ifund_planet_purchase_reverse","POST",{
          p_capture_id:p.paypal_capture_id,p_reversal_event_id:p.paypal_reversal_event_id,
          p_merchant_id:p.merchant_id});
        if(out?.ok!==true)return fail("Planet reversal could not be reconciled",503);
        return Response.json(out);
      }
      if(body.op==="planet_purchase_status"){
        const owner=await resolveVerifiedDonor(p.member_access_token);
        if(!owner)return fail("Verified member required",401);
        const rows=await db("ifund_planet_purchases?select=*&member_id=eq."
          +owner+"&order=created_at.desc&limit=1");
        const wallet=await findOne("ifund_planet_wallets?select=balance&user_id=eq."+owner);
        const balance=Number.isSafeInteger(wallet?.balance)?wallet.balance:0;
        return Response.json({ok:true,
          purchase:rows[0]?{...project(rows[0]),balance}:null,
          balance});
      }
      return fail("Unknown planet purchase operation",400);
    }
    // Saved payment methods: PayPal Vault v3 token references and display
    // descriptors only. A raw card number (PAN) or CVV never reaches this
    // broker: card details exist only inside PayPal-hosted fields, and the
    // Worker exchanges the one-time setup token with PayPal server-to-server
    // before calling saved_method_record with the resulting payment token.
    if(body.op?.startsWith("saved_method_")){
      const p=body.data||{};
      const tokenId=/^[A-Za-z0-9_-]{6,100}$/;
      const descriptor=row=>({
        id:row.id,brand:row.brand,last4:row.last4,
        expiry_month:row.expiry_month,expiry_year:row.expiry_year,
        cardholder_name:row.cardholder_name,is_default:row.is_default===true,
        status:row.status,created_at:row.created_at
      });
      const owner=await resolveVerifiedDonor(p.member_access_token);
      if(!owner)return fail("Verified member required",401);
      if(body.op==="saved_method_record"){
        const brand=typeof p.brand==="string"?p.brand.trim().toUpperCase():"";
        const name=p.cardholder_name===null||p.cardholder_name===undefined?null:String(p.cardholder_name).trim();
        const nowDate=new Date();
        if(!tokenId.test(p.payment_token_id||"")
          ||(p.paypal_customer_id!==null&&p.paypal_customer_id!==undefined
             &&!/^[A-Za-z0-9_-]{4,100}$/.test(p.paypal_customer_id))
          ||!/^[A-Z0-9][A-Z0-9 _-]{0,39}$/.test(brand)
          ||!/^[0-9]{4}$/.test(p.last4||"")
          ||!Number.isSafeInteger(p.expiry_month)||p.expiry_month<1||p.expiry_month>12
          ||!Number.isSafeInteger(p.expiry_year)||p.expiry_year<2024||p.expiry_year>2100
          ||p.expiry_year*12+p.expiry_month<nowDate.getUTCFullYear()*12+nowDate.getUTCMonth()+1
          ||(name!==null&&(name.length<1||name.length>140)))
          return fail("Invalid saved payment method descriptors");
        const existing=await findOne("ifund_saved_payment_methods?select=*&paypal_payment_token_id=eq."
          +encodeURIComponent(p.payment_token_id));
        if(existing){
          if(existing.user_id!==owner)return fail("Payment token already saved to another account",409);
          return Response.json({ok:true,method:descriptor(existing),duplicate:true});
        }
        const active=await db("ifund_saved_payment_methods?select=id&user_id=eq."+owner+"&status=eq.active&limit=1");
        let created;
        try{
          created=await db("ifund_saved_payment_methods","POST",{
            user_id:owner,paypal_payment_token_id:p.payment_token_id,
            paypal_customer_id:p.paypal_customer_id??null,brand,last4:p.last4,
            expiry_month:p.expiry_month,expiry_year:p.expiry_year,
            cardholder_name:name,is_default:active.length===0,status:"active"
          });
        }catch(error){
          if(error.status===409){
            const raced=await findOne("ifund_saved_payment_methods?select=*&paypal_payment_token_id=eq."
              +encodeURIComponent(p.payment_token_id));
            if(raced&&raced.user_id===owner)
              return Response.json({ok:true,method:descriptor(raced),duplicate:true});
          }
          throw error;
        }
        if(!created[0])return fail("Saved payment method could not be recorded",503);
        return Response.json({ok:true,method:descriptor(created[0])});
      }
      if(body.op==="saved_method_list"){
        const rows=await db("ifund_saved_payment_methods?select=id,brand,last4,expiry_month,expiry_year,cardholder_name,is_default,status,created_at&user_id=eq."
          +owner+"&status=eq.active&order=is_default.desc,created_at.desc");
        return Response.json({ok:true,methods:rows.map(descriptor)});
      }
      if(body.op==="saved_method_delete"){
        if(!patternId.test(p.saved_method_id||""))return fail("Invalid saved payment method reference");
        const row=await findOne("ifund_saved_payment_methods?select=*&id=eq."+p.saved_method_id);
        if(!row||row.user_id!==owner)return fail("Saved payment method not found",404);
        if(row.status!=="removed"){
          await db("ifund_saved_payment_methods?id=eq."+p.saved_method_id,"PATCH",
            {status:"removed",is_default:false,updated_at:new Date().toISOString()});
          if(row.is_default===true){
            const next=await db("ifund_saved_payment_methods?select=id&user_id=eq."+owner
              +"&status=eq.active&order=created_at.desc&limit=1");
            if(next.length)await db("ifund_saved_payment_methods?id=eq."+next[0].id,"PATCH",
              {is_default:true,updated_at:new Date().toISOString()});
          }
        }
        // The payment token id returns only over this signed broker channel so
        // the Worker can ask PayPal to delete the vaulted token. It is never
        // included in member-facing list/record responses.
        return Response.json({ok:true,removed:true,payment_token_id:row.paypal_payment_token_id});
      }
      if(body.op==="saved_method_set_default"){
        if(!patternId.test(p.saved_method_id||""))return fail("Invalid saved payment method reference");
        const row=await findOne("ifund_saved_payment_methods?select=*&id=eq."+p.saved_method_id);
        if(!row||row.user_id!==owner||row.status!=="active")
          return fail("Saved payment method not found",404);
        await db("ifund_saved_payment_methods?user_id=eq."+owner+"&status=eq.active&is_default=eq.true","PATCH",
          {is_default:false,updated_at:new Date().toISOString()});
        const updated=await db("ifund_saved_payment_methods?id=eq."+p.saved_method_id,"PATCH",
          {is_default:true,updated_at:new Date().toISOString()});
        if(!updated[0])return fail("Saved payment method could not be updated",503);
        return Response.json({ok:true,method:descriptor(updated[0])});
      }
      return fail("Unknown saved payment method operation",400);
    }
    // Standalone platform-support donations. No campaign ID is accepted,
    // stored, or attributed; no row ever enters campaign donations, campaign
    // totals, or owner withdrawals. Only signed Worker messages reach here.
    if(body.op?.startsWith("platform_support_")){
      const p=body.data||{};
      if(body.op==="platform_support_begin"){
        // computed_fee_cents is the fee the schedule computes for the amount
        // (the suggestion and the cap); an absent value falls back to the
        // cover. When present it must be at least the cover.
        const computedFee=p.computed_fee_cents===undefined||p.computed_fee_cents===null
          ?p.processing_fee_cents:p.computed_fee_cents;
        if(!/^[A-Za-z0-9_-]{16,100}$/.test(p.request_key||"")
          || !/^[0-9a-f]{64}$/.test(p.checkout_token_hash||"")
          || !["paypal","card","googlepay","applepay","venmo"].includes(p.payment_channel)
          || p.environment!=="live"
          || !Number.isSafeInteger(p.amount_cents)||p.amount_cents<100||p.amount_cents>100000000
          || !Number.isSafeInteger(p.processing_fee_cents)||p.processing_fee_cents<0
          || !Number.isSafeInteger(computedFee)||computedFee<0||computedFee<p.processing_fee_cents
          || p.total_cents!==p.amount_cents+p.processing_fee_cents)
          return fail("Invalid platform support request");
        const donorId=await resolveVerifiedDonor(p.donor_access_token);
        const claim=await db("rpc/ifund_platform_support_begin","POST",{
          p_request_key:p.request_key,p_amount_cents:p.amount_cents,
          p_processing_fee_cents:p.processing_fee_cents,
          p_computed_fee_cents:computedFee,
          p_checkout_token_hash:p.checkout_token_hash,
          p_payment_channel:p.payment_channel,p_donor_id:donorId
        });
        if(claim?.ok!==true)return fail("Platform support checkout intent unavailable",503);
        return Response.json(claim);
      }
      if(body.op==="platform_support_bind"){
        if(!patternId.test(p.support_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid order binding");
        const row=await findOne("ifund_platform_support_donations?select=*&id=eq."+p.support_id);
        if(!row||!["initiated","created"].includes(row.status)
           ||(row.paypal_order_id&&row.paypal_order_id!==p.paypal_order_id))
          return fail("Platform support order conflicts",409);
        await db("ifund_platform_support_donations?id=eq."+p.support_id,"PATCH",{
          paypal_order_id:p.paypal_order_id,status:"created",updated_at:new Date().toISOString()});
        return Response.json({ok:true});
      }
      if(body.op==="platform_support_get"||body.op==="platform_support_lookup"){
        if(!/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||""))return fail("Invalid platform support order");
        const row=await findOne("ifund_platform_support_donations?select=*&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
        if(!row)return fail("Platform support order not found",404);
        return Response.json({ok:true,intent:{
          support_id:row.id,custom_id:row.custom_id,
          amount_cents:row.amount_cents,currency:row.currency,
          processing_fee_cents:row.processing_fee_cents,
          computed_fee_cents:row.computed_fee_cents??null,
          total_cents:row.amount_cents+(row.processing_fee_cents||0),
          environment:row.environment,status:row.status,
          checkout_token_hash:row.checkout_token_hash,
          payment_channel:row.payment_channel,
          paypal_capture_id:row.paypal_capture_id
        }});
      }
      if(body.op==="platform_support_finalize"){
        if(!patternId.test(p.support_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_order_id||"")
          || !/^[A-Za-z0-9_-]{8,100}$/.test(p.paypal_capture_id||"")
          || !/^IFUND-PLATFORM-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.custom_id||"")
          || (p.merchant_id!==null&&p.merchant_id!==undefined&&(typeof p.merchant_id!=="string"||p.merchant_id.length<4))
          || (p.captured_at!==null&&p.captured_at!==undefined&&!Number.isFinite(Date.parse(p.captured_at)))
          || (p.provider_fee_cents!==null&&p.provider_fee_cents!==undefined
            &&(!Number.isSafeInteger(p.provider_fee_cents)||p.provider_fee_cents<0)))
          return fail("Invalid captured platform support receipt");
        const out=await db("rpc/ifund_platform_support_finalize","POST",{
          p_support_id:p.support_id,p_order_id:p.paypal_order_id,
          p_capture_id:p.paypal_capture_id,p_merchant_id:p.merchant_id??null,
          p_captured_at:p.captured_at??null,p_custom_id:p.custom_id,
          p_provider_fee_cents:p.provider_fee_cents??null
        });
        if(out?.ok!==true)return fail("Platform support receipt could not be recorded",503);
        return Response.json(out);
      }
      if(body.op==="platform_support_event"){
        const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{8,100}$/.test(v);
        if(!validId(p.paypal_event_id)||!validId(p.paypal_order_id)
          ||!validId(p.paypal_capture_id)||p.event_type!=="PAYMENT.CAPTURE.COMPLETED")
          return fail("Invalid signed provider event");
        const row=await findOne("ifund_platform_support_donations?select=id,status,paypal_capture_id,captured_at&paypal_order_id=eq."+encodeURIComponent(p.paypal_order_id));
        if(!row||row.status!=="captured"||!row.captured_at
          ||row.paypal_capture_id!==p.paypal_capture_id)
          return fail("Captured platform support not verified",409);
        try{
          await db("ifund_platform_support_events","POST",{
            paypal_event_id:p.paypal_event_id,paypal_order_id:p.paypal_order_id,
            paypal_capture_id:p.paypal_capture_id,event_type:p.event_type,
          });
        }catch(error){if(error.status!==409)throw error;}
        const recorded=await findOne("ifund_platform_support_events?select=paypal_order_id,paypal_capture_id,event_type&paypal_event_id=eq."+encodeURIComponent(p.paypal_event_id));
        if(!recorded||recorded.paypal_order_id!==p.paypal_order_id
          ||recorded.paypal_capture_id!==p.paypal_capture_id||recorded.event_type!==p.event_type)
          return fail("PayPal event identity conflict",409);
        return Response.json({ok:true,recorded:true});
      }
      return fail("Unknown platform support operation",400);
    }
    if(body.op==="subscription_begin"){
      const p=body.data||{};
      const memberId=await resolveVerifiedDonor(p.member_access_token);
      if(!memberId)return fail("Verified member session required",401);
      // Only the independently price-checked contracts are supported here:
      // Premium $4.99/mo and $49.99/yr, Unlimited $9.99/mo and $99.99/yr.
      // Legacy tiers never enroll. The amount is checked against the
      // catalog row for that tier/interval, never assumed, and the catalog
      // row must be active + provider/webhook verified -- so an
      // unregistered Unlimited plan (inactive row, no plan ID) fails closed
      // while current Premium enrollment is untouched.
      const expectedAmount=(p.tier==="basic"&&p.interval==="monthly")?499
        :(p.tier==="basic"&&p.interval==="annual")?4999
        :(p.tier==="unlimited"&&p.interval==="monthly")?999
        :(p.tier==="unlimited"&&p.interval==="annual")?9999:null;
      if(expectedAmount===null)return fail("Subscription tier is not provider-verified",409);
      const plan=await findOne("ifund_subscription_plans?select=*&tier=eq."+encodeURIComponent(p.tier)
        +"&interval=eq."+encodeURIComponent(p.interval));
      if(!plan||plan.active!==true||plan.currency!=="USD"||plan.amount_cents!==expectedAmount||
        !plan.verified_at||!plan.webhook_verified_at||!planId.test(plan.paypal_plan_id||""))
        return fail("The selected plan requires matching PayPal and webhook verification",409);
      const current=await db("ifund_subscription_intents?select=id,status,paypal_subscription_id&member_id=eq."+memberId
        +"&status=in.(initiated,approval_pending,pending,trialing,active,past_due)&order=created_at.desc&limit=1");
      if(current.length)return fail("Manage the existing subscription before starting another",409);
      const custom="IFUND-"+crypto.randomUUID();
      const created=await db("ifund_subscription_intents","POST",{
        member_id:memberId,tier:p.tier,interval:p.interval,amount_cents:plan.amount_cents,currency:"USD",
        paypal_plan_id:plan.paypal_plan_id,custom_id:custom,status:"initiated"
      });
      const row=created[0];
      if(!row)return fail("Subscription intent could not be created",503);
      return Response.json({ok:true,intent_id:row.id,custom_id:custom,plan_id:plan.paypal_plan_id,amount_cents:plan.amount_cents});
    }
    if(body.op==="subscription_bind"){
      const p=body.data||{};
      if(!patternId.test(p.intent_id||"")||!subscriptionId.test(p.paypal_subscription_id||""))
        return fail("Invalid subscription binding");
      const row=await findOne("ifund_subscription_intents?select=*&id=eq."+p.intent_id);
      if(!row||!["initiated","approval_pending"].includes(row.status)
        ||(row.paypal_subscription_id&&row.paypal_subscription_id!==p.paypal_subscription_id))
        return fail("Subscription intent mismatch",409);
      await db("ifund_subscription_intents?id=eq."+p.intent_id,"PATCH",{
        paypal_subscription_id:p.paypal_subscription_id,status:"approval_pending",updated_at:new Date().toISOString()
      });
      return Response.json({ok:true});
    }
    if(body.op==="subscription_get"||body.op==="subscription_lookup"){
      const p=body.data||{};
      if(!subscriptionId.test(p.paypal_subscription_id||""))return fail("Invalid subscription reference");
      const row=await findOne("ifund_subscription_intents?select=*&paypal_subscription_id=eq."+encodeURIComponent(p.paypal_subscription_id));
      if(!row)return fail("Subscription not found",404);
      if(body.op==="subscription_get"){
        const memberId=await resolveVerifiedDonor(p.member_access_token);
        if(!memberId||row.member_id!==memberId)return fail("Subscription is not owned by this member",403);
      }
      return Response.json({ok:true,intent:{
        id:row.id,member_id:row.member_id,tier:row.tier,interval:row.interval,amount_cents:row.amount_cents,
        currency:row.currency,paypal_plan_id:row.paypal_plan_id,custom_id:row.custom_id,
        paypal_subscription_id:row.paypal_subscription_id,status:row.status,last_payment_cents:row.last_payment_cents,
        last_payment_at:row.last_payment_at,next_billing_time:row.next_billing_time,last_reversal_at:row.last_reversal_at,
        created_at:row.created_at,browser_claim_at:row.browser_claim_at||null,
        browser_claim_reconciled_at:row.browser_claim_reconciled_at||null,
        browser_claim_revoked_at:row.browser_claim_revoked_at||null
      }});
    }
    if(body.op==="subscription_status"){
      const p=body.data||{};
      const memberId=await resolveVerifiedDonor(p.member_access_token);
      if(!memberId)return fail("Verified member session required",401);
      const rows=await db("ifund_subscription_intents?select=id,tier,interval,amount_cents,currency,paypal_plan_id,paypal_subscription_id,status,last_payment_cents,last_payment_at,next_billing_time,trial_end,last_reversal_at,browser_claim_at,browser_claim_reconciled_at,browser_claim_revoked_at,created_at,updated_at&member_id=eq."
        +memberId+"&order=created_at.desc&limit=1");
      return Response.json({ok:true,subscription:rows[0]||null});
    }
    if(body.op==="subscription_browser_claim"){
      const p=body.data||{};
      if(!subscriptionId.test(p.paypal_subscription_id||""))return fail("Invalid subscription reference");
      const memberId=await resolveVerifiedDonor(p.member_access_token);
      if(!memberId)return fail("Verified member session required",401);
      const row=await findOne("ifund_subscription_intents?select=*&paypal_subscription_id=eq."+encodeURIComponent(p.paypal_subscription_id));
      if(!row||row.member_id!==memberId)return fail("Subscription is not owned by this member",403);
      // Annual has no trial and no browser claim; monthly claim only.
      if(row.tier!=="basic"||row.interval!=="monthly")
        return Response.json({ok:true,granted:false,reason:"no_trial_for_interval"});
      const ready=await db("rpc/ifund_subscription_atomic_readiness","POST",{});
      if(ready?.enabled!==true||ready?.version!==1||!ready?.merchant_id)
        return fail("Atomic subscription accounting is not ready",503);
      try{
        const result=await db("rpc/ifund_apply_browser_claim_grant","POST",{p_event:{
          intent_id:row.id,member_id:memberId,subscription_id:row.paypal_subscription_id,
          plan_id:row.paypal_plan_id,merchant_id:ready.merchant_id}});
        if(result?.ok!==true)return fail("Browser claim unavailable",503);
        return Response.json({...result,intent_id:row.id});
      }catch(error){
        if(["22023","40901"].includes(error.code))
          return Response.json({ok:true,granted:false,reason:"claim_not_eligible",intent_id:row.id});
        return fail("Browser claim unavailable",503);
      }
    }
    if(body.op==="subscription_browser_claim_revoke"||body.op==="subscription_browser_claim_reconciled"){
      const p=body.data||{};
      if(!patternId.test(p.intent_id||"")||!subscriptionId.test(p.paypal_subscription_id||""))
        return fail("Invalid browser claim reference");
      const rpc=body.op==="subscription_browser_claim_revoke"
        ?"rpc/ifund_revoke_browser_claim":"rpc/ifund_mark_browser_claim_reconciled";
      const result=await db(rpc,"POST",{p_event:{
        intent_id:p.intent_id,subscription_id:p.paypal_subscription_id}});
      if(result?.ok!==true)return fail("Browser claim reconciliation unavailable",503);
      return Response.json(result);
    }
    if(body.op==="subscription_browser_claim_pending"){
      const result=await db("rpc/ifund_pending_browser_claims","POST",{});
      if(result?.ok!==true)return fail("Browser claim reconciliation unavailable",503);
      return Response.json(result);
    }
    if(body.op==="subscription_payment_failed"){
      if(Deno.env.get("IFUND_SUBSCRIPTION_ATOMIC_ENABLED")==="false")
        return fail("Atomic subscription accounting is disabled",503);
      const event=body.data?.event;
      if(!event||typeof event!=="object"||Array.isArray(event))return fail("Invalid payment failure event");
      try{
        const result=await db("rpc/ifund_apply_subscription_payment_failure","POST",{p_event:event});
        if(result?.ok!==true)return fail("Payment failure accounting unavailable",503);
        return Response.json(result);
      }catch(error){
        if(["22023","23505"].includes(error.code))return fail("Payment failure identity conflicts",409);
        return fail("Payment failure accounting unavailable",503);
      }
    }
    if(body.op==="subscription_atomic_readiness"){
      if(Deno.env.get("IFUND_SUBSCRIPTION_ATOMIC_ENABLED")==="false")
        return Response.json({ok:true,enabled:false,version:1});
      const ready=await db("rpc/ifund_subscription_atomic_readiness","POST",{});
      return Response.json({ok:true,enabled:ready?.enabled===true&&ready?.version===1,
        version:ready?.version,merchant_id:ready?.merchant_id||null});
    }
    if(body.op==="subscription_atomic_event"){
      if(Deno.env.get("IFUND_SUBSCRIPTION_ATOMIC_ENABLED")==="false")
        return fail("Atomic subscription accounting is disabled",503);
      const event=body.data?.event;
      if(!event||typeof event!=="object"||Array.isArray(event))return fail("Invalid subscription event");
      // This RPC owns the complete transaction. A missing/disabled RPC fails;
      // never retry by writing ledger or subscription rows through PostgREST.
      try{
        const result=await db("rpc/ifund_apply_verified_subscription_event","POST",{p_event:event});
        if(result?.ok!==true)return fail("Atomic subscription result unavailable",503);
        return Response.json(result);
      }catch(error){
        if(["22023","23505"].includes(error.code))return fail("Subscription receipt identity or amount conflicts",409);
        return fail("Atomic subscription accounting is unavailable",503);
      }
    }
    if(["subscription_reconcile","subscription_reversal","subscription_event"].includes(body.op)){
      // Historical payment/reversal keys remain compatible inside the SQL RPC;
      // the old non-atomic write operations are permanently retired.
      return fail("Non-atomic subscription accounting is retired",503);
    }
    if(body.op==="payout_prepare"){
      const p=body.data||{};
      if(!patternId.test(p.withdrawal_id||"")) return fail("Invalid withdrawal reference");
      const adminId=await resolveVerifiedSuperAdmin(p.admin_access_token);
      const rows=await db("rpc/ifund_internal_prepare_paypal_payout","POST",{
        p_withdrawal_id:p.withdrawal_id,p_admin_user_id:adminId
      });
      const payout=Array.isArray(rows)?rows[0]:rows;
      if(!payout||payout.withdrawal_id!==p.withdrawal_id)
        return fail("Withdrawal payout preparation failed",409);
      return Response.json({ok:true,payout});
    }
    if(body.op==="payout_submitted"){
      const p=body.data||{};
      if(!patternId.test(p.withdrawal_id||"")||typeof p.payout_batch_id!=="string"
        ||!/^[A-Za-z0-9_-]{8,64}$/.test(p.payout_batch_id))
        return fail("Invalid payout submission");
      const result=await db("rpc/ifund_internal_record_payout_submission","POST",{
        p_withdrawal_id:p.withdrawal_id,p_payout_batch_id:p.payout_batch_id
      });
      return Response.json({ok:result===true||result?.[0]===true});
    }
    if(body.op==="payout_submission_outcome"){
      const p=body.data||{};
      if(!patternId.test(p.withdrawal_id||"")||!["failed","unknown"].includes(p.outcome)
        ||(p.payout_batch_id!==null&&p.payout_batch_id!==undefined
          &&(typeof p.payout_batch_id!=="string"||!/^[A-Za-z0-9_-]{8,64}$/.test(p.payout_batch_id)))
        ||typeof p.error_code!=="string"||p.error_code.length<1||p.error_code.length>120)
        return fail("Invalid payout submission outcome");
      const result=await db("rpc/ifund_internal_record_payout_submission_outcome","POST",{
        p_withdrawal_id:p.withdrawal_id,p_payout_batch_id:p.payout_batch_id??null,
        p_outcome:p.outcome,p_error_code:p.error_code
      });
      return Response.json({ok:result===true||result?.[0]===true});
    }
    if(body.op==="payout_lookup"){
      const p=body.data||{};
      if(!patternId.test(p.withdrawal_id||""))return fail("Invalid withdrawal reference");
      const rows=await db("rpc/ifund_internal_payout_lookup","POST",{p_withdrawal_id:p.withdrawal_id});
      const payout=Array.isArray(rows)?rows[0]:rows;
      if(!payout)return fail("Payout not found",404);
      return Response.json({ok:true,payout});
    }
    if(body.op==="payout_pending"){
      const rows=await db("rpc/ifund_internal_pending_payouts","POST",{});
      return Response.json({ok:true,withdrawals:(Array.isArray(rows)?rows:[]).map(row=>row.withdrawal_id).filter(patternId.test.bind(patternId))});
    }
    if(body.op==="payout_lookup_batch"){
      const p=body.data||{};
      if(typeof p.sender_batch_id!=="string"||!/^ifund-[0-9a-f]{32}$/.test(p.sender_batch_id))
        return fail("Invalid sender batch id");
      const rows=await db("rpc/ifund_internal_payout_lookup_by_sender_batch","POST",{
        p_sender_batch_id:p.sender_batch_id
      });
      const payout=Array.isArray(rows)?rows[0]:rows;
      if(!payout)return fail("Payout not found",404);
      return Response.json({ok:true,payout});
    }
    if(body.op==="payout_state"){
      const p=body.data||{};
      const statuses=["SUCCESS","FAILED","PENDING","UNCLAIMED","RETURNED","ONHOLD","BLOCKED","REFUNDED","CANCELED","DENIED"];
      if(!patternId.test(p.withdrawal_id||"")||!/^[A-Za-z0-9_-]{8,64}$/.test(p.payout_batch_id||"")
        ||!/^[A-Za-z0-9_-]{8,128}$/.test(p.payout_item_id||"")
        ||!statuses.includes(p.transaction_status)
        ||(p.provider_fee_cents!==null&&p.provider_fee_cents!==undefined
          &&(!Number.isSafeInteger(p.provider_fee_cents)||p.provider_fee_cents<0))
        ||(p.paypal_event_id!==null&&p.paypal_event_id!==undefined
          &&(typeof p.paypal_event_id!=="string"||!/^[A-Za-z0-9_-]{8,128}$/.test(p.paypal_event_id))))
        return fail("Invalid payout provider state");
      const result=await db("rpc/ifund_internal_record_payout_state","POST",{
        p_withdrawal_id:p.withdrawal_id,p_payout_batch_id:p.payout_batch_id,
        p_payout_item_id:p.payout_item_id,p_transaction_status:p.transaction_status,
        p_provider_fee_cents:p.provider_fee_cents??null,p_paypal_event_id:p.paypal_event_id??null
      });
      return Response.json({ok:result===true||result?.[0]===true});
    }

    return fail("Unsupported operation",404);
  }catch(err){
    return fail(err.status===401 ? "Your session expired. Sign in again before donating."
      : err.status===409 ? "Payment state conflict. Reconciliation required."
      : "Financial operation unavailable", err.status===401?401:err.status===409?409:503);
  }
});
