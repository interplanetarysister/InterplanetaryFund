// Standalone, supervised Agent Team inference endpoint.
// The implementation is shared with the same-origin IFund API router.
// No publishing, financial, provider-auth or cross-account actions are exposed.
import { routeTeamQuestion } from "../../worker/agents/teamQuestion.js";
import { routeMissionPlan } from "../../worker/missions/plan.js";
import { createWorkerWrapper } from "../../worker/isolatedWorker.js";

export default createWorkerWrapper({
  service: "ifund-agent-question",
  handler: (request, env) =>
    new URL(request.url).pathname === "/api/missions/plan"
      ? routeMissionPlan(request, env)
      : routeTeamQuestion(request, env),
});
