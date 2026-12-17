import ifundApi from "../../../worker/index.js";

/**
 * Apex /health alias (2026-12-17 audit repair): delegates to the shared
 * IFund Worker router, which already handles /health identically to
 * /api/health. Env shaping mirrors functions/api/[[path]].js exactly so
 * both health surfaces see the same bindings and flags.
 */
export async function onRequest(context) {
  const env = {
    ...context.env,
    SUPABASE_PUBLISHABLE_KEY: context.env.SUPABASE_PUBLISHABLE_KEY || context.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    IFUND_STUDIO_ENABLED: context.env.IFUND_STUDIO_ENABLED || "enabled",
    IFUND_STUDIO_AI_ENABLED: context.env.IFUND_STUDIO_AI_ENABLED || "disabled",
  };
  return ifundApi.fetch(context.request, env, context);
}
