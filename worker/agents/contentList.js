import { memberApi, reply, fail } from "./memberApi.js";

const STATUSES = new Set(["draft", "approved", "scheduled", "posted", "failed", "archived"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read-only, authenticated content inventory. Publication is never inferred from a draft state. */
export async function routeAgentContentList(request, env, fetcher = fetch) {
  if (request.method !== "GET")
    return reply(405, { error: "Method not allowed.", code: "method_not_allowed" }, { allow: "GET" });
  const url = new URL(request.url);
  const goalCaseId = url.searchParams.get("goal_case_id");
  const status = url.searchParams.get("status");
  const kind = url.searchParams.get("kind");
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw == null ? 50 : Number(limitRaw);
  if ((goalCaseId && !UUID.test(goalCaseId)) ||
      (status && !STATUSES.has(status)) ||
      (kind && (kind.length > 64 || !/^[a-z0-9_-]+$/i.test(kind))) ||
      !Number.isInteger(limit) || limit < 1 || limit > 100)
    return reply(400, { error: "Check the content filters and try again.", code: "validation" });
  try {
    const api = await memberApi(request, env, fetcher);
    const items = await api.rpc("ifund_agent_content_list", {
      p_goal_case_id: goalCaseId || null,
      p_status: status || null,
      p_kind: kind || null,
      p_limit: limit,
    });
    if (!Array.isArray(items) || items.some((x) =>
      !x || typeof x.id !== "string" || typeof x.kind !== "string" ||
      !["draft", "approved", "scheduled", "posted", "failed", "archived"].includes(x.status) ||
      typeof x.title !== "string"))
      fail(503, "Your saved content could not be verified.");
    return reply(200, { items });
  } catch (error) {
    return reply(error?.status || 503, {
      error: error?.status ? error.message : "Your saved content is temporarily unavailable.",
      ...(error?.code ? { code: error.code } : {}),
    });
  }
}
