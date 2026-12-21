// Authorized Apply for one grounded-analysis recommendation.
//
// Backend contract (2026-12-18): worker/agents/groundedAnalysisTool.mjs
// exports applyAnalysisRecommendation({api, campaignId, field, value}) —
// owner+draft compare-and-set, verified returned row, fields limited to
// title (<=120), summary (<=600), story (>=1000, <=15000) and goal_amount
// (0 < amount <= 1,000,000). No dedicated HTTP route exposes it; the
// existing agent-actions endpoint POST /api/agents/team/question executes
// it as action kind "apply_analysis_recommendation" parsed from the
// question text (campaign UUID + field + quoted value, value <=600 chars,
// strict body-key allowlist). So for title/summary/goal values that parse
// unambiguously, the UI sends exactly that documented question form:
//
//   { request_id, agent: "nexus", campaign_id,
//     question: 'Apply the analysis recommendation for campaign <uuid>:
//                set the summary to "<value>"' }
//
// Story values (>=1000 chars) and values the text parser could misread
// (embedded quotes/newlines, field-hijack words) cannot travel that route
// safely, so they are sent as a structured action instead —
//   action: { kind: "apply_analysis_recommendation", campaign_id, field, value }
// — which the team/question endpoint allowlists and dispatches to the
// same owner+draft compare-and-set apply (landed 2026-12-18:
// validateStructuredApplyAction in worker/agents/teamQuestion.js).
// Failures still surface honestly (never an authored substitute, never
// a false "saved").
//
// Success is claimed ONLY on a verified receipt:
// { action: { kind, applied: true, verified: true, campaign_id, field } }.
// Anything else — including a plain chat answer — is an error.

export const GROUNDED_APPLY_KIND = "apply_analysis_recommendation";
export const GROUNDED_APPLY_ENDPOINT = "/api/agents/team/question";

const TEXT_LIMITS = Object.freeze({ title: 120, summary: 600, story: 15000 });

/**
 * A recommendation is applyable only with a concrete suggested value the
 * backend apply function would accept unchanged (no silent truncation).
 */
export function applyableRecommendation(finding) {
  const field = finding?.applyField;
  const value = finding?.suggestedValue;
  if (field in TEXT_LIMITS) {
    if (typeof value !== "string" || !value.trim()) return null;
    if (value.trim().length > TEXT_LIMITS[field]) return null;
    if (field === "story" && value.trim().length < 1000) return null;
    return { field, value: value.trim() };
  }
  if (field === "goal_amount") {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return null;
    return { field, value: amount };
  }
  return null;
}

// The question-text form the existing endpoint parses, or null when the
// value could be misread (the parser picks the field by keyword order
// goal > title > summary > story and caps quoted values at 600 chars).
export function groundedApplyQuestion({ campaignId, field, value }) {
  if (field === "goal_amount")
    return "Apply the analysis recommendation for campaign " + campaignId +
      ": set the goal to $" + Number(value) + ".";
  if (field !== "title" && field !== "summary") return null;
  if (typeof value !== "string" || value.length > 600 || /["\u201c\u201d\n\r]/.test(value)) return null;
  if (/\b(goal|target)\b/i.test(value) && /\$\s?[0-9]/.test(value)) return null;
  if (field === "summary" && /\b(title|rename)\b/i.test(value)) return null;
  return "Apply the analysis recommendation for campaign " + campaignId +
    ": set the " + field + ' to "' + value + '"';
}

export async function applyGroundedRecommendation(client, { ownerId, campaignId, field, value, fetcher = fetch } = {}) {
  const applyable = applyableRecommendation({ applyField: field, suggestedValue: value });
  if (!applyable || !ownerId || !campaignId)
    throw Error("This recommendation has no concrete value to apply.");
  const current = await client.auth.getUser();
  if (current.error || current.data?.user?.id !== ownerId)
    throw Error("Your account changed. Please sign in again.");
  const session = await client.auth.getSession();
  if (session.error || session.data?.session?.user?.id !== ownerId || !session.data.session.access_token)
    throw Error("Your session could not be confirmed.");
  const response = await fetcher(GROUNDED_APPLY_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.data.session.access_token,
    },
    body: JSON.stringify((() => {
      const question = groundedApplyQuestion({ campaignId, field: applyable.field, value: applyable.value });
      const base = { request_id: crypto.randomUUID(), agent: "nexus", campaign_id: campaignId };
      return question
        ? { ...base, question }
        : { ...base, question: "Apply the analysis recommendation to my campaign.",
            action: { kind: GROUNDED_APPLY_KIND, campaign_id: campaignId, field: applyable.field, value: applyable.value } };
    })()),
  });
  const result = await response.json().catch(() => null);
  const again = await client.auth.getUser();
  if (again.error || again.data?.user?.id !== ownerId)
    throw Error("Your account changed. Discarded the previous response.");
  if (!response.ok)
    throw Error(typeof result?.error === "string" && result.error
      ? result.error.slice(0, 350)
      : "The change could not be applied. Nothing was saved.");
  const receipt = result?.action && typeof result.action === "object" ? result.action : result;
  if (!receipt || receipt.applied !== true || receipt.verified !== true ||
      (receipt.kind !== undefined && receipt.kind !== GROUNDED_APPLY_KIND) ||
      (receipt.campaign_id !== undefined && receipt.campaign_id !== campaignId) ||
      (receipt.field !== undefined && receipt.field !== applyable.field))
    throw Error("The save could not be verified, so it is not counted as applied. Open the field to check or edit it yourself.");
  return { applied: true, verified: true, campaignId, field: applyable.field };
}
