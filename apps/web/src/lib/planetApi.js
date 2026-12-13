import { authClient } from "@/api/auth";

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
