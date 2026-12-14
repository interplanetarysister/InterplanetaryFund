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
  return value.map(cleanHistoryText).filter(Boolean);
}

/**
 * Compose readable history text from a structured agent payload, or return
 * null when the payload carries no recognized copy fields.
 */
export function structuredHistoryText(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    return null;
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
  if (imagePrompt) parts.push(`Suggested visual direction: ${imagePrompt}`);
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
  let payload;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return content;
  }
  return structuredHistoryText(payload) ?? content;
}
