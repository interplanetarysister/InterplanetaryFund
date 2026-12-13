import { authClient } from "@/api/auth";
import { PLANET_PACKS } from "./planets.mjs";

// All planet reads degrade to empty/null when the migration is not applied
// yet, so the feed never breaks ahead of the database.
async function rpc(name, params) {
  const { data, error } = await authClient().rpc(name, params);
  if (error) throw new Error(error.message || "Planets unavailable.");
  return data;
}
export async function getPlanetWallet() {
  try {
    const rows = await rpc("ifund_planet_wallet", {});
    const row = Array.isArray(rows) ? rows[0] : rows;
    return row ? { balance: Number(row.balance) || 0,
      lifetimeReceived: Number(row.lifetime_received) || 0,
      lifetimeGiven: Number(row.lifetime_given) || 0 } : null;
  } catch { return null; }
}
export async function getPlanetCounts(targets) {
  const list = (targets || []).filter(t => t?.type && t?.id).slice(0, 100);
  if (!list.length) return {};
  try {
    const rows = await rpc("ifund_planet_counts", { p_targets: list });
    return Object.fromEntries((rows || []).map(r => [`${r.target_type}:${r.target_id}`, Number(r.planets) || 0]));
  } catch { return {}; }
}
export function planetTargetForEntry(entry) {
  if (!entry) return null;
  if (entry.type === "campaign-media") return { type: "campaign", id: String(entry.id).replace(/^campaign-/, "") };
  if (typeof entry.id === "string" && entry.id.startsWith("post-"))
    return { type: "post", id: entry.id.slice(5) };
  return null;
}
export async function upvoteWithPlanets(type, id, amount) {
  const key = `upvote-${type}-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const rows = await rpc("ifund_planet_upvote", {
    p_target_type: type, p_target_id: String(id), p_amount: amount, p_idempotency_key: key,
  });
  const row = Array.isArray(rows) ? rows[0] : rows;
  return { balance: Number(row?.balance) || 0, targetPlanets: Number(row?.target_planets) || 0 };
}
export async function featureWithPlanets(type, id, amount) {
  const key = `feature-${type}-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const rows = await rpc("ifund_planet_feature", {
    p_target_type: type, p_target_id: String(id), p_amount: amount, p_idempotency_key: key,
  });
  const row = Array.isArray(rows) ? rows[0] : rows;
  return { balance: Number(row?.balance) || 0, endsAt: row?.ends_at || null };
}
export async function getPlanetLeaderboard(period = "lifetime", kind = "creators") {
  try {
    const rows = await rpc("ifund_planet_leaderboard", { p_period: period, p_kind: kind });
    return (rows || []).map(r => ({ memberId: r.member_id, displayName: r.display_name,
      handle: r.handle, planets: Number(r.planets) || 0 }));
  } catch { return []; }
}
export async function getActiveFeatured() {
  try {
    const rows = await rpc("ifund_planet_featured_active", {});
    return (rows || []).map(r => ({ type: r.target_type, id: r.target_id, endsAt: r.ends_at }));
  } catch { return []; }
}

// --- Planet buying (web checkout) -------------------------------------------
// $1 per planet, packs of 5/10/25/50, total exactly the pack price in USD.
// No fee cover, no auto-renewal. Buying is gated on the server readiness
// contract below, never on a hardcoded client flag.

// BEGIN pure planet checkout helpers (depend only on PLANET_PACKS)
export const PLANET_UNIT_AMOUNT_CENTS = 100;
export const PLANET_CURRENCY = "USD";

export function planetPackAmountCents(pack) {
  return PLANET_PACKS.includes(pack) ? pack * PLANET_UNIT_AMOUNT_CENTS : null;
}
// Smallest pack covering the shortfall; a shortfall above the largest pack
// still defaults to the largest pack (never a smaller one).
export function defaultPlanetPack(needed = 0) {
  const want = Math.max(0, Math.floor(Number(needed) || 0));
  return PLANET_PACKS.find(p => p >= want) ?? PLANET_PACKS[PLANET_PACKS.length - 1];
}
// Exact readiness contract: buying opens only when the server confirms the
// $1 unit price, the exact pack list, USD, and no auto-renewal.
export function isPlanetBuyingReady(readiness) {
  return readiness?.ready === true
    && readiness.unit_amount_cents === PLANET_UNIT_AMOUNT_CENTS
    && readiness.currency === PLANET_CURRENCY
    && readiness.auto_renews === false
    && Array.isArray(readiness.packs)
    && readiness.packs.length === PLANET_PACKS.length
    && readiness.packs.every((pack, index) => pack === PLANET_PACKS[index]);
}
export function isValidPlanetCreateOrderResponse(response, pack) {
  const amount = planetPackAmountCents(pack);
  return amount !== null
    && typeof response?.id === "string" && response.id.length > 0
    && (typeof response.purchase_id === "string" && response.purchase_id.length > 0
      || Number.isSafeInteger(response.purchase_id))
    && response.planets === pack
    && response.amount_cents === amount
    && response.currency === PLANET_CURRENCY;
}
export function isValidPlanetCaptureResponse(response, pack) {
  return planetPackAmountCents(pack) !== null
    && response?.ok === true
    && response.status === "captured"
    && response.planets === pack
    && Number.isSafeInteger(response.balance) && response.balance >= 0;
}
// Tolerant read of GET /status for reconcile-after-capture-error: the
// purchase may be nested under `purchase` or flat. Anything unrecognized is
// "unknown" so the UI never invites a second payment on a guess.
export function planetPurchaseStatusState(response) {
  const purchase = response?.purchase && typeof response.purchase === "object"
    ? response.purchase : response;
  const status = typeof purchase?.status === "string" ? purchase.status.toLowerCase() : "";
  if (["captured", "completed", "complete", "paid", "credited"].includes(status))
    return { state: "captured", planets: purchase.planets, balance: purchase.balance };
  if (["pending", "created", "approved", "processing"].includes(status))
    return { state: "pending", planets: purchase.planets, balance: purchase.balance };
  if (["reversed", "refunded", "failed", "cancelled", "canceled"].includes(status))
    return { state: "reversed", planets: purchase.planets, balance: purchase.balance };
  if (status === "none" || purchase?.purchase === null)
    return { state: "none", planets: undefined, balance: undefined };
  return { state: "unknown", planets: undefined, balance: undefined };
}
// END pure planet checkout helpers

export const PLANET_CHECKOUT_API = "/api/payments/planets";

async function planetPaymentsRequest(path, { token, method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) {
    const failure = new Error("Planet checkout could not complete the requested step.");
    failure.code = typeof data.error === "string" ? data.error : "planet_checkout_unavailable";
    failure.httpStatus = response.status;
    throw failure;
  }
  return data;
}
export function getPlanetBuyingReadiness(token) {
  return planetPaymentsRequest(PLANET_CHECKOUT_API + "/readiness", { token });
}
export function getPlanetPurchaseStatus(token) {
  return planetPaymentsRequest(PLANET_CHECKOUT_API + "/status", { token });
}
export function createPlanetOrder(token, { requestKey, checkoutToken, paymentChannel, pack }) {
  return planetPaymentsRequest(PLANET_CHECKOUT_API + "/create-order", {
    token, method: "POST",
    body: {
      request_key: requestKey,
      checkout_token: checkoutToken,
      payment_channel: paymentChannel,
      planets: pack,
      amount_cents: pack * PLANET_UNIT_AMOUNT_CENTS,
      currency: PLANET_CURRENCY,
    },
  });
}
export function capturePlanetOrder(token, { orderId, checkoutToken }) {
  return planetPaymentsRequest(PLANET_CHECKOUT_API + "/capture-order", {
    token, method: "POST",
    body: { order_id: orderId, checkout_token: checkoutToken },
  });
}
export function getPlanetPaymentsConfig() {
  return planetPaymentsRequest("/api/payments/config");
}
