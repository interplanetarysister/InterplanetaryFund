import ifundApi from "../../../../worker/index.js";

/** Route all same-origin /api/* requests through the shared IFund Worker router. */
export async function onRequest(context) {
  const env = {
    ...context.env,
    SUPABASE_PUBLISHABLE_KEY: context.env.SUPABASE_PUBLISHABLE_KEY || context.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    // Env-driven with the previous hardcoded values as defaults, so Studio
    // AI can be switched on by binding IFUND_STUDIO_AI_ENABLED=enabled in
    // the Pages environment instead of editing code. Any bound value other
    // than "enabled" keeps the feature off (the worker checks === "enabled").
    IFUND_STUDIO_ENABLED: context.env.IFUND_STUDIO_ENABLED || "enabled",
    IFUND_STUDIO_AI_ENABLED: context.env.IFUND_STUDIO_AI_ENABLED || "disabled",
  };
  return ifundApi.fetch(context.request, env, context);
}
