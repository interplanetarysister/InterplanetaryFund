// Donor-covers-fee (owner decision 2026-11-28): the donor pays the PayPal
// processing fee on top of the chosen amount so the creator receives the full
// gift. The fee schedule comes from the server (GET /api/payments/config ->
// processing_fee) and is never hardcoded here; the create-order response is
// authoritative and the dialogs validate the server fee/total against it.
// The existing 7% platform fee remains assessed to the campaign owner at
// withdrawal, not during checkout.
// POLICY CONFLICT (owner review required): PayPal's U.S. User Agreement
// prohibits imposing a surcharge for accepting PayPal. A mandatory added
// PayPal fee line may be a surcharge under that rule; the mandatory-fee vs
// optional-tip shape is undecided pending owner review.
export function parseProcessingFeeSchedule(config) {
  const raw = config?.processing_fee;
  if (!raw || typeof raw !== "object") return null;
  const percent = Number(raw.percent);
  const fixedCents = Number(raw.fixed_cents);
  if (!Number.isFinite(percent) || percent <= 0 || percent > 100
    || !Number.isSafeInteger(fixedCents) || fixedCents < 0 || fixedCents > 10000) return null;
  return { percent, fixedCents };
}
export function processingFeeCents(baseCents, feeSchedule) {
  if (!feeSchedule) return null;
  return Math.round(baseCents * feeSchedule.percent / 100) + feeSchedule.fixedCents;
}
export function paymentQuoteCents(giftCents, optionalSupportCents = 0, channel = "paypal", feeSchedule = null) {
  if (!Number.isSafeInteger(giftCents) || giftCents < 100 || giftCents > 100000000 ||
      !Number.isSafeInteger(optionalSupportCents) || optionalSupportCents < 0 ||
      optionalSupportCents > Math.round(giftCents * 0.1)) return null;
  const fee = processingFeeCents(giftCents + optionalSupportCents, feeSchedule);
  return {
    giftCents,
    optionalSupportCents,
    processingCents: fee,
    totalCents: fee === null ? null : giftCents + optionalSupportCents + fee,
    currency: "USD",
  };
}
