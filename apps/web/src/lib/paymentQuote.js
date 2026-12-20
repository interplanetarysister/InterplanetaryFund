// Donor-covers-fee, OPTIONAL shape (owner decision 2026-11-30, revising
// the 2026-11-28 mandatory decision): covering the PayPal processing fee is
// donor-chosen, never imposed. The fee schedule comes from the server (GET
// /api/payments/config -> processing_fee) and is never hardcoded here; it
// produces the SUGGESTED cover and the cap. The donor may cover $0, part,
// or all of the computed fee. The create-order response is authoritative
// and the dialogs validate the server cover/total against it. The existing
// 7% platform fee remains assessed to the campaign owner at withdrawal, not
// during checkout.
// The optional shape resolves the anti-surcharge conflict: PayPal's U.S.
// User Agreement prohibits imposing a surcharge for accepting PayPal, and an
// optional, donor-chosen tip imposes nothing — the donor may pay $0 extra.
// Uncovered-fee policy (owner default): when the donor covers less than the
// actual fee, the shortfall comes out of the gift — the creator receives
// gift minus the uncovered part of the estimated fee.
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
// Parse a donor-typed cover amount (USD string) to integer cents. Unlike
// parseDonationCents there is no $1 minimum — a cover may be a few cents —
// but the same exactness applies: at most two decimals, never rounded, and
// never above the computed fee (the suggestion is the cap). Returns null
// for anything unparseable or above the cap.
export function parseCoverCents(value, suggestedFeeCents) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(value)) return null;
  const [dollars, fraction = ""] = value.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  if (suggestedFeeCents !== null && suggestedFeeCents !== undefined && cents > suggestedFeeCents) return null;
  return cents;
}
// Slide-to-choose cover (2026-12-20): null choice = pre-selected full
// fee; a slid choice clamps into 0..full computed fee (the cap), integer
// cents only. Returns null only while the fee schedule is unknown.
export function sliderCoverCents(choiceCents, suggestedFeeCents) {
  if (suggestedFeeCents === null || suggestedFeeCents === undefined) return null;
  if (choiceCents === null || choiceCents === undefined) return suggestedFeeCents;
  if (!Number.isFinite(choiceCents)) return suggestedFeeCents;
  return Math.min(suggestedFeeCents, Math.max(0, Math.round(choiceCents)));
}
// coverCents is the donor-chosen part of the computed fee. Null means "not
// chosen yet" and defaults to the full suggested fee (the pre-selected
// option in the dialogs). A chosen cover must be an integer in 0..suggested;
// anything else returns null. processingCents is the cover (the amount
// added to the total), kept as the field name the dialogs already read.
export function paymentQuoteCents(giftCents, optionalSupportCents = 0, channel = "paypal", feeSchedule = null, coverCents = null) {
  if (!Number.isSafeInteger(giftCents) || giftCents < 100 || giftCents > 100000000 ||
      !Number.isSafeInteger(optionalSupportCents) || optionalSupportCents < 0 ||
      optionalSupportCents > Math.round(giftCents * 0.1)) return null;
  const suggested = processingFeeCents(giftCents + optionalSupportCents, feeSchedule);
  const cover = coverCents === null ? suggested : coverCents;
  if (cover !== null && (!Number.isSafeInteger(cover) || cover < 0
      || (suggested !== null && cover > suggested))) return null;
  return {
    giftCents,
    optionalSupportCents,
    suggestedFeeCents: suggested,
    coverCents: cover,
    processingCents: cover,
    totalCents: cover === null ? null : giftCents + optionalSupportCents + cover,
    currency: "USD",
  };
}
