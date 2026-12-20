import React from "react";

// Plan card built only from data the server actually returned: the
// persisted campaign checklist (steps with real statuses), the
// needs_input list, and the receipt title/status as the target.
// Next actions are exactly the needs_input items and unfinished
// steps — nothing is invented, and no step is shown done unless the
// server said so.
export default function AgentPlanCard({ action }) {
  const steps = Array.isArray(action?.checklist?.steps) ? action.checklist.steps : [];
  if (!steps.length) return null;
  const doneCount = steps.filter((s) => s.status === "done").length;
  const needsInput = Array.isArray(action.checklist.needs_input) ? action.checklist.needs_input : [];
  const nextActions = [
    ...needsInput.map((item) => `Your input needed: ${item}`),
    ...steps
      .filter((s) => s.status !== "done" && s.status !== "needs_input")
      .map((s) => `${s.label}${s.status === "deferred" ? " (deferred)" : ""}`),
  ];
  return (
    <section aria-label="Plan" className="mt-2 rounded-xl border border-cyan-300/25 bg-cyan-300/5 p-3">
      <p className="text-sm font-semibold">
        Plan{action.title ? ` · “${action.title}”` : ""}
        {action.status ? ` · ${action.status}` : ""}
      </p>
      <p className="mt-1 text-sm opacity-85">
        Checklist · {doneCount}/{steps.length} done
        {action.checklist.draft_ready ? " · draft ready for your review" : ""}
      </p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar"
        aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount}
        aria-label={`Checklist progress ${doneCount} of ${steps.length} done`}>
        <div className="ifund-progress-fill h-full bg-cyan-300"
          style={{ width: `${steps.length ? Math.round((doneCount / steps.length) * 100) : 0}%` }} />
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {steps.map((s) => (
          <li key={s.id}>
            <span aria-hidden="true">{s.status === "done" ? "✓" : s.status === "needs_input" ? "?" : s.status === "deferred" ? "◐" : "✕"}</span>{" "}
            {s.label}
            <span className="sr-only"> — {s.status.replace(/_/g, " ")}</span>
            {s.detail ? <span className="opacity-75"> — {s.detail}</span> : null}
          </li>
        ))}
      </ul>
      {nextActions.length > 0 && (
        <>
          <p className="mt-2 text-sm font-semibold">Next actions</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {nextActions.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </>
      )}
      {Array.isArray(action.title_options) && action.title_options.length > 0 && (
        <p className="mt-2 text-sm"><strong>Title choices:</strong> {action.title_options.join(" · ")}</p>
      )}
      {Array.isArray(action.summary_options) && action.summary_options.length > 0 && (
        <p className="mt-1 text-sm"><strong>Description choices:</strong> {action.summary_options.join(" · ")}</p>
      )}
    </section>
  );
}
