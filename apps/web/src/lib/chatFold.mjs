// Chat text folding (owner directive 2026-12-17): long analysis and
// agent replies show a few words first with an expand control, instead
// of filling the phone screen. Short messages render whole.
export const FOLD_THRESHOLD = 360;
export const FOLD_PREVIEW_CHARS = 240;

export function foldChatText(text, threshold = FOLD_THRESHOLD) {
  const value = typeof text === "string" ? text : "";
  if (value.length <= threshold) return { folded: false, preview: value, full: value };
  const cut = value.slice(0, FOLD_PREVIEW_CHARS);
  const boundary = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"), cut.lastIndexOf(" "));
  const preview = (boundary > 80 ? cut.slice(0, boundary + 1) : cut).trimEnd() + "…";
  return { folded: true, preview, full: value };
}

export function isTrainingCommand(text) {
  return typeof text === "string" &&
    /^\s*(\/train|run training|train agents|start training)\s*$/i.test(text);
}
