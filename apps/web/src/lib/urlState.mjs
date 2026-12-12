// B4/B6 (2026-12-12): one URL/state pattern + Discover search/trending
// correctness. Pure helpers so tab normalization, search matching and
// trending order are unit-testable without a DOM. The React wiring lives
// in src/hooks/useUrlState.js; pages keep their own tab lists/labels.

const idsOf = (allowed) =>
  (allowed || []).map((entry) => (typeof entry === "string" ? entry : entry?.id)).filter(Boolean);

// Normalize one enum query parameter (tab/section/scope/view/category).
// Matching is case-insensitive and treats spaces/hyphens as underscores,
// so ?category=DISASTER-RELIEF and ?tab=Stories resolve to the canonical
// id. `clean` is true when the raw value is present but is not already
// the canonical id (bogus or non-canonical): the caller rewrites the URL
// with replace so no bogus value is retained. A missing parameter is
// already clean — the fallback stays implicit.
export function normalizeEnumParam(raw, allowed, fallback) {
  const ids = idsOf(allowed);
  if (raw === null || raw === undefined || raw === "") {
    return { value: fallback, clean: false, valid: false };
  }
  const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
  const found = ids.find((id) => id.toLowerCase().replace(/[\s-]+/g, "_") === key);
  if (!found) return { value: fallback, clean: true, valid: false };
  return { value: found, clean: raw !== found, valid: true };
}

// Discover category: canonical keys are categoryLabels' keys; "all" is
// the implicit default and is never written to the URL.
export function normalizeCategoryParam(raw, categoryLabels) {
  const { value, clean } = normalizeEnumParam(raw, Object.keys(categoryLabels || {}), "all");
  return { category: value, clean };
}

// Search text normalization: unicode/diacritic-insensitive (NFKD +
// combining-mark strip), case-insensitive, punctuation-insensitive
// (any run of non-alphanumerics becomes one space, so "Planet &
// Environment", "planet-environment" and "planet  environment" agree).
export function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Fields a Discover/Atlas search may match. Organizer names are matched
// when the data carries them (public preview rows may not); nothing is
// invented for a missing field.
export function campaignSearchHaystack(campaign, categoryLabels = {}) {
  if (!campaign) return "";
  return normalizeSearchText([
    campaign.title,
    campaign.summary,
    campaign.story,
    campaign.category,
    categoryLabels[campaign.category],
    campaign.organizer_name,
    campaign.organizer,
    campaign.owner_name,
    campaign.creator_name,
    campaign.author_name,
    campaign.location,
  ].filter(Boolean).join(" "));
}

// Multi-token match: every query token must appear somewhere in the
// haystack (tokens may span fields, e.g. "planet river" matching the
// category label plus the title). Empty query matches everything.
export function campaignMatchesSearch(campaign, query, categoryLabels = {}) {
  const tokens = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!tokens.length) return true;
  const haystack = campaignSearchHaystack(campaign, categoryLabels);
  return tokens.every((token) => haystack.includes(token));
}

// Trending ranking (B6): deterministic total order, independent of the
// order rows arrived in, so a refetch/re-render of the same data can
// never re-rank cards between render and click. Raised desc, then donor
// count desc, then newest first, then campaign id as the final stable
// tiebreak. Duplicate rows for the same campaign id collapse to one
// card (the row with the highest verified totals wins); distinct
// campaigns are never hidden (duplicate/test handling is D10).
export function rankTrendingCampaigns(campaigns, limit = 3) {
  const byId = new Map();
  for (const campaign of campaigns || []) {
    if (!campaign?.id || campaign.status !== "active") continue;
    const existing = byId.get(campaign.id);
    if (!existing || (Number(campaign.raised_amount) || 0) > (Number(existing.raised_amount) || 0)) {
      byId.set(campaign.id, campaign);
    }
  }
  const created = (c) => {
    const time = Date.parse(c.created_at || "");
    return Number.isFinite(time) ? time : 0;
  };
  return [...byId.values()]
    .sort((a, b) =>
      (Number(b.raised_amount) || 0) - (Number(a.raised_amount) || 0) ||
      (Number(b.donor_count) || 0) - (Number(a.donor_count) || 0) ||
      created(b) - created(a) ||
      String(a.id).localeCompare(String(b.id)))
    .slice(0, Math.max(0, limit));
}
