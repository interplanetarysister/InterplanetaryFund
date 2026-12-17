// Isolated What If Mission planner. Zone routes /api/missions/plan and
// /api/missions/explore point here (workers.dev disabled); Pages also binds
// it as a service. No payment operations, external account mutations,
// publishing or provider actions. The model produces a reviewable plan only
// after verified JWT, consent and quota; explore is guest, deterministic
// and persists nothing.
import { routeMissionPlan } from "../../worker/missions/plan.js";
import { routeMissionExplore } from "../../worker/missions/explore.js";
import { createWorkerWrapper } from "../../worker/isolatedWorker.js";
import { isTextLlmAvailable } from "../../worker/services/llmProvider.mjs";

export default createWorkerWrapper({
  service: "ifund-what-if-ai-preview",
  health: (env) => ({
    enabled: env?.IFUND_WHAT_IF_ENABLED === "enabled",
    ai_enabled: env?.IFUND_WHAT_IF_AI_ENABLED === "enabled" && isTextLlmAvailable(env),
    requires_membership: true,
    publishing: false,
  }),
  handler: (request, env) => {
    const path = new URL(request.url).pathname;
    if (path === "/api/missions/plan") return routeMissionPlan(request, env);
    if (path === "/api/missions/explore") return routeMissionExplore(request, env);
    return Response.json(
      { error: "Not found.", code: "not_found" }, { status: 404 });
  },
});
