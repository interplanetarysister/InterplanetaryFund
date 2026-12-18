import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { authClient } from "@/api/auth";
import { isNativeBundle } from "@/lib/nativeApi";
import { canStartVerifiedSubscription, verifiedSubscriptionPrice } from "@/lib/subscriptionEnrollment.mjs";
import PremiumBillingChoices from "./PremiumBillingChoices";

/**
 * A contextual premium invitation. The button instantly opens the existing
 * Premium payment choices in a modal — the same PremiumBillingChoices
 * checkout used on the Subscriptions page, not a second payment flow and
 * never a fake checkout. "View all plans" still leads to the full catalog.
 * Mobile rule (2026-12-12): a couple of words and the button; the card
 * stacks full-width so text is never cramped to one side.
 */
const COPY = {
  dashboard: ["Premium AI Team", "More AI help."],
  agent: ["Premium AI Team", "Keep creating."],
  creator: ["Want a hand?", "AI writing help."],
  artwork: ["Create more with IFund", "More AI artwork."],
  video: ["Create more with IFund", "More AI video."],
  general: ["Premium IFund tools", "More AI help."],
};

async function token() {
  const { data, error } = await authClient().auth.getSession();
  if (error || !data?.session?.access_token) throw new Error("Sign in again to manage subscriptions.");
  return data.session.access_token;
}
async function call(path, options = {}) {
  const headers = { "content-type": "application/json", ...(options.headers || {}) };
  if (options.auth) headers.authorization = "Bearer " + (await token());
  const response = await fetch(path, { ...options, headers, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || "Subscription service unavailable.");
  return data;
}

function PremiumPaymentDialog({ onClose }) {
  const [plans, setPlans] = useState([]);
  const [status, setStatus] = useState(null);
  const [statusLoad, setStatusLoad] = useState("loading");
  const [oneTimePurchase, setOneTimePurchase] = useState(null);
  const [adminEntitlement, setAdminEntitlement] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const closeRef = useRef(null);
  const dialogRef = useRef(null);
  // Latest onClose without re-running the focus effect when the parent
  // re-renders with a fresh inline callback (that would recapture
  // previousFocus inside the dialog and break focus return).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const native = isNativeBundle();
  const basicMonthly = plans.find((plan) => plan.tier === "basic" && plan.interval === "monthly");
  const oneTimeActive = oneTimePurchase?.status === "captured" &&
    Number.isFinite(Date.parse(oneTimePurchase?.valid_until || "")) &&
    Date.parse(oneTimePurchase.valid_until) > Date.now();

  // Modal focus management (mirrors AgentSidePanel): capture the trigger
  // before focus moves in, trap Tab inside the dialog, lock background
  // scroll, and return focus to the trigger on close.
  useEffect(() => {
    const previousFocus = document.activeElement;
    const node = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const selector = 'a[href], button:not([disabled]), textarea:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function onKey(event) {
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== "Tab" || !node) return;
      const focusable = [...node.querySelectorAll(selector)]
        .filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) { event.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus))
        previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [catalog, current, oneTime, entitlement] = await Promise.allSettled([
        call("/api/payments/subscriptions/plans"),
        call("/api/payments/subscriptions/status", { auth: true }),
        call("/api/payments/premium-one-time/status", { auth: true }),
        authClient().rpc("ifund_story_subscription"),
      ]);
      if (!active) return;
      setAdminEntitlement(entitlement.status === "fulfilled" && !entitlement.value.error &&
        entitlement.value.data?.admin_granted === true);
      if (catalog.status === "fulfilled" && Array.isArray(catalog.value.plans)) setPlans(catalog.value.plans);
      else { setPlans([]); setError("Subscription plans are temporarily unavailable. Please retry."); }
      setOneTimePurchase(oneTime.status === "fulfilled" ? oneTime.value.purchase || null : null);
      if (current.status === "fulfilled") {
        setStatus(current.value.subscription || null);
        setStatusLoad("ready");
      } else {
        setStatus(null);
        setStatusLoad("unavailable");
      }
    })();
    return () => { active = false; };
  }, []);

  async function subscribe(plan) {
    if (!canStartVerifiedSubscription({ plan, status, statusLoad, busy, native })) {
      setError("Checkout is unavailable until your account status and this PayPal plan are verified.");
      return;
    }
    setBusy(plan.tier + ":" + plan.interval); setError("");
    try {
      const result = await call("/api/payments/subscriptions/start", {
        method: "POST", auth: true, body: JSON.stringify({ tier: plan.tier, interval: plan.interval }),
      });
      const u = new URL(result.approval_url);
      if (u.protocol !== "https:" || !["paypal.com", "www.paypal.com"].includes(u.hostname))
        throw new Error("PayPal approval link was rejected.");
      window.location.assign(result.approval_url);
    } catch (e) { setError(e.message); setBusy(""); }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="presentation" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="premium-payment-title"
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-card p-5 text-card-foreground shadow-2xl sm:rounded-3xl sm:p-6"
        onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="premium-payment-title" className="text-xl font-bold">Premium</h2>
            <p className="mt-1 text-sm text-muted-foreground">$4.99/month or $49.99/year, or pay once. 14-day free trial on monthly — payment method saved, charged after the trial. No setup fee.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close payment options"
            className="ifund-interactive inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm">{error}</p>}

        {native ? (
          <p role="status" className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
            New paid subscriptions are unavailable in the iPhone and Android apps while mobile billing rules are reviewed.
          </p>
        ) : adminEntitlement ? (
          <p role="status" className="mt-4 rounded-xl border border-cyan-400/35 bg-cyan-400/10 p-4 text-sm">
            <strong>Administrator access.</strong> No subscription purchase is required.
          </p>
        ) : statusLoad === "loading" ? (
          <p role="status" className="mt-4 text-sm text-muted-foreground">Loading payment options…</p>
        ) : basicMonthly ? (
          <div className="mt-2">
            <p className="mt-3 text-3xl font-bold">{verifiedSubscriptionPrice(basicMonthly)}
              <span className="text-sm font-normal text-muted-foreground">/month</span></p>
            <PremiumBillingChoices plan={basicMonthly} status={status} statusLoad={statusLoad}
              busy={busy} native={native} oneTimeActive={oneTimeActive} onSubscribe={subscribe} />
          </div>
        ) : (
          <p role="status" className="mt-4 text-sm text-muted-foreground">
            Premium checkout is temporarily unavailable — the subscription plans could not be loaded. Please retry.
          </p>
        )}

        <p className="mt-5 text-sm">
          <Link to="/subscriptions?tab=premium" onClick={onClose}
            className="font-semibold text-primary underline underline-offset-4">View all plans</Link>
        </p>
      </div>
    </div>
  );
}

export default function PremiumOpportunity({ context = "general", compact = false }) {
  const [open, setOpen] = useState(false);
  // Verified admin/super_admin accounts already have unlimited access, so
  // they never see an upgrade prompt (server-verified admin RPC; any
  // failure simply shows the normal invitation).
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let live = true;
    authClient().rpc("ifund_current_user_is_verified_admin")
      .then(({ data, error }) => { if (live && !error && data === true) setIsAdmin(true); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  if (isAdmin) return null;
  const [title, description] = COPY[context] || COPY.general;
  return (
    <aside aria-label="Optional premium features" className={compact
      ? "rounded-lg bg-cyan-500/[.055] px-3 py-3 text-sm"
      : "rounded-2xl border border-cyan-400/25 bg-gradient-to-r from-cyan-500/[.07] via-transparent to-violet-500/[.06] p-4 sm:p-5"}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 w-full">
          <p className="font-semibold text-foreground">{title}</p>
          {!compact && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
          className={compact
            ? "ifund-interactive inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-lg px-3 font-semibold text-cyan-700 dark:text-cyan-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto"
            : "ifund-interactive inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-xl bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500 sm:w-auto"}>
          View premium plans
        </button>
      </div>
      {!compact && <p className="mt-2 text-xs text-muted-foreground">No automatic charge — you approve payment first.</p>}
      {open && <PremiumPaymentDialog onClose={() => setOpen(false)} />}
    </aside>
  );
}
