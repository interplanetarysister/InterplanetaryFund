// Presentation-only checkout readiness. The PayPal worker independently
// verifies member ownership, live provider readiness and duplicate enrollment.
const ACTIVE_OR_PENDING = new Set(["active","trialing","pending","past_due","approval_pending"]);

// Display names only. The internal tier id for Premium stays "basic";
// user-facing copy says "Premium", never "Basic".
export const PLAN_NAMES = Object.freeze({
  basic: "Interplanetary Fund Premium",
  unlimited: "Interplanetary Fund Unlimited",
  outreach: "AI Outreach Agent",
  professional: "Professional Outreach",
  enterprise: "Enterprise",
  nonprofit: "Nonprofit",
});

// One trial story (owner decision 2026-12-14): Premium trial on the
// monthly plan, payment method saved at PayPal approval, charged
// $4.99/month when the trial ends; cancel before then to avoid the charge.
// No setup fee. A failed charge ends Premium immediately, with no grace;
// campaigns and data stay on Free. ENROLLMENT SAFETY: the trial length
// shown to a member always comes from the provider-verified catalog stamp
// (1 day on the current plan, 14 days once the replacement plan flips) --
// never promise 14 days before that plan is actually purchasable.
export function planTrialDays(plan) {
  const trial = plan?.trial;
  if (!trial || trial.interval_unit !== "DAY") return null;
  const days = Number(trial.interval_count) * Number(trial.total_cycles);
  return Number.isSafeInteger(days) && days >= 1 && days <= 31 ? days : null;
}
export function premiumTrialCopy(days) {
  if (!Number.isSafeInteger(days) || days < 1)
    return "Premium monthly billing starts when PayPal confirms your " +
      "subscription. No setup fee. If a charge ever fails, Premium ends " +
      "right away and your campaigns and data stay on Free.";
  const length = days === 1 ? "1 day" : days + " days";
  return "Try Premium free for " + length + " on the monthly plan. Your " +
    "payment method is saved when you approve at PayPal and charged " +
    "$4.99/month when the trial ends — cancel before then and you pay " +
    "nothing. No setup fee. If a charge ever fails, Premium ends right " +
    "away and your campaigns and data stay on Free.";
}
// Target-state copy once the 14-day plan is flipped; surfaces must render
// premiumTrialCopy(planTrialDays(monthlyPlan)) instead of this constant.
export const PREMIUM_TRIAL_COPY = premiumTrialCopy(14);
export const WITHDRAWAL_FEE_COPY = "7% on Free, 3% on Premium, 1% on Unlimited, 1% on Unlimited";
export const UNLIMITED_FAIR_USE_DAILY_CEILING = 200;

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
