// Isolated Cloudflare Worker entrypoint for Ask Mission Control.
//
// Pages binds IFUND_AGENT_SERVICE to the standalone ifund-agent-question
// Worker. Keeping this tiny wrapper in source makes that deployment target
// explicit and prevents the bound Worker from silently drifting behind the
// Pages bundle: deploy this entrypoint whenever teamQuestion.js changes.
import { routeTeamQuestion } from "./teamQuestion.js";
import { createWorkerWrapper } from "../isolatedWorker.js";

export default createWorkerWrapper({
  service: "ifund-agent-question",
  handler: routeTeamQuestion,
});
