// Isolated free-quota Cloudflare Workers AI service for campaign art.
// Mirrors canonical worker/imageStudio.js and imageImprove.js handlers.
// All requests require the verified member and Supabase atomic quota.
// Reached only through the Pages IFUND_IMAGE_STUDIO service binding;
// workers.dev and zone routes stay disabled (see wrangler.jsonc).
import { routeImageStudio, imageAIReady } from "../../worker/imageStudio.js";
import { routeImageImprove } from "../../worker/imageImprove.js";
import { routeCaptionGeneration, captionAIReady } from "../../worker/captionGeneration.js";
import { createIsolatedWorker } from "../../worker/isolatedWorker.js";

export default createIsolatedWorker({
  service: "ifund-image-studio",
  health: (env) => ({
    image_ai_enabled: imageAIReady(env),
    caption_ai_enabled: captionAIReady(env),
    requires_membership: true,
    publishing: false,
  }),
  routes: {
    "/api/ai/images/generate": { methods: ["POST"], handler: routeImageStudio },
    "/api/eclipse/image/generate": { methods: ["POST"], handler: routeImageStudio },
    "/api/eclipse/image/status": { methods: ["GET"], handler: routeImageStudio },
    "/api/ai/images/improve": { methods: ["POST"], handler: routeImageImprove },
    "/api/ai/captions/status": { methods: ["GET"], handler: routeCaptionGeneration },
    "/api/ai/captions/generate": { methods: ["POST"], handler: routeCaptionGeneration },
  },
});
