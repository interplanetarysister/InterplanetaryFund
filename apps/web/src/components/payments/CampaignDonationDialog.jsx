import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CreditCard, Loader2, ShieldCheck, LockKeyhole, CircleCheck, HandHeart } from "lucide-react";
import { paymentQuoteCents, parseProcessingFeeSchedule, processingFeeCents, sliderCoverCents } from "@/lib/paymentQuote";
import FeeCoverSlider from "./FeeCoverSlider";
import { parseDonationCents } from "@/lib/donationAmount.mjs";
import GooglePayDonationButton from "./GooglePayDonationButton";
import { authClient } from "@/api/auth";
import { Link } from "react-router-dom";
import { isNativeBundle } from "@/lib/nativeApi";
import { FUELING_AMOUNT_CHIPS, feeScheduleLabel } from "@/lib/fuelingBay.mjs";
import { natureImageForCategory } from "@/lib/sectorThemes.mjs";
import { campaignCoverSource, isCampaignVideo } from "@/lib/campaignTheme.mjs";
import { useNatureImage } from "@/lib/useNatureImage";
import { allRequiredFieldsRendered, providerFormValid, withCheckoutTimeout } from "@/lib/hostedCheckout.mjs";

// PayPal-hosted card fields; no cardholder PAN/CVV touches IFund.
let sdkPromise, sdkClient;
function loadPayPal(clientId, sandbox=false) {
  const sdkKey=(sandbox?"sandbox:":"live:")+clientId;
  if (sdkPromise) return sdkClient === sdkKey ? sdkPromise : Promise.reject(new Error("Reload checkout: account changed"));
  sdkClient = sdkKey;
  const script = document.createElement("script");
  sdkPromise = withCheckoutTimeout(() => new Promise((resolve, reject) => {
    script.src = "https://www.paypal.com/sdk/js?client-id=" + encodeURIComponent(clientId)
      + (sandbox?"&components=buttons,card-fields":"&components=buttons,card-fields,googlepay")
      + "&currency=USD&intent=capture";
    script.async = true;
    script.onload = () => window.paypal?.Buttons ? resolve(window.paypal) : reject(new Error("Secure checkout is unavailable."));
    script.onerror = () => reject(new Error("Secure checkout is unavailable."));
    document.head.appendChild(script);
  })).catch(e => { script.remove(); sdkPromise = null; sdkClient = null; throw e; });
  return sdkPromise;
}
async function api(path, options={}) {
  const response = await fetch(path,{...options,cache:"no-store",
    headers:{"content-type":"application/json",...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false) {
    if(data.error==="payments_disabled") throw new Error("Campaign checkout is temporarily unavailable. No payment was started.");
    if(data.error==="capture_failed_check_receipt_before_retry") throw new Error("Payment confirmation is delayed. Check your receipt or donation history before attempting another payment.");
    throw new Error(data.error||"Checkout is temporarily unavailable.");
  }
  return data;
}
export default function CampaignDonationDialog({ campaign, open, onOpenChange, onPaid }) {
  const [amount,setAmount]=useState("25");
  const [support,setSupport]=useState(false);
  const [status,setStatus]=useState("idle");
  const [error,setError]=useState("");
  const [eligible,setEligible]=useState(null);
  const [cardValid,setCardValid]=useState(false);
  const [complete,setComplete]=useState(false);
  const [fieldErrors,setFieldErrors]=useState({number:false,expiry:false,cvv:false});
  const [walletNotice,setWalletNotice]=useState("");
  const [sdkFailed,setSdkFailed]=useState(false);
  const [loadAttempt,setLoadAttempt]=useState(0);
  const [feeSchedule,setFeeSchedule]=useState(null);
  const [serverFee,setServerFee]=useState(null);
  const [serverTotal,setServerTotal]=useState(null);
  // Optional fee cover: pre-selected at the full computed fee (opt-out),
  // adjustable down to $0 or up to the suggestion. An empty input means
  // the full suggestion.
  const [coverOn,setCoverOn]=useState(true);
  const [coverChoice,setCoverChoice]=useState(null);
  const paypalHost=useRef(null), numberHost=useRef(null),expiryHost=useRef(null),cvvHost=useRef(null);
  const latestCheckout=useRef(null), submitting=useRef(false), orderStarted=useRef(false);
  const attempt=useRef(null), approvalTimer=useRef(null);
  // Only a non-sensitive pending flag is kept for this tab. It is not a
  // financial record or a receipt; the server remains authoritative.
  const pendingKey="ifund-checkout-pending:"+campaign?.id;
  const [checkRequired,setCheckRequired]=useState(false);
  const checkPaymentMessage="Payment status could not be confirmed. Check your PayPal receipt or My Giving before attempting another payment. Contact support if the status remains unclear.";
  const clearApprovalTimer=()=>{clearTimeout(approvalTimer.current);approvalTimer.current=null;};
  const rememberPending=()=>{try{sessionStorage.setItem(pendingKey,"1");}catch(_){}};
  const forgetPending=()=>{try{sessionStorage.removeItem(pendingKey);}catch(_){}};
  const pendingInTab=()=>{try{return sessionStorage.getItem(pendingKey)==="1";}catch(_){return false;}};
  const isCurrent=a=>attempt.current===a&&!a.invalid;
  const finishUncertain=a=>{
    if(!isCurrent(a))return;
    a.invalid=true;clearApprovalTimer();submitting.current=false;
    orderStarted.current=true;rememberPending();
    setCardValid(false);setCheckRequired(true);setStatus("check_payment");setError(checkPaymentMessage);
  };
  const finishBeforeOrder=a=>{
    if(!isCurrent(a))return;
    a.invalid=true;attempt.current=null;clearApprovalTimer();submitting.current=false;
    setCardValid(false);setStatus("loading");
    // Reinvalidate the provider generation before another card attempt.
    setLoadAttempt(n=>n+1);
  };
  const failAttempt=a=>{
    if(!isCurrent(a))return;
    if(a.orderRequested)finishUncertain(a);else finishBeforeOrder(a);
  };
  const waitForApproval=a=>{
    clearApprovalTimer();
    approvalTimer.current=setTimeout(()=>finishUncertain(a),180000);
  };
  useEffect(()=>()=>{clearTimeout(approvalTimer.current);},[]);
  useEffect(()=>{
    if(open&&pendingInTab()&&!attempt.current){
      orderStarted.current=true;setCheckRequired(true);setStatus("check_payment");setError(checkPaymentMessage);
    }
  },[open,pendingKey]);
  const cardSession=useRef(null), tokens=useRef(new Map()), keys=useRef(new Map()), checkoutTokens=useRef(new Map()), latestPaid=useRef(onPaid);
  useEffect(()=>{latestPaid.current=onPaid;});
  const nativeCheckoutUnavailable = isNativeBundle();
  const natureKey = natureImageForCategory(campaign?.category);
  const natureSrc = useNatureImage(natureKey);
  const campaignCover = campaignCoverSource(campaign || {});
  const campaignThumb = campaignCover && !isCampaignVideo(campaignCover) ? campaignCover : "";
  // The preview site accepts only isolated PayPal sandbox payments.
  const sandboxMode = typeof window !== "undefined" &&
    /^(?:[a-z0-9-]+\.)?interplanetaryfund-migration\.pages\.dev$/.test(window.location.hostname);
  const mode = sandboxMode ? "sandbox" : "live";
  const checkoutLocked=status==="capturing"||status==="submitting"||status==="authorizing"||checkRequired||complete;
  const parsedGift=parseDonationCents(amount);
  const gift=parsedGift ?? 0;
  const valid=parsedGift !== null;
  const checkoutAllowed=valid&&(!sandboxMode||gift<=10000);
  const tip=valid&&support&&!sandboxMode?Math.round(gift*.10):0;
  const suggestedFee=valid?processingFeeCents(gift+tip,feeSchedule):null;
  // The cover is the donor-chosen part of the computed fee. An invalid
  // typed amount falls back to the suggestion and shows a hint; the server
  // validates the cover actually sent.
  const coverCents=!coverOn||sandboxMode?0:sliderCoverCents(coverChoice,suggestedFee);
  const quote = valid ? paymentQuoteCents(gift, tip, "paypal", feeSchedule, coverCents) : null;
  // The fee shown before approval comes from the server fee schedule; the
  // create-order response is authoritative and replaces it once known.
  const displayedFee=serverFee!==null?serverFee:quote?.processingCents;
  const displayedTotal=serverTotal ?? quote?.totalCents ?? gift+tip;
  const requestKey=channel=>{
    const key=[campaign?.id,gift,tip,coverCents,channel].join("|");
    if(!keys.current.has(key))keys.current.set(key,crypto.randomUUID().replace(/-/g,""));
    return keys.current.get(key);
  };
  const begin=async channel=>{
    if(checkRequired||pendingInTab()||complete)throw new Error("Check your payment status before starting another checkout.");
    if(!checkoutAllowed||!campaign?.id)throw new Error("Enter a valid donation amount");
    if(campaign.status!=="active"||campaign.preview_only)throw new Error("This campaign is not accepting donations.");
    // A synchronous lock covers every channel, including two callbacks
    // arriving before React commits its next render.
    let a=attempt.current;
    if(channel==="card"){
      if(!a||a.channel!==channel||a.phase!=="submitting"||!isCurrent(a))throw new Error("Checkout is busy");
    }else{
      if(a||submitting.current||status!=="ready")throw new Error("Checkout is busy");
      a={channel,phase:"creating",orderRequested:false,invalid:false};
      attempt.current=a;
    }
    a.phase="creating";setStatus("authorizing");
    try{
      let orderId;
      if(sandboxMode){
        if(tip!==0||coverCents!==0||gift>10000)throw new Error("Invalid sandbox quote");
        a.orderRequested=true;orderStarted.current=true;rememberPending();
        const result=await withCheckoutTimeout(()=>api("/api/paypal/sandbox/orders",{method:"POST",
          body:JSON.stringify({campaign_id:campaign.id,amount_cents:gift})}));
        if(!isCurrent(a)||result.mode!=="sandbox"||!result.order_id)throw new Error("Sandbox order could not be verified.");
        orderId=result.order_id;
      }else{
        const key=requestKey(channel);
        let checkoutToken=checkoutTokens.current.get(key);
        if(!checkoutToken){
          checkoutToken=crypto.randomUUID().replace(/-/g,"")+crypto.randomUUID().replace(/-/g,"");
          checkoutTokens.current.set(key,checkoutToken);
        }
        if(coverCents===null)throw new Error("Checkout is still loading.");
        const {data:sessionData,error:sessionError}=await withCheckoutTimeout(()=>authClient().auth.getSession());
        if(!isCurrent(a)||sessionError)throw new Error("Account session could not be checked.");
        const session=sessionData?.session;
        const accessToken=session&&!session.user?.is_anonymous?session.access_token:null;
        a.orderRequested=true;orderStarted.current=true;rememberPending();
        const data=await withCheckoutTimeout(()=>api("/api/payments/create-order",{method:"POST",
          headers:accessToken?{"authorization":"Bearer "+accessToken}:{},
          body:JSON.stringify({campaign_id:campaign.id,gift_cents:gift,optional_support_cents:tip,
            cover_tip_cents:coverCents,payment_channel:channel,request_key:key,checkout_token:checkoutToken})}));
        if(!isCurrent(a)||!data.id||data.checkout_token!==checkoutToken||data.environment!=="live")
          throw new Error("This payment needs review. No payment was confirmed.");
        if(!Number.isSafeInteger(data.amount_cents)||!Number.isSafeInteger(data.fee_cents)||data.fee_cents<0||
          data.amount_cents!==gift+tip+data.fee_cents||data.fee_cents!==coverCents||
          (data.cover_tip_cents!==undefined&&data.cover_tip_cents!==coverCents)||
          data.gift_cents!==gift||data.optional_support_cents!==tip)
          throw new Error("The payment charge changed. Do not approve checkout.");
        setServerFee(data.fee_cents);setServerTotal(data.amount_cents);
        tokens.current.set(data.id,checkoutToken);orderId=data.id;
      }
      a.orderId=orderId;a.phase="awaiting_approval";waitForApproval(a);
      return orderId;
    }catch(e){failAttempt(a);throw e;}
  };
  const capture=async data=>{
    const id=data?.orderID,token=tokens.current.get(id),a=attempt.current;
    if(!a||!isCurrent(a)||a.phase!=="awaiting_approval"||id!==a.orderId||(!sandboxMode&&!token))
      throw new Error("This payment needs review. No payment was confirmed.");
    a.phase="capturing";clearApprovalTimer();setStatus("capturing");
    try{
      if(sandboxMode){
        const result=await withCheckoutTimeout(()=>api("/api/paypal/sandbox/capture",{
          method:"POST",body:JSON.stringify({order_id:id})}));
        if(!isCurrent(a)||result.mode!=="sandbox"||result.status!=="captured"||!result.capture_id)
          throw new Error("Sandbox capture requires reconciliation.");
        // Never credit a test receipt to My Giving or the real donation ledger.
        a.invalid=true;attempt.current=null;forgetPending();orderStarted.current=false;
        setComplete(true);setStatus("complete");return;
      }
      const result=await withCheckoutTimeout(()=>api("/api/payments/capture-order",{
        method:"POST",body:JSON.stringify({order_id:id,checkout_token:token})}));
      if(!isCurrent(a)||result.ok!==true||result.status!=="captured"||!result.donation_id)
        throw new Error("This payment needs review. No payment was confirmed.");
      a.invalid=true;attempt.current=null;forgetPending();orderStarted.current=false;
      tokens.current.delete(id);setComplete(true);setStatus("complete");
      try{latestPaid.current?.(result);}catch(_){}
    }catch(e){finishUncertain(a);throw e;}
  };
  const providerError=channel=>{
    const a=attempt.current;
    if(a?.channel===channel&&isCurrent(a))failAttempt(a);
    else if(!a&&!checkRequired){
      if(channel==="card")setCardValid(false);
      setWalletNotice("Secure checkout could not respond. Reload secure checkout or use an available payment option.");
    }
  };
  const providerCancel=channel=>{
    const a=attempt.current;
    if(!a||!isCurrent(a)||a.channel!==channel)return;
    // Only a definitive cancellation before capture can unlock retry.
    if(a.phase==="capturing"||a.phase==="creating"){failAttempt(a);return;}
    a.invalid=true;attempt.current=null;clearApprovalTimer();forgetPending();
    submitting.current=false;orderStarted.current=false;setCardValid(false);
    setStatus("loading");setError("");setLoadAttempt(n=>n+1);
  };
  const walletInterrupted=id=>{
    const a=attempt.current;
    if(a?.channel==="googlepay"&&a.orderId===id&&isCurrent(a))finishUncertain(a);
  };
  // Keep the mounted PayPal fields across valid quote edits; order creation
  // still uses the latest committed quote, not the mount-time amount.
  useLayoutEffect(()=>{latestCheckout.current={begin,capture,providerError,providerCancel};});
  useEffect(()=>{
    setServerFee(null);setServerTotal(null);
  },[campaign?.id,gift,tip,coverCents]);
  const retryCheckout=()=>{
    if(orderStarted.current||submitting.current||checkoutLocked)return;
    setSdkFailed(false);setLoadAttempt(n=>n+1);
  };
  const submitCard=async()=>{
    if(submitting.current||!cardSession.current||!cardValid||status!=="ready"||attempt.current||checkRequired||pendingInTab())return;
    const a={channel:"card",phase:"submitting",orderRequested:false,invalid:false};
    attempt.current=a;submitting.current=true;setStatus("submitting");setError("");
    try{
      const card=cardSession.current;
      const state=await withCheckoutTimeout(()=>card.getState());
      if(!isCurrent(a)||cardSession.current!==card)throw new Error("Checkout changed");
      if(!providerFormValid(state)){
        a.invalid=true;attempt.current=null;setCardValid(false);setStatus("ready");
        setError("Check all three card fields before confirming.");return;
      }
      // Provider interaction can include a bank challenge; allow time, but
      // don't let an abandoned provider promise trap the donor forever.
      await withCheckoutTimeout(()=>card.submit(),180000);
      if(isCurrent(a)&&a.phase==="submitting")finishBeforeOrder(a);
    }catch(_){failAttempt(a);}
    finally{if(!attempt.current||attempt.current===a)submitting.current=false;}
  };
  useEffect(()=>{
    // Do not load PayPal buttons or hosted card fields inside an unapproved
    // native store build. The website checkout remains unchanged.
    if(nativeCheckoutUnavailable)return;
    if(!open||checkRequired||pendingInTab()||!checkoutAllowed||!campaign?.id||campaign.status!=="active"||campaign.preview_only)return;
    let cancelled=false,buttons=null,sdkLoaded=false;
    const fields=[];
    setError("");setStatus("loading");setEligible(null);setCardValid(false);
    setFieldErrors({number:false,expiry:false,cvv:false});
    setWalletNotice("");setSdkFailed(false);
    (async()=>{
      try{
        const config=await withCheckoutTimeout(()=>api(sandboxMode?"/api/paypal/sandbox/config":"/api/payments/config"));
        if(cancelled)return;
        if(config.environment!==mode||!config.client_id)
          throw new Error((sandboxMode?"Sandbox test":"Live")+" checkout is unavailable. No payment was started.");
        // The fee schedule is server-configured; the sandbox config has
        // none, which is correct — sandbox test payments carry no fee.
        setFeeSchedule(parseProcessingFeeSchedule(config));
        const paypal=await loadPayPal(config.client_id,sandboxMode);
        sdkLoaded=true;
        if(cancelled)return;
        const onApprove=async data=>{
          if(cancelled)throw new Error("Checkout closed");
          return latestCheckout.current.capture(data);
        };
        buttons=paypal.Buttons({
          createOrder:()=>{if(cancelled||submitting.current)throw new Error("Checkout is busy");return latestCheckout.current.begin("paypal");},onApprove,
          onError:()=>{if(!cancelled)latestCheckout.current.providerError("paypal");},
          onCancel:()=>{if(!cancelled)latestCheckout.current.providerCancel("paypal");},
          style:{layout:"vertical",shape:"rect",label:"paypal"},
        });
        // Wallet rendering is decoupled from card checkout: a wallet failure
        // is a non-fatal notice, never an error that hides the card form.
        // Guard the deferred render so a dialog closed first never renders
        // PayPal buttons into a detached node.
        if(paypalHost.current)void withCheckoutTimeout(()=>{
          if(cancelled||!paypalHost.current?.isConnected)return;
          return buttons.render(paypalHost.current);
        }).catch(()=>{if(!cancelled)setWalletNotice("PayPal wallet checkout is unavailable. Direct card checkout may still be available.");});
        if(typeof paypal.CardFields==="function"){
          const card=paypal.CardFields({
            createOrder:()=>{if(cancelled)throw new Error("Checkout closed");return latestCheckout.current.begin("card");},onApprove,
            inputEvents:{onChange:state=>{if(!cancelled)setCardValid(providerFormValid(state));}},
            onError:()=>{if(!cancelled)latestCheckout.current.providerError("card");},
            onCancel:()=>{if(!cancelled)latestCheckout.current.providerCancel("card");},
          });
          if(card.isEligible()){
            // All three fields are mandatory. Close stale provider instances
            // instead of only detaching their iframes on a mobile browser.
            const renderField=(field,host)=>{
              fields.push(field);
              return withCheckoutTimeout(()=>{
                if(cancelled||!host?.isConnected)throw new Error("Checkout closed");
                return field.render(host);
              });
            };
            const results=await Promise.allSettled([
              renderField(card.NumberField(),numberHost.current),
              renderField(card.ExpiryField(),expiryHost.current),
              renderField(card.CVVField(),cvvHost.current),
            ]);
            if(cancelled)return;
            const failed={number:results[0].status==="rejected",
              expiry:results[1].status==="rejected",cvv:results[2].status==="rejected"};
            setFieldErrors(failed);
            const ready=allRequiredFieldsRendered(results);
            cardSession.current=ready?card:null;
            setEligible(ready);
          }else if(!cancelled)setEligible(false);
        }else if(!cancelled)setEligible(false);
        if(!cancelled&&!attempt.current&&!pendingInTab())setStatus("ready");
      }catch(e){if(!cancelled){setError(e.message||"Secure checkout is unavailable.");setStatus("error");if(!sdkLoaded)setSdkFailed(true);}}
    })();
    return ()=>{
      cancelled=true;
      try{Promise.resolve(buttons?.close?.()).catch(()=>{});}catch(_){}
      for(const field of fields){
        try{Promise.resolve(field.close?.()).catch(()=>{});}catch(_){}
      }
      cardSession.current=null;
      for(const node of [paypalHost.current,numberHost.current,expiryHost.current,cvvHost.current]) {
        try{node?.replaceChildren();}catch(_){}
      }
    };
  },[nativeCheckoutUnavailable,open,campaign?.id,campaign?.status,campaign?.preview_only,checkoutAllowed,sandboxMode,mode,loadAttempt,checkRequired]);
  // Native payment eligibility remains provider- and store-policy gated.
  // Preserve access to financial history while preventing an unusable PayPal
  // iframe or a misleading payment success state inside the native shell.
  if (nativeCheckoutUnavailable) return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ifund-donate-sheet max-w-md bg-white p-6 text-slate-900">
        <DialogHeader>
          <DialogTitle>Mobile donations are not available yet</DialogTitle>
          <DialogDescription>
            Donations are not available in this app yet because the required
            app-store and provider checks are not complete. No payment
            was started or recorded.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-slate-700" role="status">
          Your existing campaign and giving records remain available through
          your signed-in account.
        </p>
        <Link to="/giving" className="inline-flex min-h-11 items-center rounded-lg
          bg-slate-900 px-4 py-2 text-sm font-semibold text-white">View My Giving</Link>
      </DialogContent>
    </Dialog>
  );
  const field="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2";
  return <Dialog open={open} onOpenChange={value=>{
    if(!value&&(status==="capturing"||status==="authorizing"||submitting.current))return;
    if(!value&&!checkRequired){orderStarted.current=false;setServerFee(null);setServerTotal(null);setCardValid(false);tokens.current.clear();keys.current.clear();checkoutTokens.current.clear();setComplete(false);setError("");}
    if(!value&&checkRequired){setCardValid(false);setComplete(false);}
    onOpenChange?.(value);
  }}>
    <DialogContent className="ifund-donate-sheet flex max-h-[calc(100dvh-1rem)] flex-col gap-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-3xl border border-[#dce4f2] bg-white p-0 shadow-[0_24px_80px_rgba(0,48,135,.2)] sm:max-h-[min(90dvh,52rem)] sm:max-w-xl">
      <DialogHeader className="ifund-donate-header space-y-3 border-b border-[#e5ebf5] bg-gradient-to-b from-[#f2f7ff] to-white px-5 pb-5 pt-6 text-left sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
          <p className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[.16em] text-[#003087]"><HandHeart className="h-4 w-4" aria-hidden="true" /> Fueling Bay · Donate</p>
          <span className="ifund-donate-secure-pill inline-flex items-center gap-1.5 rounded-full border border-[#c5d6ee] bg-white px-3 py-1 text-xs font-semibold text-[#003087]"><LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" /> Secure checkout by PayPal</span>
        </div>
        <div className="ifund-fueling-integrated">
          {natureSrc && <div aria-hidden="true" className="ifund-fueling-backdrop" style={{ backgroundImage: `url(${natureSrc})` }} />}
        <div className="ifund-fueling-overlay flex items-start gap-3">
          {campaignThumb && <img src={campaignThumb} alt="" loading="lazy" className="h-[72px] w-24 shrink-0 rounded-xl bg-slate-950 object-contain" />}
          <DialogTitle className="min-w-0 text-xl font-bold leading-snug text-[#11264b] sm:text-2xl">Fuel This Mission<span className="block text-sm font-semibold text-slate-600">Donate to {campaign?.title || "this campaign"}</span></DialogTitle>
        </div>
        </div>
        <DialogDescription className="text-sm text-slate-600">{sandboxMode
          ?"SANDBOX TEST ONLY - no real money, donation or withdrawal will be recorded. Use a PayPal sandbox Personal buyer account."
          :"Review your payment before approving it securely with PayPal. You do not need an IFund account, and you can choose to donate as a guest. PayPal decides whether guests can pay by card. Guest donations are not automatically added to an IFund giving history."}</DialogDescription>
      </DialogHeader>
      {checkRequired?<div role="alert" className="m-5 space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
        <h3 className="font-bold">Check your payment status</h3>
        <p className="text-sm">{checkPaymentMessage}</p>
        <p className="text-xs">Payment methods are paused for this checkout. You can close this window safely.</p>
        {!sandboxMode&&<Link to="/giving" className="inline-flex min-h-11 items-center rounded-xl border border-current px-4 py-2 text-sm font-semibold">View My Giving</Link>}
        <button type="button" onClick={()=>onOpenChange?.(false)} className="block min-h-11 rounded-xl border border-current px-4 py-2 text-sm font-semibold">Close checkout</button>
      </div>:complete?<div role="status" className="m-5 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
        <p className="font-bold"><CircleCheck className="mr-2 inline h-5 w-5" aria-hidden="true" />{sandboxMode?"Sandbox capture verified. No real donation was recorded.":"Donation verified with PayPal and recorded. Thank you!"}</p>
        <p className="text-sm">{sandboxMode?"This is a test receipt only. It is excluded from financial totals and withdrawals.":"If you were signed in, you can find your verified receipt in My Giving. Guest donations are private and are not automatically added to an IFund giving history."}</p>
        {!sandboxMode&&<Link to="/giving" className="inline-flex min-h-11 items-center rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-100">View My Giving</Link>}
      </div>:
      <div className="space-y-4 px-5 py-5 sm:px-6">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-slate-900">Choose your donation</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {FUELING_AMOUNT_CHIPS.map(value=><button key={value} type="button" disabled={checkoutLocked} aria-pressed={Number(amount)===value}
              className={Number(amount)===value
                ? "ifund-donate-chip-selected min-h-11 rounded-xl border-2 border-cyan-500 bg-cyan-50 text-sm font-bold text-blue-950 shadow-sm"
                : "ifund-donate-chip min-h-11 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:border-cyan-500"}
              onClick={()=>setAmount(String(value))}>{"$"+value}</button>)}
          </div>
        </div>
        <label className="block text-sm font-semibold text-slate-900">Other amount (USD)
          <input type="text" inputMode="decimal" autoComplete="off" className={field} disabled={checkoutLocked} value={amount} onChange={e=>setAmount(e.target.value)}/>
        </label>
        <label className="flex items-start gap-3 rounded-xl border border-[#dbe6f5] bg-[#f9fbff] px-4 py-4 text-sm text-[#173764]">
          <input type="checkbox" disabled={checkoutLocked||sandboxMode} className="mt-1 h-4 w-4 accent-cyan-600" checked={!sandboxMode&&support} onChange={e=>setSupport(e.target.checked)}/>
          <span className="font-semibold">Station Support — Add 10% optional support for Interplanetary Fund <span className="mt-1 block text-xs font-normal text-slate-600">Entirely optional, separate from the campaign donation; unchecked by default.</span></span>
        </label>
        {!sandboxMode&&<label className="flex items-start gap-3 rounded-xl border border-[#dbe6f5] bg-[#f9fbff] px-4 py-4 text-sm text-[#173764]">
          <input type="checkbox" disabled={checkoutLocked} className="mt-1 h-4 w-4 accent-cyan-600" checked={coverOn} onChange={e=>setCoverOn(e.target.checked)}/>
          <span className="font-semibold">Cover PayPal fees &amp; handling (optional){feeScheduleLabel(feeSchedule)?` (${feeScheduleLabel(feeSchedule)})`:""}{suggestedFee!==null&&suggestedFee!==undefined?` — $${(suggestedFee/100).toFixed(2)}`:""} <span className="mt-1 block text-xs font-normal text-slate-600">Checked by default. The campaign receives your full gift when the fee is covered; if you don&apos;t cover it, the fee comes out of your gift.</span></span>
        </label>}
        {!sandboxMode&&coverOn&&<FeeCoverSlider suggestedFee={suggestedFee} coverCents={coverCents} disabled={checkoutLocked} onChoose={setCoverChoice} />}
        {valid&&<section aria-label="Your PayPal payment summary" aria-live="polite" className="overflow-hidden rounded-2xl border border-[#c9d9f1] bg-[#f6f9ff] text-sm text-[#183153] shadow-sm">
          <div className="flex items-center justify-between border-b border-[#dce6f5] bg-white px-4 py-3">
            <h3 className="font-bold text-[#003087]">Mission Payload<span className="block text-xs font-semibold text-slate-600">Your payment summary</span></h3>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#127549]"><CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> Reviewed before payment</span>
          </div>
          <dl className="space-y-2 px-4 py-4">
            <div className="flex justify-between gap-4"><dt>Campaign donation</dt><dd className="font-semibold tabular-nums">{"$"+(gift/100).toFixed(2)}</dd></div>
            <div className="flex justify-between gap-4"><dt>Station Support (optional IFund platform support)</dt><dd className="font-semibold tabular-nums">{"$"+(tip/100).toFixed(2)}</dd></div>
            <div className="flex justify-between gap-4"><dt>PayPal fees &amp; handling</dt><dd className="font-semibold tabular-nums">{displayedFee===null||displayedFee===undefined?"Calculated at checkout":"$"+(displayedFee/100).toFixed(2)}</dd></div>
            <div className="flex justify-between gap-4 border-t border-[#c9d9f1] pt-3 text-base font-extrabold text-[#003087]"><dt>Total you approve</dt><dd className="tabular-nums">{"$"+(displayedTotal/100).toFixed(2)} USD</dd></div>
          </dl>
          <p className="border-t border-[#dce6f5] bg-white px-4 py-3 text-xs leading-relaxed text-slate-600">PayPal charges fees on every PayPal payment, shown as PayPal fees &amp; handling. Covering it is optional — when you cover it, the full gift reaches the campaign; when you don&apos;t, the fee comes out of your gift. Crypto donations are not accepted in this checkout yet; if offered later they will be processor-only with the fee shown before you pay, and IFund will never hold your keys. The IFund platform fee (7% Free, 3% Premium, 1% Unlimited) is deducted from the organizer&apos;s eligible withdrawal, not charged again to you. Review the total here before approving your payment.</p>
        </section>}
        <details className="rounded-xl border border-[#dbe6f5] bg-[#f9fbff] px-4 py-2 text-sm text-[#173764]">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Fuel costs — fees, plainly</summary>
          <p className="pb-3 text-xs leading-relaxed text-slate-600">PayPal fees &amp; handling{feeScheduleLabel(feeSchedule)?` (${feeScheduleLabel(feeSchedule)})`:""} is charged by PayPal on this payment; covering it is optional and reducible to $0. The IFund platform fee (7% Free, 3% Premium, 1% Unlimited) is deducted once from the organizer&apos;s eligible withdrawal (from $10), not added to your total. Station Support is an optional 10% for IFund, unchecked unless you choose it. Donations here are one-time; monthly donations are not offered yet.</p>
        </details>
        <details className="rounded-xl border border-[#dbe6f5] bg-[#f9fbff] px-4 py-2 text-sm text-[#173764]">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Shields — secure checkout &amp; verified totals</summary>
          <p className="pb-3 text-xs leading-relaxed text-slate-600">Checkout and card fields are securely provided by PayPal; your payment details are never stored by IFund. Totals count only after PayPal capture is verified and recorded. You can donate as a guest — no IFund account, name, or email field is collected by IFund here; PayPal handles your receipt. Planets ($1 each, points/status only, never cash) are a separate purchase in the <Link to="/donate#planet-vault" className="inline-flex min-h-11 items-center font-semibold underline">Planet Vault</Link> and are not added to this total.</p>
        </details>
        {!valid?<p role="alert" className="text-xs text-red-700">Enter a valid USD amount ($1–$1,000,000) with no more than two decimal places.</p>:
          sandboxMode&&gift>10000?<p role="alert" className="text-xs text-amber-700">Sandbox test payments are limited to $100. Choose a smaller amount.</p>:
          <>
            {status==="loading"&&<p role="status" className="flex items-center gap-2 text-xs"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true"/> Loading secure checkout…</p>}
            {sdkFailed?<div role="alert" className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-4">
              <p className="text-sm font-bold text-red-800">Secure checkout could not load.</p>
              <p className="text-xs leading-relaxed text-red-700">{error||"Secure checkout is unavailable."} {orderStarted.current?"Check your receipt before retrying.":"No payment was started. The card form is hidden until checkout loads — check your connection and retry."}</p>
              <button type="button" onClick={retryCheckout} disabled={orderStarted.current} className="min-h-11 rounded-xl bg-[#003087] px-4 py-2 text-sm font-semibold text-white">Retry secure checkout</button>
            </div>:<>
            <section aria-busy={status==="capturing"} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3" aria-label="Credit or debit card checkout" style={{display:eligible===false?"none":"block"}}>
              <h3 className="flex gap-2 items-center text-sm font-semibold text-slate-900"><CreditCard className="h-4 w-4" aria-hidden="true"/> Credit or debit card</h3>
              <p className="text-xs text-slate-500">Secure card checkout supports eligible Visa, Mastercard, Discover, and American Express cards when enabled by PayPal for this merchant. American Express uses a four-digit security code. No PayPal account is required for eligible direct card payments.</p>
              <label className="block text-xs">Card number<div ref={numberHost} className={field}/></label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">Expiration<div ref={expiryHost} className={field}/></label>
                <label className="block text-xs">Security code<div ref={cvvHost} className={field}/></label>
              </div>
            </section>
            {eligible===false&&<div role="status" className="space-y-1 text-xs text-slate-500">
              <p>Direct card checkout could not load all required fields or is unavailable on this device. Use an available wallet option or reload secure checkout.</p>
              {fieldErrors.number&&<p>Card number field could not load.</p>}
              {fieldErrors.expiry&&<p>Expiration field could not load.</p>}
              {fieldErrors.cvv&&<p>Security code field could not load.</p>}
            </div>}
            <section aria-label="Confirm card payment" className="space-y-3 border-t border-slate-200 bg-white pt-4">
              <div className="space-y-1 text-center"><h3 className="text-sm font-bold text-[#003087]">Confirm Fueling<span className="block text-xs font-semibold text-slate-600">Confirm your payment securely</span></h3><p className="text-xs text-slate-600">You will approve {"$"+(displayedTotal/100).toFixed(2)} USD before any capture.</p></div>
              {eligible===true&&<button type="button" className="min-h-12 w-full rounded-xl bg-[#003087] px-4 font-semibold text-white shadow-sm hover:bg-[#002466] disabled:opacity-50"
                disabled={status!=="ready"||!eligible||!cardValid}
                onClick={submitCard}>
                {status==="capturing"||status==="submitting"?"Verifying donation…":<>Confirm Fueling<span className="block text-xs font-semibold opacity-85">Confirm card payment</span></>}
              </button>}
            </section>
            {!sandboxMode&&<section aria-label="Google Pay checkout" className="space-y-2 border-t border-slate-200 bg-white pt-4">
              <p className="text-center text-xs font-semibold text-slate-600">Or pay with Google Pay</p>
              <GooglePayDonationButton campaignId={campaign?.id} amountCents={quote?.totalCents}
                enabled={status==="ready"&&!checkoutLocked} begin={begin} capture={capture} onInterrupted={walletInterrupted}/>
            </section>}
            <section aria-label="PayPal checkout" className="relative isolate space-y-3 border-t border-slate-200 bg-white pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <p className="text-center text-xs font-semibold text-slate-600">Or pay with PayPal</p>
              <div ref={paypalHost} aria-label="Eligible PayPal payment buttons" className="relative min-h-[44px] w-full"/>
              {walletNotice&&<p role="status" className="text-xs text-slate-500">{walletNotice}</p>}
              <p className="flex items-center justify-center gap-2 text-center text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#003087]" aria-hidden="true"/> Checkout and card fields securely provided by PayPal. Your payment details are never stored by IFund.</p>
            </section>
            {!orderStarted.current&&!checkoutLocked&&status!=="loading"&&<div className="space-y-2 rounded-xl border border-slate-200 px-3 py-3 text-xs text-slate-600">
              <p>Payment fields blank or not responding? Reload the secure checkout. Any card details entered in PayPal will be cleared.</p>
              <button type="button" onClick={retryCheckout} className="min-h-11 rounded-xl border border-current px-4 py-2 font-semibold">Reload secure checkout</button>
            </div>}
            </>}
          </>}
        {status==="capturing"&&<p role="status">Verifying PayPal capture and saving your donation… Please keep checkout open.</p>}
        {error&&!sdkFailed&&<p role="alert" className="text-xs text-red-700">{error}</p>}
      </div>}
    </DialogContent>
  </Dialog>;
}
