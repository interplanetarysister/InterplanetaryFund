import React from "react";
import { Link } from "react-router-dom";

/**
 * Receipt card for an action an agent actually performed on the member's
 * own campaign. The server receipt carries the canonical campaign link;
 * without it a created draft left the member hunting for it. Only the
 * owner-workspace and public campaign paths are ever linked.
 */
export default function AgentActionReceiptCard({ action }) {
  // Saved document draft: link straight to the saved entry, and say
  // plainly that it is private and unpublished.
  if (action?.kind === "save_document_draft" &&
      typeof action.receipt_path === "string" &&
      /^\/agents\?saved=[A-Za-z0-9-]+#saved-work$/.test(action.receipt_path)) {
    return (
      <div className="mt-2 rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-3">
        <p className="text-sm font-semibold">Document draft · private, not published</p>
        <Link
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-emerald-400 px-4 font-semibold text-slate-950"
          to={action.receipt_path}
        >
          Open your saved document
        </Link>
      </div>
    );
  }
  const path = action?.campaign_path;
  if (!action || typeof path !== "string" ||
      !/^\/(workspace\/campaign|campaign)\/[A-Za-z0-9-]+$/.test(path))
    return null;
  const published = path.startsWith("/campaign/");
  const steps = Array.isArray(action.checklist?.steps) ? action.checklist.steps : [];
  const doneCount = steps.filter((s) => s.status === "done").length;
  return (
    <div className="mt-2 rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-3">
      <p className="text-sm font-semibold">
        {action.title ? `“${action.title}”` : "Your campaign"}
        {action.status ? ` · ${action.status}` : ""}
      </p>
      <Link
        className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-emerald-400 px-4 font-semibold text-slate-950"
        to={path}
      >
        {published ? "Open your campaign" : "Open your draft campaign"}
      </Link>
      {steps.length > 0 && (
        <details className="mt-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">
            Campaign checklist · {doneCount}/{steps.length} done
            {action.checklist.needs_input?.length ? ` · needs your input: ${action.checklist.needs_input.join(", ")}` : ""}
          </summary>
          <ul className="mt-1 space-y-1 text-sm">
            {steps.map((s) => (
              <li key={s.id}>
                {s.status === "done" ? "✓" : s.status === "needs_input" ? "?" : s.status === "deferred" ? "◐" : "✕"}{" "}
                {s.label}{s.detail ? <span className="opacity-75"> — {s.detail}</span> : null}
              </li>
            ))}
          </ul>
          {Array.isArray(action.title_options) && action.title_options.length > 0 && (
            <p className="mt-2 text-sm"><strong>Title choices:</strong> {action.title_options.join(" · ")}</p>
          )}
          {Array.isArray(action.summary_options) && action.summary_options.length > 0 && (
            <p className="mt-1 text-sm"><strong>Description choices:</strong> {action.summary_options.join(" · ")}</p>
          )}
        </details>
      )}
    </div>
  );
}
