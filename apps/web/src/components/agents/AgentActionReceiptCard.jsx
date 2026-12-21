import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AgentPlanCard from "@/components/agents/AgentPlanCard";
import { authClient } from "@/api/auth";
import { rememberAgentAdvice } from "@/lib/agentAdviceHandoff.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Use/Apply for the plan card's real options (title/description choices
 * the server returned): opens the campaign editor with that exact text
 * through the existing advice handoff, where the member reviews and
 * applies it themselves. Nothing is changed, saved, or published by
 * tapping Use — the editor's own apply + save stay authoritative.
 */
function PlanOptionButtons({ action }) {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const groups = [
    ["Title", Array.isArray(action?.title_options) ? action.title_options : []],
    ["Description", Array.isArray(action?.summary_options) ? action.summary_options : []],
  ].filter(([, options]) => options.length > 0);
  if (!groups.length) return null;

  async function useOption(label, text) {
    const key = label + ":" + text;
    if (busyKey) return;
    setBusyKey(key);
    setError("");
    try {
      const { data, error: userError } = await authClient().auth.getUser();
      const user = data?.user;
      if (userError || !user?.id || user.is_anonymous === true)
        throw new Error("Sign in to the same account to use this option.");
      const campaignId = UUID.test(action?.campaign_id || "") ? action.campaign_id : null;
      const handoff = rememberAgentAdvice(sessionStorage, {
        ownerId: user.id,
        agent: "nexus",
        answer: label + ": " + text,
        campaignId,
      });
      navigate(handoff.target);
    } catch (cause) {
      setError(cause?.message || "The campaign editor could not open. Copy the option text instead.");
    } finally {
      setBusyKey("");
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {groups.map(([label, options]) => (
        <div key={label} className="space-y-1">
          <p className="text-sm font-semibold">Use a {label.toLowerCase()} in the editor</p>
          {options.map((option) => (
            <div key={option} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-sm">{option}</span>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => useOption(label, option)}
                className="min-h-11 rounded-lg border border-cyan-300/40 px-3 text-sm font-semibold disabled:opacity-60"
              >
                {busyKey === label + ":" + option ? "Opening…" : "Use in editor"}
              </button>
            </div>
          ))}
        </div>
      ))}
      <p className="text-xs opacity-80">
        Opens the editor with the text ready to review — nothing changes
        until you apply and save there.
      </p>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    </div>
  );
}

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
  if (action?.kind === "queue_external_publish") {
    return (
      <div className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/5 p-3">
        <p className="text-sm font-semibold">
          External post queued for your approval{action.platform ? ` · ${action.platform.replace(/_/g, " ")}` : ""}
        </p>
        <p className="mt-1 text-sm opacity-85">
          Nothing has been posted. Review the exact text and approve it yourself
          {action.review_status ? ` (status: ${action.review_status.replace(/_/g, " ")})` : ""}.
        </p>
        <Link
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-amber-300 px-4 font-semibold text-slate-950"
          to="/connections"
        >
          Review in Connections
        </Link>
        <AgentPlanCard action={action} />
        <PlanOptionButtons action={action} />
      </div>
    );
  }
  const path = action?.campaign_path;
  if (!action || typeof path !== "string" ||
      !/^\/(workspace\/campaign|campaign)\/[A-Za-z0-9-]+$/.test(path)) {
    // No campaign was created yet (for example the goal/plan checklist
    // is waiting on the member's input): give the plan a launch link
    // into the campaign editor instead of a dead end, when a real plan
    // or options exist to launch from.
    const hasPlan = Array.isArray(action?.checklist?.steps) &&
      action.checklist.steps.length > 0;
    if (!hasPlan && !action?.title_options?.length && !action?.summary_options?.length)
      return <AgentPlanCard action={action} />;
    return (
      <div className="mt-2 rounded-xl border border-cyan-300/25 bg-cyan-300/5 p-3">
        <AgentPlanCard action={action} />
        <PlanOptionButtons action={action} />
        <Link
          className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950"
          to="/create?manual=1"
        >
          Launch this goal in the campaign editor
        </Link>
        <p className="mt-1 text-xs opacity-80">
          No campaign exists yet — this opens the editor so you can start
          it with the plan above. Nothing is created or published for you.
        </p>
      </div>
    );
  }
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
      <AgentPlanCard action={action} />
      <PlanOptionButtons action={action} />
    </div>
  );
}
