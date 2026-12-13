// Presentation-only checkout readiness. The PayPal worker independently
// verifies member ownership, live provider readiness and duplicate enrollment.
const ACTIVE_OR_PENDING = new Set(["active","trialing","pending","past_due","approval_pending"]);

// Display names only. The internal tier id for Premium stays "basic";
// user-facing copy says "Premium", never "Basic".
export const PLAN_NAMES = Object.freeze({
  basic: "Interplanetary Fund Premium",
  outreach: "AI Outreach Agent",
  professional: "Professional Outreach",
  enterprise: "Enterprise",
  nonprofit: "Nonprofit",
});

// IFund's own trial offer (not a PayPal plan trial, whose duration is not
// claimed here): any user, no card, no setup fee. Paid Premium only starts
// if the user then subscribes and a payment is verified.
export const PREMIUM_TRIAL_COPY =
  "Try Premium free for 24 hours — any user, no card and no setup fee. " +
  "After the trial, subscribe for $4.99/month or $49.99/year if you want " +
  "to continue. Cancel anytime.";

export function canStartVerifiedSubscription({ plan, status, statusLoad, busy, native } = {}) {
  return statusLoad === "ready" &&
    !native && !busy &&
    plan?.available === true && plan?.verified === true &&
    plan.currency === "USD" &&
    Number.isSafeInteger(plan.amount_cents) && plan.amount_cents > 0 &&
    (!status || !ACTIVE_OR_PENDING.has(status.status));
}

export function verifiedSubscriptionPrice(plan) {
  if (plan?.currency !== "USD" || !Number.isSafeInteger(plan?.amount_cents) ||
      plan.amount_cents <= 0) return "Pricing unavailable";
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD",
  }).format(plan.amount_cents / 100);
}
