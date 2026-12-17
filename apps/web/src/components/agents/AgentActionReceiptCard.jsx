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
    </div>
  );
}
