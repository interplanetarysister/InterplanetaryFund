// Super-admin-only free-quota AI page layout drafts. No automatic publishing.
// Reached only through the Pages IFUND_STUDIO_AI_SERVICE service binding;
// workers.dev and zone routes stay disabled (see wrangler.jsonc).
import { routeStudioGenerateRequest, routeStudioStatusRequest } from "../../worker/studioRoutes.js";
import { studioReady } from "../../worker/reads.js";
import { isTextLlmAvailable } from "../../worker/services/llmProvider.mjs";
import { createIsolatedWorker } from "../../worker/isolatedWorker.js";

export default createIsolatedWorker({
  service: "ifund-studio-ai",
  health: (env) => ({
    studio_enabled: studioReady(env),
    ai_enabled: env?.IFUND_STUDIO_AI_ENABLED === "enabled" && isTextLlmAvailable(env),
    requires_membership: true,
    publishing: false,
  }),
  routes: {
    "/api/studio/generate": { methods: ["POST"], handler: routeStudioGenerateRequest },
    "/api/studio/status": { methods: ["GET"], handler: routeStudioStatusRequest },
  },
});
