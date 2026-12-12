/**
 * Verified administrator check for quota/rate-limit bypasses.
 *
 * Authority is the database function ifund_current_user_is_verified_admin():
 * it requires the JWT app_metadata role (admin or super_admin) to match
 * auth.users.raw_app_meta_data, an active confirmed profile with verified
 * provenance (or the verified legacy owner mapping). Client-supplied role
 * claims are never trusted here.
 *
 * Fail-closed: any error, non-OK response, or malformed payload returns
 * false, so the caller falls through to the normal metered path. This
 * helper grants no access by itself; it only lets an already-authenticated,
 * already-authorized request skip a per-account quota or rate limit.
 * It must never be used to satisfy paid-subscription eligibility (for
 * example the campaign email add-on), payment, or payout requirements.
 */
export async function isVerifiedAdmin(env, jwt, fetcher = fetch) {
  if (typeof env?.SUPABASE_URL !== "string" || !env.SUPABASE_URL ||
      typeof env?.SUPABASE_PUBLISHABLE_KEY !== "string" ||
      !env.SUPABASE_PUBLISHABLE_KEY ||
      typeof jwt !== "string" || !jwt) return false;
  try {
    const verified = await fetcher(
      env.SUPABASE_URL + "/rest/v1/rpc/ifund_current_user_is_verified_admin",
      {
        method: "POST",
        headers: {
          apikey: env.SUPABASE_PUBLISHABLE_KEY,
          Authorization: "Bearer " + jwt,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: "{}",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!verified.ok) return false;
    return (await verified.json()) === true;
  } catch {
    return false;
  }
}
