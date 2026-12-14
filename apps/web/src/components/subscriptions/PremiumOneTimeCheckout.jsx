import {useEffect,useRef,useState} from "react";
import {authClient} from "@/api/auth";
import {CreditCard,ShieldCheck,Loader2} from "lucide-react";
import {isNativeBundle} from "@/lib/nativeApi";
import {premiumCardErrorMessage,premiumPurchaseState} from "@/lib/premiumCardCheckoutFeedback.mjs";
import {parseProcessingFeeSchedule,processingFeeCents,parseCoverCents} from "@/lib/paymentQuote";

const API="/api/payments/premium-one-time";
// A dedicated SDK namespace prevents the subscription card form from using
// the donation widget's SDK instance, which may have different components,
// merchant settings, or purchase intent.
const PREMIUM_SDK_NAMESPACE="ifundPremiumPayPal";
let scriptPromise,scriptClient;
function loadPayPal(clientId){
  if(scriptPromise)return scriptClient===clientId?scriptPromise:Promise.reject(Error("PayPal merchant changed. Reload checkout."));
  scriptClient=clientId;
  scriptPromise=new Promise((resolve,reject)=>{
    if(window[PREMIUM_SDK_NAMESPACE]?.Buttons&&window[PREMIUM_SDK_NAMESPACE]?.CardFields){
      resolve(window[PREMIUM_SDK_NAMESPACE]);return;
    }
    const script=document.createElement("script");
    script.setAttribute("data-namespace",PREMIUM_SDK_NAMESPACE);
    script.src="https://www.paypal.com/sdk/js?client-id="+encodeURIComponent(clientId)+
      "&components=buttons,card-fields&currency=USD&intent=capture";
    script.async=true;
    script.onload=()=>window[PREMIUM_SDK_NAMESPACE]?.CardFields&&window[PREMIUM_SDK_NAMESPACE]?.Buttons
      ?resolve(window[PREMIUM_SDK_NAMESPACE]):reject(Error("PayPal Card Fields SDK unavailable"));
    script.onerror=()=>reject(Error("PayPal Card Fields SDK unavailable"));
    document.head.appendChild(script);
  }).catch(error=>{scriptPromise=null;scriptClient=null;throw error});
  return scriptPromise;
}
async function api(path,options={}){
  const response=await fetch(path,{...options,cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false){
    const reason=typeof data.error==="string"?data.error:"premium_checkout_unavailable";
    const failure=new Error("Premium checkout could not complete the requested step.");
    failure.code=reason;
    failure.httpStatus=response.status;
    throw failure;
  }
  return data;
}
async function memberToken(){
  const {data,error}=await authClient().auth.getSession();
  if(error||!data?.session?.access_token)throw Error("Sign in to purchase Premium.");
  return data.session.access_token;
}
export default function PremiumOneTimeCheckout({method,activeSubscription=false}){
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false);
  const [sdkReady,setSdkReady]=useState(false),[cardReady,setCardReady]=useState(false);
  const [error,setError]=useState(""),[complete,setComplete]=useState(null);
  const [statusChecking,setStatusChecking]=useState(false);
  const [readinessRetry,setReadinessRetry]=useState(0);
  const [readinessChecking,setReadinessChecking]=useState(true);
  const [checkoutPhase,setCheckoutPhase]=useState("idle");
  const [feeSchedule,setFeeSchedule]=useState(null);
  const [serverFee,setServerFee]=useState(null);
  const [serverTotal,setServerTotal]=useState(null);
  // Optional fee cover: pre-selected at the full computed fee (opt-out),
  // adjustable down to $0 or up to the suggestion. An empty input means
  // the full suggestion. Kept in a ref so the payment buttons read the
  // current cover at approval time without re-rendering the card fields.
  const [coverOn,setCoverOn]=useState(true);
  const [coverInput,setCoverInput]=useState("");
  const coverRef=useRef(null);
  const [fieldErrors,setFieldErrors]=useState({number:false,expiry:false,cvv:false});
  const [walletNotice,setWalletNotice]=useState("");
  const [purchaseState,setPurchaseState]=useState("none");
  const numberHost=useRef(null),expiryHost=useRef(null),cvvHost=useRef(null);
  const paypalHost=useRef(null),cardSession=useRef(null),intent=useRef(null);
  const submitting=useRef(false);
  const native=isNativeBundle();
  // The cover is the donor-chosen part of the computed fee: pre-selected at
  // the full suggestion (opt-out), adjustable down to $0 or up to the
  // suggestion. An empty input means the full suggestion; an invalid input
  // falls back to the suggestion and shows a hint.
  const suggestedFee=processingFeeCents(499,feeSchedule);
  const parsedCover=coverInput===""?null:parseCoverCents(coverInput,suggestedFee);
  const coverCents=!coverOn?0
    :coverInput===""?(suggestedFee??null)
    :(parsedCover??(suggestedFee??null));
  const coverInvalid=coverOn&&coverInput!==""&&parsedCover===null;
  useEffect(()=>{coverRef.current=coverCents;});

  async function checkPurchaseStatus(){
    setStatusChecking(true);setError("");
    try{
      const response=await api(API+"/status",{headers:{authorization:"Bearer "+await memberToken()}});
      const purchase=response.purchase;
      const state=premiumPurchaseState(purchase);
      setPurchaseState(state);
      if(state==="active"){
        setComplete(purchase.valid_until);
        intent.current=null;
        setCheckoutPhase("completed");
      }else if(state==="pending"){
        setError("Your earlier Premium checkout has not been confirmed. Do not submit another payment. Verify the receipt with PayPal or contact support before retrying.");
      }else if(state==="reversed"){
        setError("The most recent Premium payment was reversed or refunded. No Premium access was granted for that purchase.");
      }else{
        setError("No completed Premium purchase is recorded for this account. If PayPal showed a charge, contact support with the PayPal receipt before paying again.");
      }
      return state;
    }catch(_){
      setError("Purchase status could not be verified right now. If PayPal may have charged you, do not submit another payment until the status can be checked.");
      return "unknown";
    }finally{setStatusChecking(false)}
  }

  useEffect(()=>{
    let mounted=true;
    if(native||activeSubscription){setReady(false);setReadinessChecking(false);return;}
    setReadinessChecking(true);
    memberToken().then(token=>api(API+"/readiness",{
      headers:{authorization:"Bearer "+token}
    })).then(v=>{
      if(mounted)setReady(v.ready===true&&v.auto_renews===false&&v.amount_cents===499&&v.currency==="USD");
    }).catch(()=>{if(mounted)setReady(false)})
      .finally(()=>{if(mounted)setReadinessChecking(false)});
    return()=>{mounted=false;};
  },[activeSubscription,native,readinessRetry]);

  useEffect(()=>{
    if(!ready||native||activeSubscription||complete)return;
    let disposed=false,buttons=null,card=null;
    setSdkReady(false);setCardReady(false);setError("");
    setFieldErrors({number:false,expiry:false,cvv:false});setWalletNotice("");
    (async()=>{
      try{
        const cfg=await api("/api/payments/config");
        if(cfg.environment!=="live"||!cfg.client_id)throw Error("Live card checkout unavailable");
        // The fee schedule is server-configured; the Premium price is fixed
        // at $4.99, so the fee and total are known before approval.
        setFeeSchedule(parseProcessingFeeSchedule(cfg));
        const paypal=await loadPayPal(cfg.client_id);
        if(disposed)return;
        async function createOrder(channel){
          if(intent.current?.orderId)return intent.current.orderId;
          const token=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
          const requestKey=crypto.randomUUID();
          // The fee schedule loads before the payment buttons render, so
          // the cover is always known here; a null cover means checkout is
          // not ready.
          const cover=coverRef.current;
          if(cover===null||cover===undefined)throw Error("Checkout is still loading. Please wait a moment and try again.");
          let response;
          try{
            response=await api(API+"/create-order",{
              method:"POST",headers:{"content-type":"application/json",
                authorization:"Bearer "+await memberToken()},
              body:JSON.stringify({request_key:requestKey,checkout_token:token,
                payment_channel:channel,amount_cents:499,cover_tip_cents:cover,currency:"USD"})
            });
          }catch(cause){
            if(!disposed){setCheckoutPhase("create-error");setError(premiumCardErrorMessage({stage:"create",providerCode:cause?.code,hasOrder:false}));}
            throw cause;
          }
          if(!response.id||response.currency!=="USD"
            ||!Number.isSafeInteger(response.fee_cents)||response.fee_cents<0
            ||!Number.isSafeInteger(response.amount_cents)
            ||response.amount_cents!==499+response.fee_cents
            ||response.fee_cents!==cover
            ||(response.cover_tip_cents!==undefined&&response.cover_tip_cents!==cover)
            ||(response.price_cents!==undefined&&response.price_cents!==499))
            throw Error("PayPal order does not match the one-month purchase.");
          if(!disposed){setServerFee(response.fee_cents);setServerTotal(response.amount_cents);}
          intent.current={orderId:response.id,token};
          if(!disposed){setCheckoutPhase("order-created");setPurchaseState("pending");}
          return response.id;
        }
        async function onApprove(data){
          if(disposed)return;
          if(!intent.current||data?.orderID!==intent.current.orderId){
            setCheckoutPhase("review");
            setError("PayPal returned an unexpected order reference. No access was granted. Check your purchase status before trying again.");
            return;
          }
          setBusy(true);
          try{
            const result=await api(API+"/capture-order",{
              method:"POST",headers:{"content-type":"application/json",
                authorization:"Bearer "+await memberToken()},
              body:JSON.stringify({order_id:intent.current.orderId,checkout_token:intent.current.token})
            });
            if(result.ok!==true||result.status!=="captured"||!result.valid_until)
              throw Error("Payment receipt was not verified. Check account status before retrying.");
            setComplete(result.valid_until);
            setPurchaseState("active");
            setCheckoutPhase("completed");
            intent.current=null;
          }catch(_){
            if(!disposed){setCheckoutPhase("review");setError(premiumCardErrorMessage({stage:"capture",hasOrder:true}));}
            // Do not re-capture or start a second order if PayPal may have charged.
            if(!disposed)void checkPurchaseStatus();
          }
          finally{if(!disposed)setBusy(false)}
        }
        // Single-sheet checkout: the PayPal wallet always renders in its own
        // section below the card form, in a visible host (a hidden PayPal
        // button can fail iframe rendering). A wallet failure is a non-fatal
        // notice and must never prevent direct card checkout.
        try{
          buttons=paypal.Buttons({createOrder:()=>createOrder("paypal"),onApprove,
            onCancel:()=>{if(!disposed)setBusy(false)},
            onError:()=>{if(!disposed){setCheckoutPhase("review");setError(premiumCardErrorMessage({stage:"checkout",hasOrder:Boolean(intent.current?.orderId)}));}},
            style:{layout:"vertical",label:"paypal",shape:"rect"}});
          if(paypalHost.current)await buttons.render(paypalHost.current);
        }catch{
          if(!disposed)setWalletNotice("PayPal wallet checkout is unavailable. Direct card checkout above may still be available.");
        }
        if(disposed)return;
        // Card readiness is derived from this run's local render results, not
        // from cardReady state: the state value read here would still be the
        // previous render's value on the first run.
        let cardBecameReady=false;
        if(typeof paypal.CardFields==="function"){
          card=paypal.CardFields({
            createOrder:()=>createOrder("card"),onApprove,
            onError:error=>{if(!disposed){setCheckoutPhase("card-error");setError(current=>current||premiumCardErrorMessage({stage:"card",providerCode:error?.code||error?.name,hasOrder:Boolean(intent.current?.orderId)}));}},
            onCancel:()=>{if(!disposed){setCheckoutPhase("review");setError("Card authentication was canceled. Check your purchase status before submitting another payment.");}}
          });
          if(card.isEligible()){
            cardSession.current=card;
            // Only the three required PayPal-hosted card inputs are collected.
            // Render them independently: one field failure must not kill the
            // form, and each failed field names its own fallback.
            const hosted=[card.NumberField(),card.ExpiryField(),card.CVVField()];
            const hosts=[numberHost.current,expiryHost.current,cvvHost.current];
            const renderField=(field,host)=>{
              try{return field.render(host);}
              catch(e){return Promise.reject(e);}
            };
            const results=await Promise.allSettled(hosted.map((field,index)=>renderField(field,hosts[index])));
            if(disposed)return;
            const failed={number:results[0].status==="rejected",
              expiry:results[1].status==="rejected",cvv:results[2].status==="rejected"};
            setFieldErrors(failed);
            if(!results.every(result=>result.status==="rejected")){
              cardBecameReady=true;
              setCardReady(true);
            }
          }
        }
        if(!disposed){
          if(method==="card"&&!cardBecameReady){
            setError("PayPal did not enable direct card entry for this merchant or browser. PayPal checkout below remains available.");
          }
          setSdkReady(true);
        }
      }catch(_){if(!disposed){setCheckoutPhase("initialization-error");setError("Secure card checkout did not initialize. No payment has been started. Refresh the page or use PayPal checkout below.");}}
    })();
    return()=>{
      disposed=true;
      try{buttons?.close?.()}catch(_){}
      cardSession.current=null;
      for(const node of [paypalHost.current,numberHost.current,expiryHost.current,cvvHost.current]){
        try{node?.replaceChildren()}catch(_){}
      }
    };
  },[ready,native,activeSubscription,complete]);

  if(native)return <p className="text-xs text-muted-foreground">Purchases in the mobile app require separate store billing approval.</p>;
  if(activeSubscription)return <div className="mt-4 space-y-2">
    <button type="button" disabled aria-disabled="true"
      className="min-h-11 w-full rounded-xl bg-cyan-600 px-3 font-semibold text-white opacity-50">
      Pay $4.99 now — one month, no renewal
    </button>
    <p role="status" className="text-xs text-muted-foreground">
      Your existing Premium membership or account status must be verified before another payment.
      No new charge can be started.
    </p>
  </div>;
  if(!ready)return <div className="mt-4 space-y-3">
    <button type="button" disabled aria-disabled="true"
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 px-3 font-semibold text-white opacity-50">
      <CreditCard className="h-4 w-4"/> Pay $4.99 now — one month, no renewal
    </button>
    <p role="status" className="text-sm text-muted-foreground">
      {readinessChecking?"Verifying secure card checkout…":"The payment provider or your account could not be verified. No payment was started."}
    </p>
    {!readinessChecking&&<button type="button" className="ifund-interactive min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold"
      onClick={()=>setReadinessRetry(n=>n+1)}>Retry secure card checkout</button>}
  </div>;
  if(complete)return <div role="status" className="rounded-xl border border-emerald-500/30 p-4">
    <strong>One month of Premium verified.</strong>
    <p className="mt-1 text-sm">Access through {new Date(complete).toLocaleDateString()}. No future payments are scheduled.</p>
  </div>;
  const field="min-h-11 w-full rounded-lg border border-border bg-background px-2 py-2";
  // The Premium price is fixed at $4.99; the fee cover is the member's
  // choice (default: the full computed fee), and the create-order response
  // is authoritative once known.
  const displayedFee=serverFee!==null?serverFee:coverCents;
  const displayedTotal=serverTotal??(displayedFee===null?null:499+displayedFee);
  // Every amount-bearing label below must name the total actually approved
  // (price + the member's fee cover, on by default), never the bare $4.99
  // price: with the default cover the order is $5.42, and a "Pay $4.99"
  // button would understate the charge. Until the fee schedule loads the
  // total is unknown, so labels omit the amount instead of guessing.
  const totalLabel=displayedTotal===null?null:"$"+(displayedTotal/100).toFixed(2);
  // Single-sheet checkout: card first (the default), then Google Pay, then
  // PayPal — no tab switching is required to pay by card. The method picker
  // default remains card via initialBillingChoice("card").
  return <div className="mt-4 space-y-3">
    <p className="text-sm font-semibold">Pay by card · {totalLabel===null?"one month, no renewal":totalLabel+" USD once"}</p>
    <dl className="space-y-1 rounded-xl border border-border p-3 text-sm">
      <div className="flex justify-between gap-4"><dt>Premium — one month</dt><dd className="font-semibold tabular-nums">$4.99</dd></div>
      <div className="flex justify-between gap-4"><dt>PayPal fees &amp; handling</dt><dd className="font-semibold tabular-nums">{displayedFee===null?"Calculated at checkout":"$"+(displayedFee/100).toFixed(2)}</dd></div>
      <div className="flex justify-between gap-4 border-t border-border pt-2 font-bold"><dt>Total you approve</dt><dd className="tabular-nums">{totalLabel===null?"Calculated at checkout":totalLabel+" USD"}</dd></div>
    </dl>
    <label className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
      <input type="checkbox" disabled={busy} className="mt-1 h-4 w-4 accent-cyan-600" checked={coverOn} onChange={e=>setCoverOn(e.target.checked)}/>
      <span className="font-semibold">Cover PayPal fees &amp; handling (optional){suggestedFee!==null&&suggestedFee!==undefined?` — $${(suggestedFee/100).toFixed(2)}`:""} <span className="mt-1 block text-xs font-normal text-muted-foreground">Checked by default. The full $4.99 goes to your Premium month when the fee is covered; if you don&apos;t cover it, the fee comes out of the $4.99 — you still get your full month.</span></span>
    </label>
    {coverOn&&suggestedFee!==null&&suggestedFee!==undefined&&suggestedFee>0&&<label className="block text-sm font-semibold">Cover amount (USD, up to {"$"+(suggestedFee/100).toFixed(2)})
      <input type="text" inputMode="decimal" autoComplete="off" className={field} disabled={busy} value={coverInput} placeholder={"$"+(suggestedFee/100).toFixed(2)} onChange={e=>setCoverInput(e.target.value)}/>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">Leave blank to cover the full fee, or enter a smaller amount down to $0.00.</span>
    </label>}
    {coverInvalid&&<p role="alert" className="text-xs text-destructive">Enter a cover amount from $0 to {suggestedFee!==null&&suggestedFee!==undefined?"$"+(suggestedFee/100).toFixed(2):"the suggested fee"}.</p>}
    <p className="text-xs text-muted-foreground">One month of access, no automatic renewal. You may buy another month manually after it expires. PayPal charges a processing fee on every PayPal payment; covering it is optional — if you cover it, the full $4.99 goes to your Premium month; if you don&apos;t, the fee comes out of the $4.99 and you still get your full month.</p>
    <p className="text-xs text-muted-foreground">Visa, Mastercard, Discover, and American Express may be used when enabled by PayPal for this merchant and card. American Express cards have a four-digit security code. No PayPal account is needed for eligible direct card payments.</p>
    <section aria-label="Secure one-time card fields" className="space-y-2">
      <label className="block text-xs">Card number<div className={field} ref={numberHost}/></label>
      {fieldErrors.number&&<p role="alert" className="text-xs text-destructive">Card number field could not load. PayPal checkout below remains available.</p>}
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">Expiry<div className={field} ref={expiryHost}/></label>
        <label className="text-xs">Security code<div className={field} ref={cvvHost}/></label>
      </div>
      {fieldErrors.expiry&&<p role="alert" className="text-xs text-destructive">Expiry field could not load. PayPal checkout below remains available.</p>}
      {fieldErrors.cvv&&<p role="alert" className="text-xs text-destructive">Security code field could not load. PayPal checkout below remains available.</p>}
      <button type="button" disabled={!cardReady||busy||statusChecking||submitting.current||purchaseState==="pending"} onClick={async()=>{
        if(submitting.current||!cardSession.current||intent.current?.orderId)return;
        setError("");setCheckoutPhase("validating");
        try{
          // PayPal CardFields checks the actual hosted, PCI-scoped inputs.
          // Incomplete/invalid fields have not created an order or charge.
          const state=await cardSession.current.getState();
          if(!state?.isFormValid){
            setCheckoutPhase("invalid");
            setError(premiumCardErrorMessage({stage:"invalid"}));
            return;
          }
          submitting.current=true;
          setBusy(true);setCheckoutPhase("submitting");
          await cardSession.current.submit();
        }catch(cause){
          const hasOrder=Boolean(intent.current?.orderId);
          setCheckoutPhase(hasOrder?"review":"invalid");
          setError(current=>current||premiumCardErrorMessage({stage:hasOrder?"capture":"fields",providerCode:cause?.code||cause?.name,hasOrder}));
        }finally{
          submitting.current=false;setBusy(false);
        }
      }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 px-3 font-semibold text-white disabled:opacity-50">
        {busy?<Loader2 className="h-4 w-4 animate-spin"/>:<CreditCard className="h-4 w-4"/>}
        {busy?"Processing secure card payment…":totalLabel===null?"Pay by card now":"Pay "+totalLabel+" by card now"}
      </button>
      {!cardReady&&<p role="status" className="text-xs text-muted-foreground">
        {sdkReady
          ?"Direct card fields are not enabled for this merchant or browser. PayPal controls card eligibility. PayPal checkout below remains available."
          :"Secure card form is loading. The payment button will activate only after card fields are available."}
      </p>}
    </section>
    <section aria-label="Google Pay checkout" className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-sm font-semibold">Google Pay</p>
      <p role="status" className="text-xs text-muted-foreground">Google Pay is not yet verified for one-time Premium purchases. No Google Pay charge can be started here. Use card checkout above or PayPal checkout below.</p>
    </section>
    <section aria-label="PayPal checkout" className="space-y-2">
      <p className="text-sm font-semibold">Or pay with PayPal · {totalLabel===null?"one month, no renewal":totalLabel+" USD once"}</p>
      {!sdkReady&&<button type="button" disabled aria-disabled="true"
        className="min-h-11 w-full rounded-xl bg-cyan-600 px-3 font-semibold text-white opacity-50">
        {totalLabel===null?"Continue with PayPal":"Continue with PayPal — pay "+totalLabel+" once"}
      </button>}
      <div ref={paypalHost} aria-label="One-time PayPal payment" className="min-h-11"/>
      {!sdkReady&&<p role="status" className="text-xs text-muted-foreground">
        The secure PayPal payment button is loading. Payment cannot begin until PayPal is available.
      </p>}
      {walletNotice&&<p role="status" className="text-xs text-muted-foreground">{walletNotice}</p>}
    </section>
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <ShieldCheck className="h-4 w-4 shrink-0"/>Card details are hosted securely by PayPal. A PayPal account is not required when guest card checkout is available. IFund verifies the completed receipt before enabling Premium.
    </p>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {(purchaseState==="pending"||checkoutPhase==="review"||checkoutPhase==="card-error"||checkoutPhase==="invalid")&&<div className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-xs text-muted-foreground">{purchaseState==="pending"?"A purchase attempt may already exist. Complete receipt review before any further payment.":"Card inputs are securely hosted by PayPal. A field error does not prove a charge occurred."}</p>
      <button type="button" disabled={statusChecking||busy} onClick={checkPurchaseStatus}
        className="min-h-11 rounded-lg border border-cyan-500/40 px-4 text-sm font-semibold disabled:opacity-50">
        {statusChecking?"Checking recorded purchase…":"Check my Premium purchase status"}
      </button>
    </div>}
  </div>;
}
