import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { authClient } from "@/api/auth";
import { isNativeBundle } from "@/lib/nativeApi";
import { canStartVerifiedSubscription, verifiedSubscriptionPrice, PLAN_NAMES, premiumTrialCopy, planTrialDays } from "@/lib/subscriptionEnrollment.mjs";
import { Check, Loader2, ShieldCheck, RefreshCw } from "lucide-react";
import CampaignEmailAddon from "@/components/subscriptions/CampaignEmailAddon";
import SavedPaymentMethods from "@/components/subscriptions/SavedPaymentMethods";
import PremiumBillingChoices from "@/components/subscriptions/PremiumBillingChoices";
import EditorialFeaturing from "@/components/subscriptions/EditorialFeaturing";
import { trackSaasFunnel } from "@/lib/saasFunnel.mjs";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";

async function token(){
  const {data,error}=await authClient().auth.getSession();
  if(error||!data?.session?.access_token)throw new Error("Sign in again to manage subscriptions.");
  return data.session.access_token;
}
async function call(path,options={}){
  const headers={"content-type":"application/json",...(options.headers||{})};
  if(options.auth)headers.authorization="Bearer "+await token();
  const response=await fetch(path,{...options,headers,cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false)throw new Error(data.error||"Subscription service unavailable.");
  return data;
}

// Annual Premium gets the same renewal-consent gating and benefits copy as
// the monthly PremiumBillingChoices flow; subscribing still goes through
// the page's existing subscribe handler (PayPal approval, verified payment).
function AnnualPremiumCard({plan,status,statusLoad,busy,native,onSubscribe,heading=true}){
  const [renewalConsent,setRenewalConsent]=useState(false);
  const available=plan.available===true&&plan.verified===true;
  const canBegin=canStartVerifiedSubscription({plan,status,statusLoad,busy,native});
  return <article className="rounded-2xl border border-border bg-card p-5">
    {heading&&<><h2 className="text-lg font-semibold">{PLAN_NAMES[plan.tier]||plan.tier}</h2>
    <p className="mt-1 text-sm capitalize text-muted-foreground">{plan.interval}</p></>}
    <p className="mt-4 text-3xl font-bold">{verifiedSubscriptionPrice(plan)}<span className="text-sm font-normal text-muted-foreground">/year</span></p>
    <p className="mt-2 text-sm">Premium is <strong>$49.99/year</strong> — no setup fee. Cancel anytime.</p>
    <div className="mt-4 flex items-center gap-2 text-sm"><Check className="h-4 w-4"/>Verified Premium payment</div>
    <details className="ifund-stage-card mt-3 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">What's included</summary><ul className="mt-2 space-y-2 text-sm">
      <li><strong>50 AI creations a month</strong> — renewed monthly through your paid year. Unused credits do not roll over.</li>
      <li><strong>Unlimited agent questions</strong> — no daily cap while Premium is active.</li>
    </ul></details>
    <label className="mt-4 flex min-h-11 items-start gap-2 text-xs">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-cyan-600" checked={renewalConsent}
        onChange={event=>setRenewalConsent(event.target.checked)}/>
      <span>I understand that this plan bills {verifiedSubscriptionPrice(plan)} USD each year until canceled, with no setup fee, and I will approve its recurring billing agreement.</span>
    </label>
    <button type="button" disabled={!canBegin||!renewalConsent}
      onClick={()=>onSubscribe(plan)}
      className="mt-4 min-h-11 w-full rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white disabled:bg-muted disabled:text-muted-foreground">
      {busy===plan.tier+":"+plan.interval?<span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin"/>Opening PayPal…</span>:
        native?"Unavailable in the mobile app":!available?"Provider verification pending":statusLoad!=="ready"?"Verify account status first":canBegin?"Subscribe with PayPal — $49.99/year":"Subscription already pending or active"}
    </button>
    {canBegin&&!renewalConsent&&<p role="status" className="mt-2 text-xs text-muted-foreground">Acknowledge the annual renewal terms to continue.</p>}
  </article>;
}

// Unlimited gets the same renewal-consent gating as Premium: no
// subscribe button until the member acknowledges recurring billing.
function UnlimitedCard({plan,status,statusLoad,busy,native,onSubscribe}){
  const [renewalConsent,setRenewalConsent]=useState(false);
  const available=plan.available===true&&plan.verified===true;
  const canBegin=canStartVerifiedSubscription({plan,status,statusLoad,busy,native});
  const period=plan.interval==="annual"?"year":"month";
  return <article className="rounded-2xl border border-border bg-card p-5">
    <h2 className="text-lg font-semibold">{PLAN_NAMES[plan.tier]||plan.tier}</h2>
    <p className="mt-1 text-sm capitalize text-muted-foreground">{plan.interval}</p>
    <p className="mt-4 text-3xl font-bold">{verifiedSubscriptionPrice(plan)}<span className="text-sm font-normal text-muted-foreground">/{period}</span></p>
    <div className="mt-4 space-y-1 text-sm"><p>Unlimited AI creations (200/day fair use), inbox included, editorial priority, 1% withdrawal fee.</p><p className="text-muted-foreground">{available?"Verified payment required before access begins.":"Not yet available — enrollment opens once PayPal billing is verified."}</p></div>
    <label className="mt-4 flex min-h-11 items-start gap-2 text-xs">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-cyan-600" checked={renewalConsent}
        onChange={event=>setRenewalConsent(event.target.checked)}/>
      <span>I understand that this plan bills {verifiedSubscriptionPrice(plan)} USD each {period} until canceled, with no setup fee, and I will approve its recurring billing agreement.</span>
    </label>
    <button type="button" disabled={!canBegin||!renewalConsent}
      onClick={()=>onSubscribe(plan)}
      className="mt-4 min-h-11 w-full rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white disabled:bg-muted disabled:text-muted-foreground">
      {busy===plan.tier+":"+plan.interval?<span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin"/>Opening PayPal…</span>:
        native?"Unavailable in the mobile app":!available?"Not yet available":statusLoad!=="ready"?"Verify account status first":canBegin?"Subscribe with PayPal":"Subscription already pending or active"}
    </button>
    {canBegin&&!renewalConsent&&<p role="status" className="mt-2 text-xs text-muted-foreground">Acknowledge the {period}ly renewal terms to continue.</p>}
  </article>;
}

export default function Subscriptions(){
  const [plans,setPlans]=useState([]);
  const [status,setStatus]=useState(null);
  const [statusLoad,setStatusLoad]=useState("loading");
  const [providerVerified,setProviderVerified]=useState(false);
  const [adminEntitlement,setAdminEntitlement]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [oneTimePurchase,setOneTimePurchase]=useState(null);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [cancelStep,setCancelStep]=useState(false);
  const query=useMemo(()=>new URLSearchParams(window.location.search),[]);
  // Sprint 7 (2026-11-25, owner decision 5): dedicated Premium tab. The
  // Dashboard premium summary links here (/subscriptions?tab=premium). The
  // Plans tab keeps the full catalog exactly as before.
  const [tabParams,setTabParams]=useSearchParams();
  const tab=tabParams.get("tab")==="premium"?"premium":"plans";
  // /plans Subscribe and trial CTAs carry ?billing=recurring so the monthly
  // card opens with the recurring radio preselected (consent still
  // unchecked). Generic visits keep the card/one-time default.
  const initialBillingMode=tabParams.get("billing")==="recurring"?"recurring":null;
  function setTab(next){
    const nextParams=new URLSearchParams(tabParams);
    nextParams.set("tab",next==="premium"?"premium":"plans");
    setTabParams(nextParams,{replace:true});
  }
  const basicMonthly=plans.find((plan)=>plan.tier==="basic"&&plan.interval==="monthly");
  const trialDays=planTrialDays(basicMonthly);
  const basicAnnual=plans.find((plan)=>plan.tier==="basic"&&plan.interval==="annual");
  const native=isNativeBundle();
  const oneTimeActive=oneTimePurchase?.status==="captured"&&
    Number.isFinite(Date.parse(oneTimePurchase?.valid_until||""))&&
    Date.parse(oneTimePurchase.valid_until)>Date.now();

  const refresh=useCallback(async({ manual = false }={})=>{
    if(manual){setRefreshing(true);setNotice("");setError("");}
    // Plans are public; an unavailable private status endpoint must not hide
    // the catalog or falsely imply that a user has no paid subscription.
    setStatusLoad("loading");
    try {
    const [catalog,current,oneTime,entitlement]=await Promise.allSettled([
      call("/api/payments/subscriptions/plans"),
      call("/api/payments/subscriptions/status",{auth:true}),
      call("/api/payments/premium-one-time/status",{auth:true}),
      authClient().rpc("ifund_story_subscription")
    ]);
    setAdminEntitlement(entitlement.status==="fulfilled" && !entitlement.value.error && entitlement.value.data?.admin_granted===true);
    if(catalog.status==="fulfilled" && Array.isArray(catalog.value.plans)) {
      setPlans(catalog.value.plans);
    } else {
      setPlans([]);
      setError("Subscription plans are temporarily unavailable. Please retry.");
    }
    setOneTimePurchase(oneTime.status==="fulfilled"?oneTime.value.purchase||null:null);
    if(current.status==="fulfilled") {
      setStatus(current.value.subscription||null);
      setProviderVerified(current.value.provider_verified===true);
      setStatusLoad("ready");
    } else {
      setStatus(null);
      setProviderVerified(false);
      setStatusLoad("unavailable");
    }
    if(manual)setNotice(current.status==="fulfilled"
      ? "Subscription and access status refreshed. Provider verification details are shown below."
      : "Refresh completed, but subscription provider status remains unavailable. Existing access was not changed.");
    } finally {if(manual)setRefreshing(false);}
  },[]);

  useEffect(()=>{refresh().catch(e=>setError(e.message));},[refresh]);

  useEffect(()=>{
    // Provider checkout is a website-only operation until store approval.
    if(native)return;
    if(query.get("paypal_checkout")!=="return")return;
    const id=query.get("subscription_id")||query.get("ba_token");
    if(!/^I-[A-Z0-9]{10,30}$/.test(id||"")){
      setNotice("PayPal approval returned without a subscription reference. No paid access was granted.");
      return;
    }
    let active=true;
    setBusy("confirm");
    call("/api/payments/subscriptions/confirm",{method:"POST",auth:true,body:JSON.stringify({subscription_id:id})})
      .then(async result=>{
        if(!active)return;
        setNotice(result.status==="active"
          ?"PayPal verified the recurring payment and IFund recorded it in the subscription ledger."
          :result.status==="trialing"
          ?"Your Premium trial is active. Your saved payment method is charged $4.99/month when the trial ends — cancel before then to pay nothing."
          :"PayPal approval is recorded. Access remains pending until PayPal confirms your subscription.");
        await refresh();
      })
      .catch(e=>{if(active)setError(e.message);})
      .finally(()=>{if(active){setBusy("");window.history.replaceState(null,"","/subscriptions");}});
    return()=>{active=false};
  },[query,refresh,native]);

  async function subscribe(plan){
    if (!canStartVerifiedSubscription({plan,status,statusLoad,busy,native})) {
      setError("Checkout is unavailable until your account status and this PayPal plan are verified.");
      return;
    }
    setBusy(plan.tier+":"+plan.interval);setError("");setNotice("");
    try{
      const result=await call("/api/payments/subscriptions/start",{
        method:"POST",auth:true,body:JSON.stringify({tier:plan.tier,interval:plan.interval})
      });
      const u=new URL(result.approval_url);
      if(u.protocol!=="https:"||!["paypal.com","www.paypal.com"].includes(u.hostname))throw new Error("PayPal approval link was rejected.");
      window.location.assign(result.approval_url);
    }catch(e){setError(e.message);setBusy("");}
  }
  async function cancel(){
    trackSaasFunnel("cancel_confirm");
    setCancelStep(false);
    setBusy("cancel");setError("");setNotice("");
    try{
      const result=await call("/api/payments/subscriptions/cancel",{method:"POST",auth:true,body:"{}"});
      setNotice(result.status==="canceled"?"PayPal confirmed cancellation.":"Cancellation was submitted; provider status is being reconciled.");
      await refresh();
    }catch(e){setError(e.message);}finally{setBusy("");}
  }

  return <main className="mx-auto max-w-5xl space-y-7 px-4 py-8 sm:px-8">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="ifund-page-heading font-bold">Plans & subscriptions</h1>
      <p className="mt-2 text-muted-foreground">Premium $4.99/month, $49.99/year, or $4.99 once. Unlimited $9.99/month or $99.99/year. No setup fee. Withdrawal fee: 7% on Free, 3% on Premium, 1% on Unlimited.</p>
      <details className="ifund-stage-card mt-3 rounded-xl border border-border bg-card p-4 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{trialDays?`${trialDays}-day free Premium trial — card saved, no setup fee`:"Premium trial — card saved, no setup fee"}</summary><p className="mt-2 text-muted-foreground">{premiumTrialCopy(trialDays)}</p></details></div>
      <button type="button" disabled={refreshing || busy!==""} onClick={()=>refresh({manual:true}).catch(e=>setError(e.message))}
        className="ifund-interactive inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold disabled:opacity-50">
        <RefreshCw size={17} className={refreshing?"animate-spin":""} aria-hidden="true"/>
        {refreshing?"Refreshing…":"Refresh subscription"}
      </button>
    </header>
    {adminEntitlement && <section role="status" className="rounded-2xl border border-cyan-400/35 bg-cyan-400/10 p-4 text-sm">
      <strong>Administrator access · Premium-level</strong>
      <details className="ifund-stage-card mt-2 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Details</summary><p className="mt-1">Your verified administrator account receives Premium-level features with no per-account AI generation or agent question quota. Shared provider availability, abuse controls, and permissions still apply. No subscription purchase is required for this access.</p></details>
    </section>}

    {native&&<p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
      New paid subscriptions are unavailable in the iPhone and Android apps while mobile billing rules are reviewed. Existing status and cancellation remain available.
    </p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">{notice}</p>}
    {status?.status==="past_due"&&<section role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"><strong>Payment needs attention.</strong><p className="mt-1">PayPal could not collect your Premium payment, so Premium has ended. Your campaigns and data stay live on Free. Update your payment method in PayPal and subscribe again when you are ready — no new setup fee.</p></section>}
    {error&&<p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm">{error}</p>}

    <div role="tablist" aria-label="Subscription sections" className="flex flex-wrap gap-2" onKeyDown={(e)=>handleTablistKeyDown(e,setTab)}>
      {[["plans","Plans"],["premium","Premium"]].map(([id,label])=><button key={id} type="button" role="tab"
        id={`subscriptions-tab-${id}`} data-tab-id={id} tabIndex={tab===id?0:-1}
        aria-selected={tab===id} aria-controls={`subscriptions-panel-${id}`}
        onClick={()=>setTab(id)}
        className={"min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold "+(tab===id
          ?"border-primary bg-primary/10 text-primary"
          : "border-border bg-card hover:border-primary/50")}>{label}</button>)}
    </div>

    {tab==="plans"&&<div role="tabpanel" id="subscriptions-panel-plans"
      aria-labelledby="subscriptions-tab-plans" className="space-y-7">
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">1. Your subscription</h2>
      {oneTimeActive&&<div role="status" className="mt-3 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 text-sm">
        <p><strong>Premium · one-month purchase</strong></p>
        <p className="mt-1">Access expires {new Date(oneTimePurchase.valid_until).toLocaleString()}.</p>
        <p className="mt-1 text-muted-foreground">Paid once. No automatic renewal or recurring payment agreement.</p>
      </div>}
      {oneTimePurchase?.status==="refunded"||oneTimePurchase?.status==="reversed"?
        <p className="mt-2 text-sm text-muted-foreground">Your previous one-month Premium payment was refunded or reversed; it no longer provides access.</p>:null}
      {statusLoad==="loading"?<p role="status" className="mt-2 text-sm text-muted-foreground">Checking verified subscription status…</p>:
      statusLoad==="unavailable"?<div role="alert" className="mt-2 space-y-3 text-sm text-amber-700 dark:text-amber-400"><p>Your subscription status could not be verified. Existing paid access has not been changed. Checkout is paused until account status is confirmed.</p><button type="button" disabled={busy!==""} onClick={()=>refresh().catch(e=>setError(e.message))} className="min-h-11 rounded-xl border border-current px-4 py-2 font-semibold disabled:opacity-50">Retry subscription verification</button></div>:
      !status?<p className="mt-2 text-sm text-muted-foreground">{oneTimeActive?"No recurring subscription is scheduled.":"No paid subscription is recorded for this account."}</p>:
        <div className="mt-3 space-y-2 text-sm">
          <p><strong>{PLAN_NAMES[status.tier]||status.tier}</strong> · {status.interval} · <span className="capitalize">{status.status}</span></p>
          {status.last_payment_at&&<p>Last verified payment: {new Date(status.last_payment_at).toLocaleString()}</p>}
          {status.next_billing_time&&<p>Next PayPal billing time: {new Date(status.next_billing_time).toLocaleString()}</p>}
          <p className="text-muted-foreground">{providerVerified?"Status refreshed directly from PayPal.":"Stored status shown; PayPal refresh was temporarily unavailable."}</p>
          {["active","trialing","pending","past_due","approval_pending"].includes(status.status)&&!cancelStep&&
            <button type="button" disabled={busy!==""} onClick={()=>{setCancelStep(true);trackSaasFunnel("cancel_save_view");}} className="min-h-11 rounded-xl border px-4 py-2 text-red-700 disabled:opacity-50">Cancel PayPal subscription</button>}
          {cancelStep&&<div className="space-y-3 rounded-xl border border-border p-4">
            <p><strong>Before you cancel:</strong> your campaigns and data stay on Free. {status?.status==="trialing"?"Canceling during the trial ends the trial and your saved payment method is not charged.":"Premium access continues through the paid period."}</p>
            <p className="text-muted-foreground">Campaign finished? Switch to Free, or pay $4.99 once for a single month later — no renewal.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy!==""} onClick={cancel} className="min-h-11 rounded-xl border px-4 py-2 font-semibold text-red-700 disabled:opacity-50">{busy==="cancel"?"Canceling…":"Continue cancelling"}</button>
              <button type="button" disabled={busy!==""} onClick={()=>setCancelStep(false)} className="min-h-11 rounded-xl border border-border px-4 py-2 font-semibold">Keep Premium</button>
            </div>
          </div>}
        </div>}
    </section>

    <div id="campaign-email" className="scroll-mt-24"><CampaignEmailAddon /></div>

    <SavedPaymentMethods />

    {!adminEntitlement && <section className="ifund-card-grid grid gap-3 sm:grid-cols-2">
      {plans.filter(plan=>["basic","unlimited"].includes(plan.tier)).map(plan=>{
        const name=PLAN_NAMES[plan.tier]||plan.tier;
        const available=plan.available===true&&plan.verified===true;
        const canBegin=canStartVerifiedSubscription({plan,status,statusLoad,busy,native});
        if(plan.tier==="basic"&&plan.interval==="annual")
          return <AnnualPremiumCard key={plan.tier+plan.interval} plan={plan} status={status}
            statusLoad={statusLoad} busy={busy} native={native} onSubscribe={subscribe}/>;
        if(plan.tier==="unlimited")
          return <UnlimitedCard key={plan.tier+plan.interval} plan={plan} status={status}
            statusLoad={statusLoad} busy={busy} native={native} onSubscribe={subscribe}/>;
        return <article key={plan.tier+plan.interval} className="rounded-2xl border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">{name}</h2>
          <p className="mt-1 text-sm capitalize text-muted-foreground">{plan.interval}</p>
          <p className="mt-4 text-3xl font-bold">{verifiedSubscriptionPrice(plan)}<span className="text-sm font-normal text-muted-foreground">/{plan.interval==="annual"?"year":"month"}</span></p>
          {plan.tier==="basic"
            ?<div className="mt-4 flex items-center gap-2 text-sm"><Check className="h-4 w-4"/>Verified Premium payment</div>
            :<div className="mt-4 space-y-1 text-sm"><p>Unlimited AI creations (200/day fair use), inbox included, editorial priority, 1% withdrawal fee.</p><p className="text-muted-foreground">{available?"Verified payment required before access begins.":"Not yet available — enrollment opens once PayPal billing is verified."}</p></div>}
          {plan.tier==="basic"&&plan.interval==="monthly"?
            <PremiumBillingChoices plan={plan} status={status} statusLoad={statusLoad}
              busy={busy} native={native} oneTimeActive={oneTimeActive} initialMode={initialBillingMode} onSubscribe={subscribe}/>:
          <>
          <button type="button" disabled={!canBegin}
            onClick={()=>subscribe(plan)}
            className="mt-5 min-h-11 w-full rounded-xl bg-cyan-700 px-4 py-2 font-semibold text-white disabled:bg-muted disabled:text-muted-foreground">
            {busy===plan.tier+":"+plan.interval?<span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin"/>Opening PayPal…</span>:
              native?"Unavailable in the mobile app":!available?(plan.tier==="unlimited"?"Not yet available":"Provider verification pending"):statusLoad!=="ready"?"Verify account status first":canBegin?"Subscribe with PayPal":"Subscription already pending or active"}
          </button>
          </>}
        </article>;
      })}
    </section>}
    </div>}
    {tab==="premium"&&<div role="tabpanel" id="subscriptions-panel-premium"
      aria-labelledby="subscriptions-tab-premium" className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Premium</h2>
        <p className="mt-2 text-sm text-muted-foreground">Premium is $4.99 for one month with no automatic renewal, $4.99 every month until you cancel, or $49.99/year until you cancel — no setup fee.{trialDays?` The monthly plan starts with a ${trialDays}-day free trial for new users; your saved payment method is charged when it ends.`:""} Unlimited is $9.99/month or $99.99/year with a 1% withdrawal fee and inbox included.</p>
        <details className="ifund-stage-card mt-3 rounded-xl border border-border p-4 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{trialDays?`${trialDays}-day free Premium trial — card saved, no setup fee`:"Premium trial — card saved, no setup fee"}</summary><p className="mt-2 text-muted-foreground">{premiumTrialCopy(trialDays)}</p></details>
        <details className="ifund-stage-card mt-4 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">What Premium includes</summary>
        <ul className="mt-2 space-y-2 text-sm">
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>50 AI creations a month</strong> — AI writing, artwork and image improvements share one allowance, renewed with each verified monthly payment; on the annual plan, renewed monthly through your paid year. Unused credits do not roll over.</span></li>
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>Unlimited agent questions</strong> — no daily cap while Premium is active.</span></li>
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>AI image generation and improvement</strong> in the AI Image Studio, charged against your 50 monthly creations.</span></li>
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>Agent auto-posting</strong> — opt in per connected platform and agent post drafts publish on submit, with no per-post approval. Without paid Premium, agents still prepare drafts for free and you approve and post each one yourself. Auto-posting activates per platform once that platform is approved and connected; you can turn it off any time, and it stops if Premium ends.</span></li>
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>Editorial featuring</strong> — submit your campaign for IFund editorial picks and featured placement on Discover. Featuring never guarantees donations.</span></li>
          <li className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/><span><strong>3% withdrawal fee</strong> — instead of the Free 7%, including during the trial.</span></li>
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">Manual campaign tools — writing, uploading, editing, saving and publishing — remain free for every member.</p></details>
        {oneTimeActive&&<p role="status" className="mt-3 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 text-sm">
          <strong>Premium · one-month purchase</strong>
          <span className="mt-1 block">Access expires {new Date(oneTimePurchase.valid_until).toLocaleString()}.</span>
          <span className="mt-1 block text-muted-foreground">Paid once. No automatic renewal or recurring payment agreement.</span>
        </p>}
        {!oneTimeActive&&status&&["active","trialing","pending","past_due","approval_pending"].includes(status.status)&&
          <p className="mt-3 text-sm"><strong>{PLAN_NAMES[status.tier]||status.tier}</strong> · {status.interval} · <span className="capitalize">{status.status}</span></p>}
        {!oneTimeActive&&!status&&statusLoad==="ready"&&
          <p className="mt-3 text-sm text-muted-foreground">No Premium access is recorded for this account.</p>}
      </section>
      {adminEntitlement?<p role="status" className="rounded-2xl border border-border bg-card p-5 text-sm">Administrator access already includes Premium-level features — no subscription checkout is needed or shown for this account.</p>:
      basicMonthly?<article className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">{PLAN_NAMES[basicMonthly.tier]||basicMonthly.tier}</h2>
        <p className="mt-1 text-sm capitalize text-muted-foreground">{basicMonthly.interval}</p>
        <p className="mt-4 text-3xl font-bold">{verifiedSubscriptionPrice(basicMonthly)}<span className="text-sm font-normal text-muted-foreground">/month</span></p>
        <PremiumBillingChoices plan={basicMonthly} status={status} statusLoad={statusLoad}
          busy={busy} native={native} oneTimeActive={oneTimeActive} initialMode={initialBillingMode} onSubscribe={subscribe}/>
      </article>:<p role="status" className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">Premium checkout is temporarily unavailable — the subscription plans could not be loaded. Please retry.</p>}
      {!adminEntitlement&&basicAnnual&&<AnnualPremiumCard plan={basicAnnual} status={status} statusLoad={statusLoad}
        busy={busy} native={native} onSubscribe={subscribe}/>}
      <EditorialFeaturing/>
      <p className="text-sm"><button type="button" onClick={()=>setTab("plans")} className="inline-flex min-h-11 items-center font-semibold text-primary underline">View all plans</button></p>
    </div>}
    <details className="ifund-stage-card rounded-xl border border-border bg-card p-4 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">How payment evidence is recorded</summary><p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0"/>IFund records recurring-payment evidence only after a live PayPal status check. Subscription events are idempotently stored and member-scoped.</p></details>
  </main>;
}
