// Issue lifecycle UI contract (2026-12-19): members report issues and
// track repair status; super_admins move them found -> repairing ->
// repaired -> verified. All authority is server-side (RPCs
// ifund_issue_report / ifund_issue_transition / ifund_issue_list);
// this module only validates input the same way the SQL does and
// refuses to render rows the server should never return. Repair
// confirmations are inserted by the server ONLY on the verified
// transition -- nothing here sends a notice.
import { safeNoticeDestination } from "./notifications.js";

export const ISSUE_STATUSES = Object.freeze([
  "found", "repairing", "repaired", "verified",
]);
export const ISSUE_STATUS_LABELS = Object.freeze({
  found: "Found",
  repairing: "Repairing",
  repaired: "Repaired — awaiting verification",
  verified: "Verified repaired",
});
export function issueStatusLabel(status) {
  return ISSUE_STATUS_LABELS[status] || "Unknown status";
}

// Mirrors the SQL proof-link pattern in migration 20261219210000
// (internal, lowercase) AND the UI safeNoticeDestination allowlist, so
// a proof link accepted here always resolves in the notifications UI
// instead of dead-ending as plain text. Migration 20261219240000
// enforces the same allowlist server-side.
export const PROOF_LINK_SQL_PATTERN = /^\/[a-z0-9][a-z0-9/_?=&#-]{0,255}$/;

// Allowlist-safe starting points offered in the admin verify form.
export const RECOMMENDED_PROOF_PATHS = Object.freeze([
  "/notifications", "/mail", "/help", "/help?tab=tickets",
  "/admin?tab=audit", "/admin?tab=social-moderation",
  "/dashboard", "/campaigns", "/discover", "/mine", "/following",
  "/profile", "/subscriptions", "/plans", "/connections",
  "/permissions", "/messaging", "/finances", "/agents", "/support",
  "/inbox", "/ops", "/social", "/community", "/blogs",
  "/institutions", "/missions", "/mail#business-mail", "/mail#outbox",
]);

export function validateProofLink(path) {
  if (typeof path !== "string" || !PROOF_LINK_SQL_PATTERN.test(path))
    return { ok: false, destination: null,
      error: "Proof link must be an internal lowercase path, like /notifications or /admin?tab=audit." };
  const destination = safeNoticeDestination(path);
  if (!destination)
    return { ok: false, destination: null,
      error: "That path is not on the notice-link allowlist, so the confirmation would not open anywhere. Use a listed page, e.g. /notifications, /mail, /help?tab=tickets or /admin?tab=audit." };
  if (destination !== path)
    return { ok: false, destination: null,
      error: "Use the exact proof path " + destination + " (no trailing # or extra characters)." };
  return { ok: true, destination, error: "" };
}

export function validateIssueReport({ title, detail } = {}) {
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  const cleanDetail = typeof detail === "string" ? detail.trim() : "";
  if (cleanTitle.length < 3 || cleanTitle.length > 200)
    return { ok: false, error: "Give the issue a short title (3–200 characters)." };
  if (cleanDetail.length > 4000)
    return { ok: false, error: "Detail is too long (4,000 characters max)." };
  return { ok: true, error: "",
    value: { title: cleanTitle, detail: cleanDetail || null } };
}

export function validateIssueTransition({ status, proofUrl, note, currentProofUrl } = {}) {
  if (!["repairing", "repaired", "verified"].includes(status))
    return { ok: false, error: "Choose repairing, repaired or verified." };
  if (status !== "verified")
    return { ok: true, error: "",
      value: { status, proofUrl: null, note: null } };
  const proof = validateProofLink(
    (typeof proofUrl === "string" && proofUrl.trim()) || currentProofUrl || "");
  if (!proof.ok) return { ok: false, error: proof.error };
  const cleanNote = typeof note === "string" ? note.trim() : "";
  if (cleanNote.length < 10 || cleanNote.length > 2000)
    return { ok: false,
      error: "Verified needs a verification note (10–2,000 characters) saying what was checked." };
  return { ok: true, error: "",
    value: { status, proofUrl: proof.destination, note: cleanNote } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateIssueRows(data) {
  if (!Array.isArray(data) || data.length > 100)
    throw new Error("The issue list returned an unexpected result.");
  return data.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row) ||
        !UUID.test(row.id || "") ||
        typeof row.title !== "string" || !row.title ||
        !ISSUE_STATUSES.includes(row.status) ||
        !(row.proof_url === null || typeof row.proof_url === "string") ||
        !(row.verification_note === null ||
          typeof row.verification_note === "string") ||
        !Number.isFinite(Date.parse(row.created_at)) ||
        !(row.verified_at === null ||
          Number.isFinite(Date.parse(row.verified_at))) ||
        (row.status === "verified" && !row.verified_at))
      throw new Error("The issue list contained an invalid record.");
    return {
      id: row.id, title: row.title, status: row.status,
      proofUrl: row.proof_url, verificationNote: row.verification_note,
      createdAt: row.created_at, verifiedAt: row.verified_at,
      // Only a verified issue exposes a clickable proof link, and only
      // through the same allowlist notification links use.
      proofDestination: row.status === "verified"
        ? safeNoticeDestination(row.proof_url) : null,
    };
  });
}

export async function listIssues(client) {
  const { data, error } = await client.rpc("ifund_issue_list");
  if (error) throw new Error("Issues could not be loaded.");
  return validateIssueRows(data);
}

export async function reportIssue(client, { title, detail } = {}) {
  const checked = validateIssueReport({ title, detail });
  if (!checked.ok) throw new Error(checked.error);
  const { data, error } = await client.rpc("ifund_issue_report", {
    p_title: checked.value.title,
    p_detail: checked.value.detail,
    p_proof_url: "/notifications",
  });
  if (error || !UUID.test(data || ""))
    throw new Error("The issue could not be reported. Nothing was recorded — please retry.");
  return data;
}

export async function transitionIssue(client, issue, input = {}) {
  if (!UUID.test(issue?.id || "")) throw new Error("Invalid issue.");
  const checked = validateIssueTransition({
    ...input, currentProofUrl: issue.proofUrl });
  if (!checked.ok) throw new Error(checked.error);
  const { data, error } = await client.rpc("ifund_issue_transition", {
    p_issue: issue.id,
    p_status: checked.value.status,
    p_proof_url: checked.value.proofUrl,
    p_verification_note: checked.value.note,
  });
  if (error || data !== checked.value.status)
    throw new Error("The status change was not confirmed by the server.");
  return data;
}
