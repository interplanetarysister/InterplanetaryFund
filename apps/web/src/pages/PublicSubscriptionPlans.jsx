import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { isNativeBundle } from "@/lib/nativeApi";
import { authClient } from "@/api/auth";
import CosmicEventBackground from "@/components/cosmic/CosmicEventBackground";
import { PLAN_NAMES, PREMIUM_TRIAL_COPY } from "@/lib/subscriptionEnrollment.mjs";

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
      .then(({ data, error }) => { if (!cancelled) setSignedIn(!error && Boolean(data?.session)); })
      .catch(() => { if (!cancelled) setSignedIn(false); });
    return () => { cancelled = true; };
  }, []);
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
  const returnTo = encodeURIComponent("/subscriptions");
  const native = isNativeBundle();
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
    <CosmicEventBackground event="pulsar" />
    <header className="space-y-2">
      <h1 className="text-3xl font-bold">iFund plans</h1>
      <p className="text-muted-foreground">No sign-in needed. Paid access starts after verified PayPal payment.</p>
      <details className="rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="min-h-11 cursor-pointer font-semibold">24-hour free Premium trial — no card, no setup fee</summary>
        <p className="mt-2 text-muted-foreground">{PREMIUM_TRIAL_COPY}</p>
      </details>
    </header>
    {native && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
      Plans can be reviewed here; new paid subscriptions are unavailable inside the mobile app until store billing requirements are verified.
    </p>}
    {state.phase === "loading" && <p role="status">Loading provider-backed plan availability…</p>}
    {state.phase === "error" && <section role="alert" className="rounded-xl border border-amber-500/40 p-5">
      <p>{state.error}</p>
      <button type="button" className="mt-3 rounded-lg border px-4 py-2" onClick={() => setRetry(n => n + 1)}>Retry</button>
    </section>}
    {state.phase === "ready" && (state.plans.length === 0
      ? <p className="rounded-xl border border-border p-5">No plans are available to display at this time.</p>
      : <section aria-label="Subscription plan catalog" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {state.plans.map((plan, index) => {
          const available = plan.available === true && plan.verified === true;
          return <article key={String(plan.tier) + ":" + String(plan.interval) + ":" + index} className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="text-xl font-semibold">{PLAN_NAMES[plan.tier] || "iFund plan"}</h2>
            <p className="text-sm capitalize text-muted-foreground">{plan.interval === "annual" ? "Annual" : plan.interval === "monthly" ? "Monthly" : "Billing interval unavailable"}</p>
            <p className="text-2xl font-bold">{price(plan)}<span className="text-sm font-normal text-muted-foreground">{plan.interval === "annual" ? "/year" : plan.interval === "monthly" ? "/month" : ""}</span></p>
            {plan.tier==="basic"&&plan.interval==="annual"&&<p className="text-sm">Premium is <strong>$49.99/year</strong> — no setup fee. Cancel anytime.</p>}
            <p className="text-sm">{available ? "PayPal billing verified for enrollment" : "Enrollment unavailable — provider verification pending"}</p>
            {plan.tier==="basic"&&<ul className="space-y-1 text-sm">
              <li><strong>50 AI creations a month</strong> — AI writing, artwork and image improvements share one allowance, {plan.interval==="annual" ? "renewed monthly through your paid year" : "renewed with each verified monthly payment"}. Unused credits do not roll over.</li>
              <li><strong>Unlimited agent questions</strong> — no daily cap while Premium is active.</li>
            </ul>}
            {plan.tier==="basic"&&<p className="rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3 text-sm">Optional campaign email: <strong>+$1/month</strong>. Requires a verified paid Premium subscription and a separate email add-on payment. Addresses are inactive until the provider and routing are verified.</p>}
            {available && !native ? (signedIn
              ? <Link className="inline-flex min-h-11 items-center rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white" to="/subscriptions">Subscribe</Link>
              : <Link className="inline-flex min-h-11 items-center rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white" to={"/login?returnTo=" + returnTo}>Sign in to subscribe</Link>)
              : <span aria-disabled="true" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground">Not accepting enrollment</span>}
          </article>;
        })}
      </section>)}
    <p className="text-sm text-muted-foreground">New to iFund? <Link className="underline" to={"/register?returnTo=" + returnTo}>Create an account</Link>. Existing members can <Link className="underline" to="/subscriptions">manage their subscriptions</Link>.</p>
  </main>;
}
