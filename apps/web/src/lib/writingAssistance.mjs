// Honest labelling for campaign-writing results (audit 2026-12-20).
//
// The campaign-preview gateway returns two kinds of result:
//   { assistance: "assisted", ai_inference: true }  — real AI writing
//   { assistance: "outline",  ai_inference: false } — a free outline
//     built deterministically from the organizer's own words when AI
//     writing is not available for the account. No model ran.
// Whole-draft validation keeps `assistance` (and drops `ai_inference`);
// per-field validation keeps both. Either signal marking an outline
// wins, so an outline can never be presented as AI writing. A result
// with no outline signal is labelled AI, as before.

export const OUTLINE_DISCLOSURE =
  "Free outline — AI writing wasn't available for this draft. This organizes your own words; edit it freely before using it.";
export const AI_SUGGESTION_DISCLOSURE =
  "AI suggestion — review and edit it before using it. Nothing is applied until you choose it.";

export function isOutlineResult(result) {
  return result?.assistance === "outline" || result?.ai_inference === false;
}

export function writingDisclosure(result) {
  return isOutlineResult(result) ? OUTLINE_DISCLOSURE : AI_SUGGESTION_DISCLOSURE;
}
