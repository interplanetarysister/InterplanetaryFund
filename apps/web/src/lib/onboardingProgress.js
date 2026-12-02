// First-run onboarding marker helpers.
//
// The marker column (onboarding_seen_at on ifund_profiles) is added by
// supabase/migrations/20261202010000_ifund_onboarding_marker.sql. Every
// helper here fails closed — it returns false when the column is absent, the
// profile row is missing, or the query errors — so onboarding routing
// degrades to the dashboard instead of breaking sign-in or verification.
export async function isFirstRunOnboarding(client, userId) {
  if (!client || !userId) return false;
  try {
    const { data, error } = await client
      .from("ifund_profiles")
      .select("onboarding_seen_at")
      .eq("id", userId)
      .maybeSingle();
    if (error || !data) return false;
    return data.onboarding_seen_at == null;
  } catch {
    return false;
  }
}

export async function markOnboardingSeen(client, userId) {
  if (!client || !userId) return false;
  try {
    const { error } = await client
      .from("ifund_profiles")
      .update({ onboarding_seen_at: new Date().toISOString() })
      .eq("id", userId);
    return !error;
  } catch {
    return false;
  }
}

// First-run members land on /onboarding after verification; everyone else
// keeps their requested destination. An explicit returnTo always wins —
// only the default dashboard destination is replaced.
export function onboardingDestination({ isFirstRun, returnTo }) {
  return isFirstRun && returnTo === "/dashboard" ? "/onboarding" : returnTo;
}
