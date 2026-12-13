// Planets: points-only upvotes, lifetime rank, and featuring.
// Purchase copy stays minimal at point of decision; full detail lives in
// Help (/help/planets). Planets have no cash value and nobody cashes out.
export const PLANET_PRICE_USD = 1;
export const PLANET_PACKS = Object.freeze([5, 10, 25, 50]);
export const FEATURED_MIN_PLANETS = 10;
export const FEATURED_HOURS_PER_10 = 24;
export const PLANET_TARGET_TYPES = Object.freeze(["post", "campaign", "story", "thread"]);

export function planetPurchaseLine(planets) {
  const n = Math.max(0, Math.floor(Number(planets) || 0));
  return `${n} planets · $${n * PLANET_PRICE_USD}`;
}
export const PLANET_PURCHASE_DISCLOSURE =
  "Helps fund IFund maintenance & improvement. Planets are a thank-you gift, points only, no cash value.";

export function topUpNeeded(balance, amount) {
  const held = Math.max(0, Math.floor(Number(balance) || 0));
  const want = Math.max(0, Math.floor(Number(amount) || 0));
  return Math.max(0, want - held);
}
export function validPlanetAmount(amount, max = 10000) {
  return Number.isInteger(amount) && amount >= 1 && amount <= max;
}
export function featuredHours(planets) {
  if (!validPlanetAmount(planets) || planets < FEATURED_MIN_PLANETS) return 0;
  return Math.floor(planets / FEATURED_MIN_PLANETS) * FEATURED_HOURS_PER_10;
}

/**
 * Feed score. Every post gets baseline placement at publish (recency term
 * is highest then); planets are the strongest signal with diminishing
 * returns, then replies/likes. Recency decays with a ~24h half-life so an
 * old spike cannot hold the top.
 */
export function feedScore(entry, { planets = 0, likes = 0, replies = 0, now = Date.now() } = {}) {
  const posted = Date.parse(entry?.posted_at || entry?.created_at || "");
  const ageHours = Number.isFinite(posted) ? Math.max(0, (now - posted) / 3_600_000) : 24 * 30;
  const recency = 10 * Math.pow(0.5, ageHours / 24);
  const planetScore = 12 * Math.log1p(Math.max(0, planets));
  const engagement = 2 * Math.log1p(Math.max(0, replies)) + Math.log1p(Math.max(0, likes));
  return recency + planetScore + engagement;
}
export function isClimbing(entry, signals = {}) {
  // Repeat showing only on high engagement: recent planets or strong score.
  const planets = Math.max(0, Number(signals.planets) || 0);
  return planets >= 5 || feedScore(entry, signals) >= 28;
}

/**
 * Rank For You entries. Featured entries (labeled, capped at 1 per 8)
 * lead; the rest sort by score. A climbing entry may repeat once later
 * in the list, marked repeat so the UI can label it and key it uniquely.
 */
export function rankFeed(entries, signalsById = {}, { now = Date.now(), featuredIds = new Set() } = {}) {
  const scored = entries.map((entry, index) => ({
    entry, index,
    score: feedScore(entry, { ...(signalsById[entry.id] || {}), now }),
    featured: featuredIds.has(entry.id),
    climbing: isClimbing(entry, signalsById[entry.id] || {}),
  }));
  const featured = scored.filter(s => s.featured).sort((a, b) => b.score - a.score);
  const rest = scored.filter(s => !s.featured).sort((a, b) => b.score - a.score || a.index - b.index);
  const cap = Math.max(1, Math.floor(entries.length / 8));
  const placedFeatured = featured.slice(0, cap);
  const overflow = featured.slice(cap);
  const ordered = [...placedFeatured, ...rest, ...overflow];
  const out = ordered.map(s => ({ ...s.entry, _featured: s.featured && placedFeatured.includes(s), _climbing: s.climbing }));
  // One repeat for the strongest climbing, non-featured entry.
  const repeat = ordered.find(s => s.climbing && !s.featured);
  if (repeat && out.length >= 6) {
    const at = Math.min(out.length, 8);
    out.splice(at, 0, { ...repeat.entry, _repeat: true, _climbing: true, _featured: false });
  }
  return out;
}
export function chronologicalFeed(entries) {
  return [...entries].sort((a, b) =>
    (Date.parse(b.posted_at || b.created_at || "") || 0) -
    (Date.parse(a.posted_at || a.created_at || "") || 0));
}
