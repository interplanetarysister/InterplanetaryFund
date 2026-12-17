import { memberApi, reply, fail, UUID } from "./memberApi.js";
import { CONTENT_STATUSES, validatedContentItems } from "../../apps/web/src/lib/agentContent.mjs";
import { errorCode, errorStatus } from "./workerMeta.js";

const STATUSES = new Set(CONTENT_STATUSES);
const FILTERS = new Set(["goal_case_id", "status", "kind", "limit"]);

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
  if ([...url.searchParams.keys()].some(key => !FILTERS.has(key) || url.searchParams.getAll(key).length !== 1) ||
      (goalCaseId != null && !UUID.test(goalCaseId)) ||
      (status != null && !STATUSES.has(status)) ||
      (kind != null && (kind.length > 64 || !/^[a-z0-9_-]+$/i.test(kind))) ||
      (limitRaw != null && !/^\d{1,3}$/.test(limitRaw)) || !Number.isInteger(limit) || limit < 1 || limit > 100)
    return reply(400, { error: "Check the content filters and try again.", code: "validation" });
  try {
    const api = await memberApi(request, env, fetcher);
    const items = await api.rpc("ifund_agent_content_list", {
      p_goal_case_id: goalCaseId || null,
      p_status: status || null,
      p_kind: kind || null,
      p_limit: limit,
    });
    const safeItems = validatedContentItems(items, limit);
    if (!safeItems || safeItems.some(item => (status && item.status !== status) || (kind && item.kind !== kind)))
      fail(503, "Your saved content could not be verified.");
    return reply(200, { items: safeItems });
  } catch (error) {
    const status = errorStatus(error);
    const code = errorCode(error);
    return reply(status, {
      error: status < 500 ? error.message : "Your saved content is temporarily unavailable.",
      ...(code ? { code } : {}),
    });
  }
}
