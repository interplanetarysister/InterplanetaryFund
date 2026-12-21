import React from "react";
import { Link } from "react-router-dom";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";
import { agentDisplayName } from "@/lib/agentRoster.mjs";

/**
 * Chief-of-staff dispatch card. Phase 1: ZENITH executes SAFE + SCOPED
 * specialist draft/save work itself, so a completed card is a verified
 * receipt ("STORY drafted this, ZENITH verified it") linking to the saved
 * work. A prepared card is still only a request the member launches, and
 * a needs-input card names the one step waiting on the member. The card
 * never upgrades a status the server did not verify.
 */
export default function AgentDispatchCard({ dispatch, onDark = false }) {
  // onDark (always-dark AgentSidePanel): explicit slate text instead of
  // theme tokens, which resolve light and vanish on the dark panel.
  const heading = "text-sm font-semibold" + (onDark ? " text-slate-100" : "");
  const body = "mt-1 text-sm " + (onDark ? "text-slate-300" : "text-muted-foreground");
  if (!dispatch || dispatch.kind !== "chief_of_staff_dispatch" || !dispatch.workspace_path)
    return null;
  const identity = AGENT_IDENTITIES[dispatch.specialist];
  const name = identity?.name || agentDisplayName(dispatch.specialist);
  if (dispatch.status === "completed" && dispatch.receipt_path) {
    return (
      <div className="mt-2 rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-3">
        <div className="flex items-center gap-2">
          <AgentIdentityIcon identity={dispatch.specialist} size={28} />
          <p className={heading}>
            Done by {name} — {dispatch.deliverable || dispatch.tool}
          </p>
        </div>
        <p className={body}>
          {name} drafted and saved this; ZENITH verified the save.
          {dispatch.checkpoint ? ` ${dispatch.checkpoint}` : ""}
        </p>
        <Link
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-emerald-400 px-4 font-semibold text-slate-950"
          to={dispatch.receipt_path}
        >
          Open saved work
        </Link>
      </div>
    );
  }
  if (dispatch.status === "needs_input") {
    return (
      <div className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/5 p-3">
        <div className="flex items-center gap-2">
          <AgentIdentityIcon identity={dispatch.specialist} size={28} />
          <p className={heading}>Waiting on you — {dispatch.tool}</p>
        </div>
        <p className={body}>
          {dispatch.checkpoint || "One step needs you before this can finish."}{" "}
          Nothing has been sent or published.
        </p>
        <Link
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-amber-300 px-4 font-semibold text-slate-950"
          to={dispatch.workspace_path}
        >
          Open {name} workspace
        </Link>
      </div>
    );
  }
  if (dispatch.status !== "prepared") return null;
  return (
    <div className="mt-2 rounded-xl border border-cyan-300/30 bg-cyan-300/5 p-3">
      <div className="flex items-center gap-2">
        <AgentIdentityIcon identity={dispatch.specialist} size={28} />
        <p className={heading}>Prepared for {name} — {dispatch.tool}</p>
      </div>
      <p className={body}>
        ZENITH saved your request{dispatch.context_saved ? " to your team context" : ""}. Launch it in {name}&rsquo;s workspace when you&rsquo;re ready — nothing has been sent or published.
      </p>
      <Link
        className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-cyan-400 px-4 font-semibold text-slate-950"
        to={dispatch.workspace_path}
      >
        Launch with {name}
      </Link>
    </div>
  );
}
