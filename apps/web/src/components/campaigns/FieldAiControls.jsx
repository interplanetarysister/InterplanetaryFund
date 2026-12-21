import { useState } from "react";
import { STORY_ADJUST_ACTIONS, STORY_FIELDS } from "../../lib/storyFieldAdjust.mjs";
import { isOutlineResult, writingDisclosure } from "../../lib/writingAssistance.mjs";

// Per-field AI controls for one campaign field (title, short description or
// story) in the campaign creator. One shared path for every action:
// onGenerate(action) runs the parent's requestFieldAdjust call, so
// button-generated text goes through the same content rules, nonprofit
// descriptor rule and allowance as the whole-draft button. The current
// text is never silently overwritten: a result is a proposal the owner
// reviews and either applies or discards. When the gateway returns the
// free outline instead of AI writing (assistance "outline" /
// ai_inference false), the proposal is labelled as an outline — never
// as an AI suggestion.
const buttonClass =
  "ifund-interactive min-h-12 rounded-xl border border-white/25 px-4 text-sm font-semibold text-white transition hover:bg-white/10 disabled:opacity-50";
const primaryClass =
  "ifund-interactive min-h-12 rounded-xl bg-cyan-300 px-5 font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:opacity-50";

export default function FieldAiControls({
  field,
  value,
  label,
  disabled = false,
  onGenerate,
  onApply,
}) {
  const [busyAction, setBusyAction] = useState(null);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState(null);
  const hasText = typeof value === "string" && value.trim().length > 0;
  const busy = busyAction !== null;
  // Empty field: only a fresh generation makes sense. Filled field: the
  // full adjust set — regenerate plus the four slight edits.
  const actions = hasText
    ? STORY_ADJUST_ACTIONS
    : STORY_ADJUST_ACTIONS.filter((action) => action.id === "regenerate");

  async function run(actionId) {
    if (busy || disabled) return;
    setBusyAction(actionId);
    setError("");
    setProposal(null);
    try {
      const result = await onGenerate(actionId);
      const text = typeof result?.text === "string" ? result.text.trim() : "";
      if (!text) throw new Error("The writing assistant returned an empty suggestion.");
      setProposal({
        action: actionId,
        text,
        assistance: result?.assistance,
        ai_inference: result?.ai_inference,
      });
    } catch (err) {
      setError(err?.message || "Could not prepare your suggestion. Your text is unchanged.");
    } finally {
      setBusyAction(null);
    }
  }

  function applyProposal() {
    if (!proposal) return;
    onApply(proposal.text);
    setProposal(null);
  }

  const fieldLabel = label || STORY_FIELDS[field]?.label || "Field";
  return (
    <div aria-label={`${fieldLabel} AI tools`} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={action.id === "regenerate" && !hasText ? primaryClass : buttonClass}
            disabled={disabled || busy}
            onClick={() => run(action.id)}
          >
            {busyAction === action.id
              ? "Preparing…"
              : action.id === "regenerate" && !hasText
                ? "Generate with AI"
                : action.label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-amber-200">
          {error}
        </p>
      )}
      {proposal && (
        <div className="rounded-2xl border border-cyan-300/25 bg-white/[.06] p-3">
          <p className="text-xs font-semibold uppercase tracking-[.15em] text-cyan-200">
            {isOutlineResult(proposal)
              ? `Free outline ${fieldLabel.toLowerCase()}`
              : `Suggested ${fieldLabel.toLowerCase()}`}
          </p>
          <p className="mt-2 text-xs text-amber-200">{writingDisclosure(proposal)}</p>
          <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-sm">
            {proposal.text}
          </p>
          <p className="mt-2 text-xs text-slate-300">
            Your current text stays as it is until you choose to use this version.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={primaryClass} onClick={applyProposal}>
              Use this version
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={() => setProposal(null)}
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
