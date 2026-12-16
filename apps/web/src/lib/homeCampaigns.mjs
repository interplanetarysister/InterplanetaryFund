// Home campaign sections (2026-12-14). Pure selection logic so it is
// unit-testable without a browser: disaster-relief-flagged campaigns keep
// their own section (existing homepage behaviour, max 5); general active
// campaigns get their own cards below it (max 6), excluding any campaign
// already shown in the relief section so nothing renders twice. Order is
// the order listActiveCampaigns returns (newest first) — no invented
// ranking, totals, or featuring claim.
export function splitHomeCampaigns(campaigns, { reliefLimit = 5, generalLimit = 6 } = {}) {
  const rows = Array.isArray(campaigns) ? campaigns.filter((c) => c && c.id) : [];
  const seen = new Set();
  const unique = rows.filter((c) => {
    const id = String(c.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const relief = unique.filter((c) => c.disaster_relief === true).slice(0, reliefLimit);
  const reliefIds = new Set(relief.map((c) => String(c.id)));
  const general = unique
    .filter((c) => c.disaster_relief !== true && !reliefIds.has(String(c.id)))
    .slice(0, generalLimit);
  return { relief, general };
}
