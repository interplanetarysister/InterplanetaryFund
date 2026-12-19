// Cyberpunk-nature Phase 3: Fueling Bay presentation helpers.
// Pure math only — this module never starts a payment. The checkout
// dialogs keep their existing PayPal logic, fee schedule (server
// configured), and server-validated totals; these helpers only shape
// the amount chips and the itemized Mission Payload summary.
export const FUELING_AMOUNT_CHIPS = Object.freeze([5, 10, 25, 50, 100, 250]);

// Itemized Mission Payload. Every line is integer cents; the total is
// the exact sum of the lines shown. Planets ($1 each, points/status
// only, never cash) are a separate purchase in the existing planet
// checkout, so the donation dialog passes planetCount 0 and links to
// the Planet Vault instead of adding planets to the PayPal total.
export function fuelingPayload({ giftCents, supportCents = 0, coverCents = 0, planetCount = 0 } = {}) {
  const parts = [giftCents, supportCents, coverCents, planetCount];
  if (!parts.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  const planetsCents = planetCount * 100;
  const lines = [
    { id: "donation", label: "Campaign donation", cents: giftCents },
    { id: "station-support", label: "Station Support — optional IFund platform support", cents: supportCents },
    { id: "fee-cover", label: "PayPal fees & handling cover", cents: coverCents },
  ];
  if (planetCount > 0) {
    lines.push({ id: "planets", label: `Planets × ${planetCount} — points only, no cash value`, cents: planetsCents });
  }
  return {
    lines,
    planetsCents,
    totalCents: giftCents + supportCents + coverCents + planetsCents,
  };
}

// Human label for the server-configured fee schedule, e.g.
// "2.89% + $0.29". Returns null until the schedule loads — the rate is
// never hardcoded in the dialog.
export function feeScheduleLabel(feeSchedule) {
  if (!feeSchedule) return null;
  const percent = Number(feeSchedule.percent);
  const fixedCents = Number(feeSchedule.fixedCents);
  if (!Number.isFinite(percent) || percent <= 0 || !Number.isSafeInteger(fixedCents) || fixedCents < 0) return null;
  return `${percent}% + $${(fixedCents / 100).toFixed(2)}`;
}
