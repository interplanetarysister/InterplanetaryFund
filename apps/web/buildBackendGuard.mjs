// Production builds must never ship without the Supabase backend config.
// 2026-12-12: deployment c1cd1e65 was built without VITE_SUPABASE_URL /
// VITE_SUPABASE_PUBLISHABLE_KEY, so publicData.js compiled them to
// `void 0`, isPublicDataConfigured() was false, and Discover/Globe/Orbit
// Shorts all failed signed-out while the database was healthy.
export const CANONICAL_SUPABASE_HOST = "ssibsfmtodgximseeqsv.supabase.co";

export function validateBuildBackendEnv(env = {}) {
  const errors = [];
  let host = null;
  try {
    host = new URL(env.VITE_SUPABASE_URL || "").hostname;
  } catch {
    host = null;
  }
  if (host !== CANONICAL_SUPABASE_HOST) {
    errors.push(
      "VITE_SUPABASE_URL must be https://" + CANONICAL_SUPABASE_HOST +
      " (got " + (env.VITE_SUPABASE_URL ? "a different host" : "nothing") + ")"
    );
  }
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || "";
  if (!String(key).trim()) {
    errors.push("VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is not set");
  }
  return errors;
}

export function assertBuildBackendEnv(env = {}) {
  const errors = validateBuildBackendEnv(env);
  if (errors.length) {
    throw new Error(
      "IFund build blocked: refusing to publish a build with no backend. " +
      errors.join("; ") +
      ". Set the publishable build variables (see .github/workflows/deploy-web-pages.yml) and rebuild."
    );
  }
}
