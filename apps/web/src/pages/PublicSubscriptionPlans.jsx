import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { isNativeBundle } from "@/lib/nativeApi";
import { authClient } from "@/api/auth";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import { PLAN_NAMES, premiumTrialCopy, planTrialDays } from "@/lib/subscriptionEnrollment.mjs";
import { trackSaasFunnel } from "@/lib/saasFunnel.mjs";

function price(plan) {
  const value = plan?.amount_cents;
  if (!Number.isSafeInteger(value) || value < 0 || plan?.currency !== "USD") return "Pricing unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100);
}

/** Public read-only catalog. Billing and account management stay behind MemberAccess. */
export default function PublicSubscriptionPlans() {
  const [state, setState] = useState({ phase: "loading", plans: [], error: "" });
  const [retry, setRetry] = useState(0);
  // The catalog stays public, but the enrollment CTA must respect the
  // visitor's session: a signed-in member goes straight to /subscriptions,
  // never back through /login. null = not resolved yet (render the guest CTA).
  const [signedIn, setSignedIn] = useState(null);
  useEffect(() => {
    let cancelled = false;
    authClient().auth.getSession()
      // An anonymous guest session is not a signed-in member: it cannot
      // enroll, so it gets the register/sign-in CTA like a signed-out visitor.
      .then(({ data, error }) => { if (!cancelled) setSignedIn(!error && Boolean(data?.session?.user?.id) && data.session.user.is_anonymous !== true); })
      .catch(() => { if (!cancelled) setSignedIn(false); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => { trackSaasFunnel("plans_view"); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: "loading", plans: [], error: "" });
    fetch("/api/payments/subscriptions/plans", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok !== true || !Array.isArray(data.plans))
          throw new Error("Provider-verified subscription catalog is temporarily unavailable.");
        if (!controller.signal.aborted) setState({ phase: "ready", plans: data.plans, error: "" });
      })
      .catch(error => {
        if (!controller.signal.aborted) setState({ phase: "error", plans: [], error: error.message });
      });
    return () => controller.abort();
  }, [retry]);
  const monthlyPlan = state.plans.find(plan=>plan.tier==="basic"&&plan.interval==="monthly");
  const trialDays = planTrialDays(monthlyPlan);
  const native = isNativeBundle();
  // Header trial CTA only when enrollment can actually start: catalog
  // loaded, monthly plan available + provider-verified, not in the
  // native app (store billing unverified). Otherwise the header shows
  // no trial promise the checkout cannot honor.
  const trialCtaReady = state.phase === "ready" && !native &&
    monthlyPlan?.available === true && monthlyPlan?.verified === true;
  const unlimitedAvailable = state.plans.some(plan=>plan.tier==="unlimited"&&plan.available===true&&plan.verified===true);
  const returnTo = encodeURIComponent("/subscriptions");
  // Monthly Subscribe / trial intent: land on /subscriptions with the
  // recurring monthly radio preselected instead of the one-time default.
  const recurringReturnTo = encodeURIComponent("/subscriptions?billing=recurring");
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
    <CosmicEventBackground event="pulsar" />
    <header className="space-y-2">
      <h1 className="text-3xl font-bold">IFund plans</h1>
      <p className="text-muted-foreground">Start free. Premium is $4.99/month, $49.99/year, or $4.99 once for one month. Unlimited is $9.99/month or $99.99/year. No setup fee, cancel anytime. Withdrawal fee: 7% on Free, 3% on Premium, 1% on Unlimited. Paid access starts after verified PayPal payment.</p>
      <div className="flex flex-wrap gap-2 pt-1">{trialCtaReady&&<Link className="inline-flex min-h-11 items-center rounded-lg bg-cyan-700 px-4 py-2 font-semibold text-white" to={signedIn?"/subscriptions?billing=recurring":"/register?returnTo="+recurringReturnTo} onClick={()=>trackSaasFunnel("trial_cta_click")}>{trialDays?`Start ${trialDays}-day free trial for new users`:"Start Premium"}</Link>}<Link className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 font-semibold" to="/create">Create a free campaign</Link></div>
      {trialCtaReady&&trialDays&&<p className="text-sm text-muted-foreground">For new users: payment method saved at PayPal, charged $4.99/month after {trialDays} {trialDays===1?"day":"days"}. Cancel before the trial ends to pay nothing.</p>}
      <details className="ifund-stage-card rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{trialDays?`${trialDays}-day free Premium trial — card saved, no setup fee`:"Premium trial — card saved, no setup fee"}</summary>
        <p className="mt-2 text-muted-foreground">{premiumTrialCopy(trialDays)}</p>
      </details>
    </header>
    {native && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
      Plans can be reviewed here; new paid subscriptions are unavailable inside the mobile app until store billing requirements are verified.
    </p>}
    {state.phase === "loading" && <p role="status">Loading provider-backed plan availability…</p>}
    {state.phase === "error" && <section role="alert" className="rounded-xl border border-amber-500/40 p-5">
      <p>{state.error}</p>
      <button type="button" className="mt-3 min-h-11 rounded-lg border px-4 py-2 font-semibold" onClick={() => setRetry(n => n + 1)}>Retry</button>
    </section>}
    {state.phase === "ready" && (state.plans.length === 0
      ? <p className="rounded-xl border border-border p-5">No plans are available to display at this time.</p>
      : <details className="ifund-stage-card rounded-xl border border-border bg-card p-4">
        <summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-semibold">1. Choose a plan</h2></summary>
        <section aria-label="Subscription plan catalog" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state.plans.filter(plan=>["basic","unlimited"].includes(plan.tier)).map((plan, index) => {
          const available = plan.available === true && plan.verified === true;
          return <article key={String(plan.tier) + ":" + String(plan.interval) + ":" + index} className="ifund-stage-card flex h-full flex-col gap-3 rounded-xl border border-border bg-card p-5">
            <h2 className="text-xl font-semibold">{PLAN_NAMES[plan.tier] || "IFund plan"}</h2>
            <p className="text-sm capitalize text-muted-foreground">{plan.interval === "annual" ? "Annual" : plan.interval === "monthly" ? "Monthly" : "Billing interval unavailable"}</p>
            <p className="text-2xl font-bold">{price(plan)}<span className="text-sm font-normal text-muted-foreground">{plan.interval === "annual" ? "/year" : plan.interval === "monthly" ? "/month" : ""}</span></p>
            {plan.tier==="basic"&&plan.interval==="annual"&&<p className="text-sm"><strong>Save $9.89 a year</strong> vs monthly — about 2 months free. No setup fee. Cancel anytime.</p>}
            <p className="text-sm">{available ? "PayPal billing verified for enrollment" : plan.tier==="unlimited" ? "Not yet available — enrollment opens once PayPal billing is verified" : "Enrollment unavailable — provider verification pending"}</p>
            <details className="ifund-stage-card rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">What's included</summary>{plan.tier==="basic"&&<ul className="mt-2 space-y-1 text-sm">
              <li><strong>50 AI creations a month</strong> — AI writing, artwork and image improvements share one allowance, {plan.interval==="annual" ? "renewed monthly through your paid year" : "renewed with each verified monthly payment"}. Unused credits do not roll over.</li>
              <li><strong>Unlimited agent questions</strong> — no daily cap while Premium is active.</li>
              <li><strong>Agent auto-posting</strong> — paid Premium subscribers (not the free trial) can opt in so agent post drafts publish on submit, with no per-post approval. Today the only auto-posting destination is a connected Facebook Page, and only once Facebook posting is approved and switched on for your account; other platforms are not auto-posting destinations yet. Without paid Premium, agents still prepare drafts for free and you approve and post each one yourself. You can turn auto-posting off any time, and it stops if Premium ends.</li>
              <li><strong>Editorial featuring</strong> — paid Premium campaigns can be submitted for IFund editorial picks and featured placement on Discover. Featuring never guarantees donations.</li>
              <li><strong>3% withdrawal fee</strong> — Premium pays 3% at withdrawal instead of the Free 7%.</li>
            </ul>}
            {plan.tier==="unlimited"&&<ul className="mt-2 space-y-1 text-sm">
              <li><strong>Unlimited AI creations</strong> — fair-use ceiling of 200 creations a day, disclosed up front.</li>
              <li><strong>Unlimited agent questions</strong> and everything in Premium, including agent auto-posting with the same Facebook Page limits.</li>
              <li><strong>@interplanetaryfund.com inbox included</strong> — no $1 add-on needed.</li>
              <li><strong>Editorial priority</strong> — Unlimited picks sort first on Discover.</li>
              <li><strong>1% withdrawal fee</strong> — instead of 7% on Free or 3% on Premium.</li>
            </ul>}
            {plan.tier==="basic"&&<p className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3 text-sm">Optional campaign email: <strong>+$1/month</strong>. Requires a verified paid Premium subscription and a separate email add-on payment. Addresses are inactive until the provider and routing are verified.</p>}</details>
            {available && !native ? (signedIn
              ? <Link className="mt-auto inline-flex min-h-11 items-center self-start rounded-lg bg-cyan-700 px-4 py-2 font-semibold text-white" to={plan.interval==="monthly"?"/subscriptions?billing=recurring":"/subscriptions"}>Subscribe</Link>
              : <Link className="mt-auto inline-flex min-h-11 items-center self-start rounded-lg bg-cyan-700 px-4 py-2 font-semibold text-white" to={"/login?returnTo=" + (plan.interval==="monthly"?recurringReturnTo:returnTo)}>Sign in to subscribe</Link>)
              : <span aria-disabled="true" className="mt-auto inline-flex min-h-11 items-center self-start rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground">Not accepting enrollment</span>}
          </article>;
        })}
        </section>
      </details>)}
    <details aria-label="Free, Premium and Unlimited compared" className="ifund-stage-card rounded-xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-semibold">2. Compare Free, Premium and Unlimited</h2></summary><div className="mt-4 grid items-stretch gap-4 sm:grid-cols-3">
      <article className="flex h-full flex-col rounded-xl border border-border bg-card p-5"><h2 className="text-lg font-semibold">Free</h2><p className="text-sm text-muted-foreground">$0</p><details className="ifund-stage-card mt-2 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Details</summary><ul className="mt-2 space-y-1 text-sm"><li>Create and publish a campaign</li><li>15 AI creations every 7 days</li><li>Manual writing, editing and sharing tools</li><li>7% withdrawal fee</li></ul></details></article>
      <article className="flex h-full flex-col rounded-xl border border-cyan-500/40 bg-card p-5"><h2 className="text-lg font-semibold">Premium</h2><p className="text-sm text-muted-foreground">$4.99/month · $49.99/year · $4.99 once</p><details className="ifund-stage-card mt-2 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Details</summary><ul className="mt-2 space-y-1 text-sm"><li>50 AI creations a month</li><li>Unlimited agent questions</li><li>Agent auto-posting — paid Premium opt-in; Facebook Page only today, once approved and switched on</li><li>Editorial featuring eligibility</li><li>3% withdrawal fee</li><li>Optional campaign email +$1/month</li></ul></details></article>
      <article className="flex h-full flex-col rounded-xl border border-violet-500/40 bg-card p-5"><h2 className="text-lg font-semibold">Unlimited</h2><p className="text-sm text-muted-foreground">$9.99/month · $99.99/year</p><details className="ifund-stage-card mt-2 rounded-lg border border-border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Details</summary><ul className="mt-2 space-y-1 text-sm"><li>Unlimited AI creations (200/day fair use)</li><li>Everything in Premium</li><li>@interplanetaryfund.com inbox included</li><li>Editorial priority</li><li>1% withdrawal fee</li></ul></details></article></div>
    </details>
    <details aria-label="Plan questions" className="ifund-stage-card space-y-2 rounded-xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-semibold">3. Plan questions</h2></summary>
      {[["What happens after the trial?",trialDays?`Your saved payment method is charged $4.99/month and Premium continues until you cancel. Cancel before the ${trialDays} ${trialDays===1?"day ends":"days end"} and you pay nothing; you keep Free access and your campaigns either way.`:"Your saved payment method is charged $4.99/month and Premium continues until you cancel; you keep Free access and your campaigns either way."],["Can I cancel anytime?","Yes, online in Subscriptions. Access continues through the paid period. If a charge fails, paid access ends right away — no grace period — and your campaigns and data stay on Free."],["Are there other fees?","No setup fee. The withdrawal fee is 7% on Free, 3% on Premium, and 1% on Unlimited, deducted once at an authorized campaign withdrawal (minimum $10). Optional platform support is unchecked by default."],["Pay once instead?","Yes — $4.99 once gives one month of Premium with no automatic renewal."],[unlimitedAvailable?"Can I buy Unlimited now?":"When can I buy Unlimited?",unlimitedAvailable?"Yes — Unlimited is open for enrollment and can be purchased now through PayPal for $9.99/month or $99.99/year. Sign in and choose Subscribe on an Unlimited plan above.":"Unlimited enrollment opens once its PayPal plans are verified; until then it is shown for comparison and cannot be purchased."]].map(([q,a])=><details key={q} className="ifund-stage-card rounded-xl border border-border bg-card p-4 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{q}</summary><p className="mt-2 text-muted-foreground">{a}</p></details>)}
      <p className="text-sm"><Link className="inline-flex min-h-11 items-center font-semibold underline" to="/help">More in Help</Link></p>
    </details>
    <p className="text-sm text-muted-foreground">New to IFund? <Link className="inline-flex min-h-11 items-center font-semibold underline" to={"/register?returnTo=" + returnTo}>Create an account</Link>. Existing members can <Link className="inline-flex min-h-11 items-center font-semibold underline" to="/subscriptions">manage their subscriptions</Link>.</p>
  </main>;
}
