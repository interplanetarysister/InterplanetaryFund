import { mayUseFutureInternalAI, mayUseFutureInternalAIByDefault } from "../../apps/web/src/lib/internalAIConsent.mjs";
import { hasUnifiedAIConsent } from "../../apps/web/src/lib/unifiedAIConsent.mjs";
import { workerJsonHeaders } from "./workerMeta.js";
export const SUPABASE_ORIGIN = "https://ssibsfmtodgximseeqsv.supabase.co";
export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const reply = (status, body, extraHeaders = {}) =>
  Response.json(body, { status, headers: workerJsonHeaders(extraHeaders) });
export const fail = (status, message, code) => {
  throw Object.assign(Error(message), { status, code });
};
export const revision = (value) =>
  typeof value === "string" &&
  value.length <= 48 &&
  /^\d{4}-\d{2}-\d{2}T/.test(value) &&
  Number.isFinite(Date.parse(value));
export async function memberApi(request, env, fetcher = fetch) {
  const bearer = request.headers.get("authorization") || "";
  if (!/^Bearer [A-Za-z0-9._~-]+$/.test(bearer))
    fail(401, "Sign in to use your assistant.");
  if (env.SUPABASE_URL !== SUPABASE_ORIGIN || !env.SUPABASE_PUBLISHABLE_KEY)
    fail(503, "Your assistant is not available yet.");
  async function upstream(path, body, method) {
    const r = await fetcher(SUPABASE_ORIGIN + path, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        Authorization: bearer,
        "content-type": "application/json",
        ...(method && method !== "GET" ? { Prefer: "return=representation" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12000),
    });
    let data;
    try { data = await readJsonBody(r, 1024 * 1024); }
    catch {
      if (r.ok) fail(503, "Your assistant returned an unverified response.");
      data = {};
    }
    if (!r.ok) {
      if (data.code === "P1001")
        fail(
          429,
          "Your saved-draft limit has been reached. Cancel some drafts before creating another.",
          "draft_capacity",
        );
      if (data.code === "40001" || r.status === 409)
        fail(
          409,
          "Your saved messages or review have changed. Reload before choosing again.",
          "refresh_required",
        );
      if (data.code === "54000")
        fail(
          429,
          "This action has reached its current limit. Wait a moment or choose fewer messages.",
        );
      if (r.status === 401) fail(401, "Please sign in again.");
      if (r.status === 403)
        fail(403, "Your account cannot use this action yet.", data.code);
      if (data.code === "22023" || r.status === 400)
        fail(
          400,
          // Preserve the database error code/message (sanitized, no
          // values) so receipts can name the real cause instead of a
          // generic 400 — the cover RPC 42702 was invisible this way.
          typeof data.message === "string" && data.message
            ? data.message.replace(/\s+/g, " ").slice(0, 220)
            : "These message options could not be accepted. Check your selection and try again.",
          data.code,
        );
      fail(503, "Your assistant is temporarily unavailable.");
    }
    return data;
  }
  const user = await upstream("/auth/v1/user");
  // Owner directive 2026-11-27: email confirmation is NOT required to use
  // the agent features. Account verification stays required exactly where
  // it protects money movement (withdrawals/payouts), enforced on those
  // surfaces — not here, in the helper every agent service shares.
  // Anonymous sessions are still rejected: agent data is keyed to a
  // durable member account, and a guest session is not one. The
  // account-active recheck below (suspension/deletion) is unchanged.
  if (!UUID.test(user?.id || "") || user.is_anonymous === true)
    fail(401, "Sign in with a member account to continue.");
  // A valid JWT can outlive account suspension/deletion. Always recheck
  // server-side account status before giving an agent any account services.
  const active = await upstream("/rest/v1/rpc/ifund_current_account_is_active", {});
  if (active !== true) fail(403, "Your IFund account must be active to use agent services.");
  return {
    user,
    jwt: bearer.slice(7),
    rpc: (name, body = {}) => upstream("/rest/v1/rpc/" + name, body),
    // Owner-scoped PostgREST access with the member's own JWT. RLS stays
    // authoritative; callers must still filter by owner and verify rows.
    rest: (method, path, body) => upstream(path, body, method),
    async futureInternalAIPermission(capability, required = true) {
      // Server-side read using the requester's verified JWT and owner-scoped
      // filter. An unknown future action never inherits an existing grant.
      let preferences;
      try {
        preferences = await upstream("/rest/v1/ifund_ai_permission_preferences?select=owner_id,allow_ai_campaign_drafts,allow_ai_outreach_drafts,allow_future_internal_ai_assistance&owner_id=eq." + user.id);
      } catch (error) {
        if (!required) return false;
        throw error;
      }
      // No saved row = the member never opted out: platform default is ON
      // for internal capabilities (owner directive 2026-11-26). A saved
      // row, even a partial legacy one, always governs itself.
      const allowed = Array.isArray(preferences) && (preferences.length === 0
        ? mayUseFutureInternalAIByDefault({ user, capability })
        : preferences.length === 1 &&
          hasUnifiedAIConsent(preferences[0], user.id) &&
          mayUseFutureInternalAI({ user, preferences: preferences[0], capability }));
      if (!allowed && required) fail(403, "Enable private AI assistance in My Account before asking the team.");
      return allowed;
    },
    async aiPermission(kind, required = true) {
      if (!["campaign", "outreach"].includes(kind))
        fail(503, "AI permission could not be verified.");
      const field = "allow_ai_" + kind + "_drafts";
      let preferences;
      try {
        preferences = await upstream("/rest/v1/ifund_ai_permission_preferences?select=owner_id,allow_ai_campaign_drafts,allow_ai_outreach_drafts,allow_future_internal_ai_assistance&owner_id=eq." + user.id);
      } catch (error) {
        if (!required) return false;
        throw error;
      }
      // No saved row = platform default ON (owner directive 2026-11-26);
      // a saved row governs itself exactly as before.
      const allowed = Array.isArray(preferences) && (preferences.length === 0
        ? true
        : preferences.length === 1 && hasUnifiedAIConsent(preferences[0], user.id) && preferences[0]?.[field] === true);
      if (!allowed && required)
        fail(403, "Turn on AI Assistance in My Account to use AI suggestions.");
      return allowed;
    },
  };
}
import { readJsonBody } from "../bodyLimit.js";
