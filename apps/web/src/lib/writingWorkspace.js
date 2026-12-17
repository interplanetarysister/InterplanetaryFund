/**
 * Saved owner text remains discoverable even if writing access is disabled
 * or expires.
 *
 * Eligibility has three states and they must not be conflated:
 *  - access object with active/level: the server affirmatively answered;
 *  - access object inactive: the server affirmatively denied eligibility;
 *  - access null (access_unknown): the eligibility probe itself failed
 *    (service/binding/network), which proves nothing about the account.
 *    The UI must not tell such an account it "does not have verified
 *    access yet" — that mislabels e.g. a super_admin whose only
 *    entitlement is the verified-admin bypass when the Story worker or
 *    its Pages service binding is temporarily unreachable.
 *
 * verifyAdmin is an optional server-authoritative fallback
 * (ifund_current_user_is_verified_admin via Supabase directly, bypassing
 * the Story worker). A verified admin/super_admin always has writing
 * access; anyone else stays exactly as the subscription probe left them
 * (fail-closed: a failed or false admin check grants nothing).
 */
export async function loadWritingWorkspaceAccess(api, verifyAdmin = null) {
  const [queue, subscription] = await Promise.allSettled([
    api("queued-requests"),
    api("subscription"),
  ]);
  let access =
    subscription.status === "fulfilled" ? subscription.value : null;
  const eligible =
    access?.active === true &&
    Number.isInteger(access?.level) &&
    access.level >= 1;
  if (!eligible && typeof verifyAdmin === "function") {
    let admin = false;
    try {
      admin = (await verifyAdmin()) === true;
    } catch {
      admin = false;
    }
    if (admin)
      access = {
        tier: "enterprise",
        level: 4,
        status: "active",
        active: true,
        admin_granted: true,
      };
  }
  return {
    queued_requests:
      queue.status === "fulfilled" ? queue.value.queued_requests || [] : [],
    access,
    access_unknown: access === null,
  };
}
