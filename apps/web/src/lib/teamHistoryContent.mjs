// Display shaping for shared team-history entries.
//
// Some agent replies were recorded as structured JSON payloads (STORY
// drafts: {"titles":[…],"summaries":[…],"story":"…","image_prompt":"…"},
// specialist receipts: {"summary":"…"}). History surfaces must show the
// clean prose, never the raw JSON — including rows recorded before the
// writers switched to readable text. Plain-text entries pass through
// unchanged; only a JSON object carrying known copy fields is reshaped.

// Same artifact markers as worker/agents/story.js cleanGeneratedText: a
// stored story field can still carry the hosted model's raw structured
// tail ("…','image_prompt':'…'}<junk>") from before that repair.
import { agentDisplayName } from "./agentRoster.mjs";

const GENERATED_TEXT_ARTIFACTS = [
  /['"]\s*,\s*['"](?:image_prompt|titles|summaries|story|section|field|text)['"]\s*:/,
  /\{\s*['"](?:titles|summaries|story|image_prompt|section)['"]\s*:/,
  /\b\w*HeaderCode\w*\b/,
  /Here is the reformatted JSON/i,
  /```/,
];

export function cleanHistoryText(value) {
  if (typeof value !== "string") return "";
  let cut = value.length;
  for (const marker of GENERATED_TEXT_ARTIFACTS) {
    const at = value.search(marker);
    if (at !== -1 && at < cut) cut = at;
  }
  if (cut === value.length) return value.trim();
  return value.slice(0, cut).replace(/[\s'"`,}]+$/, "").trim();
}

function textList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(cleanHistoryText).filter(hasMeaningfulText);
}

// A cleaned field can survive as punctuation only ("," / "...") when the
// stored value was artifact-eaten. Such a value must never render as a
// dangling labeled line ("Suggested visual direction: ,").
export function hasMeaningfulText(value) {
  return typeof value === "string" && /[\p{L}\p{N}]/u.test(value);
}

function dispatchHistoryText(dispatch) {
  if (!dispatch || typeof dispatch !== "object" || Array.isArray(dispatch))
    return null;
  if (dispatch.kind !== "chief_of_staff_dispatch") return null;
  const specialist =
    typeof dispatch.specialist === "string" ? dispatch.specialist.trim() : "";
  const tool = typeof dispatch.tool === "string" ? dispatch.tool.trim() : "";
  const brief = cleanHistoryText(dispatch.brief);
  const workspacePath =
    typeof dispatch.workspace_path === "string"
      ? dispatch.workspace_path.trim()
      : "";
  if (!specialist && !tool && !brief) return null;
  const name = specialist ? agentDisplayName(specialist) : "a specialist";
  if (dispatch.status === "completed") {
    const deliverable = typeof dispatch.deliverable === "string"
      ? dispatch.deliverable.trim() : "";
    const draftText = cleanHistoryText(dispatch.result?.draft_text);
    const receiptPath = typeof dispatch.receipt_path === "string"
      ? dispatch.receipt_path.trim() : "";
    const parts = [`Done by ${name}${deliverable ? ` — ${deliverable}` : ""}`];
    if (hasMeaningfulText(draftText)) parts.push(draftText);
    if (typeof dispatch.checkpoint === "string" && dispatch.checkpoint.trim())
      parts.push(dispatch.checkpoint.trim());
    if (receiptPath.startsWith("/")) parts.push(`Saved work: ${receiptPath}`);
    return parts.join("\n\n");
  }
  const parts = [`Prepared for ${name}${tool ? ` — ${tool}` : ""}`];
  if (brief) parts.push(`Brief: ${brief}`);
  if (dispatch.status === "prepared") {
    parts.push(
      "Prepared request — launch it in the specialist workspace when you're ready; nothing has been sent or published.",
    );
  } else if (dispatch.status === "needs_input") {
    parts.push(
      typeof dispatch.checkpoint === "string" && dispatch.checkpoint.trim()
        ? dispatch.checkpoint.trim()
        : "One step needs you before this can finish; nothing has been sent or published.",
    );
  } else if (typeof dispatch.status === "string" && dispatch.status.trim()) {
    parts.push(`Status: ${dispatch.status.trim()}`);
  }
  if (workspacePath) parts.push(`Workspace: ${workspacePath}`);
  return parts.join("\n\n");
}

function goalKnowledgeHistoryText(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return null;
  if (plan.kind !== "goal_knowledge_refinement") return null;
  const label =
    typeof plan.label === "string" && plan.label.trim()
      ? plan.label.trim()
      : "Refine Knowledge About Your Goal";
  const questions = textList(plan.research_questions);
  if (!questions.length && plan.status !== "prepared") return null;
  const parts = [label];
  if (plan.status === "prepared")
    parts.push("Prepared research plan — nothing has been sent or published.");
  if (questions.length)
    parts.push(
      "Research questions:\n" + questions.map((q) => `• ${q}`).join("\n"),
    );
  return parts.join("\n\n");
}

/**
 * Compose readable history text from a structured agent payload, or return
 * null when the payload carries no recognized copy fields.
 */
export function structuredHistoryText(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return null;
  const dispatch = dispatchHistoryText(
    payload.chief_of_staff_dispatch ?? payload,
  );
  if (dispatch) return dispatch;
  const goalKnowledge = goalKnowledgeHistoryText(
    payload.goal_knowledge_refinement ?? payload,
  );
  if (goalKnowledge) return goalKnowledge;
  const titles = textList(payload.titles);
  const summaries = textList(payload.summaries);
  const story = cleanHistoryText(payload.story);
  const section = cleanHistoryText(payload.section);
  const fieldText = cleanHistoryText(payload.text);
  const answer = cleanHistoryText(payload.answer);
  const summary = cleanHistoryText(payload.summary);
  const imagePrompt = cleanHistoryText(payload.image_prompt);
  if (
    !titles.length && !summaries.length && !story && !section &&
    !fieldText && !answer && !summary
  )
    return null;
  const parts = [];
  if (titles.length)
    parts.push("Suggested titles:\n" + titles.map((t) => `• ${t}`).join("\n"));
  if (summaries.length)
    parts.push(
      "Suggested summaries:\n" + summaries.map((s) => `• ${s}`).join("\n"),
    );
  const prose = story || section || fieldText || answer || summary;
  if (prose) parts.push(prose);
  if (hasMeaningfulText(imagePrompt))
    parts.push(`Suggested visual direction: ${imagePrompt}`);
  return parts.join("\n\n");
}

/**
 * What a history surface should render for one recorded entry. Structured
 * JSON payloads become clean prose; everything else is shown as recorded.
 */
export function displayTeamHistoryContent(content) {
  if (typeof content !== "string") return "";
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return content;
  // Callers render agent entries only. A structured record we cannot
  // reshape (unknown shape, or truncated JSON like the Nov 30 row) must
  // never surface as raw JSON in member history (audit 2026-12-14).
  const structuredRecord =
    "A structured agent record was saved here. Ask the team again and the reply will be recorded in readable form.";
  if (!/^\{\s*"/.test(trimmed)) return content;
  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return structuredRecord;
  }
  return structuredHistoryText(payload) ?? structuredRecord;
}
