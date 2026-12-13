// Privacy-safe SaaS funnel signals: event name + coarse plan interval only.
// No user IDs, emails, amounts beyond public prices, or payment data.
// Listeners (analytics) may subscribe to "ifund-saas-funnel" on window.
export const SAAS_FUNNEL_EVENTS = Object.freeze([
  "plans_view", "trial_cta_click", "subscribe_click",
  "cancel_save_view", "cancel_confirm", "past_due_view",
]);
export function trackSaasFunnel(event, detail = {}) {
  if (!SAAS_FUNNEL_EVENTS.includes(event)) return false;
  const safe = {};
  if (["monthly", "annual", "one_time"].includes(detail.interval)) safe.interval = detail.interval;
  try {
    window.dispatchEvent(new CustomEvent("ifund-saas-funnel", { detail: { event, ...safe } }));
    return true;
  } catch { return false; }
}
