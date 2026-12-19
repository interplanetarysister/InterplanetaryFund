import React from "react";
import { campaignActionSpecialistLabel } from "../../lib/nexusCampaignSpecialists.mjs";
import { Link } from "react-router-dom";

/**
 * Receipt card for an action an agent actually performed on the member's
 * own campaign. The server receipt carries the canonical campaign link;
 * without it a created draft left the member hunting for it. Only the
 * owner-workspace and public campaign paths are ever linked.
 */
export default function AgentActionReceiptCard({ action, mcp }) {
  if (mcp) {
    const labels={
      campaign_create:"Campaign draft created", campaign_add_grant:"Grant saved",
      campaign_update_grant:"Grant updated",campaign_record_funding:"Reported funding recorded",
      campaign_outreach_opt_in:"Outreach preference saved",campaign_list_grants:"Tracked grants read",campaign_status:"Campaign status read",
      campaign_story_draft:"Story outline prepared",campaign_recommendations:"Recommendations prepared",
      campaign_implementation_plan:"Plan prepared",campaign_funding_search_queries:"Search suggestions prepared",
      campaign_promo_draft:"Promotion preview prepared",manageAgentContentDraft:"Content saved for review",
      getVerifiedIFundIntegrationContext:"Publishing records read",listConnections:"Saved connections reviewed",requestManagedConnectionAction:"Connection help request saved"
    };
    const success=mcp.status==="receipt_verified"||mcp.status==="read_verified";
    const specialist=success?campaignActionSpecialistLabel(mcp.tool,mcp.specialist):null;
    const label=success?labels[mcp.tool]:mcp.status==="not_authorized"?"Tool not authorized":"Completion not confirmed";
    if (label) return (
      <div className="mt-2 min-w-0 rounded-xl border border-border bg-card p-3 text-card-foreground" aria-label="Agent action result">
        <p className="text-sm font-semibold break-words">{label}</p>
        {specialist&&<p className="mt-1 text-xs text-muted-foreground">Verified by {specialist}{mcp.specialist!=="chief_of_staff"?" through NEXUS":""}</p>}
        {!success && <p className="mt-1 text-sm">Review your saved work before trying again. No completion is confirmed.</p>}
        {mcp.funding_id && <p className="mt-1 text-sm">USD {(mcp.amount_cents/100).toFixed(2)} · owner-reported, not a processed payment</p>}
        {mcp.grant_id && <p className="mt-1 text-sm">{mcp.grant_status} · revision {mcp.revision} · owner-reported</p>}
        {mcp.tool==="campaign_outreach_opt_in" && success && <p className="mt-1 text-sm">Preference only; no external activity authorized.</p>}
        {(mcp.tool==="listConnections"||mcp.tool==="requestManagedConnectionAction") && <Link className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold" to="/connections">Review Connections</Link>}
        {mcp.campaign_id && <Link className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold" to={"/workspace/campaign/"+mcp.campaign_id}>Open campaign workspace</Link>}
        {typeof action?.receipt_path==="string" && /^\/agents\?saved=[A-Za-z0-9-]+#saved-work$/.test(action.receipt_path) && <Link className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold" to={action.receipt_path}>Open private saved work</Link>}
      </div>
    );
  }
  // Saved document draft: link straight to the saved entry, and say
  // plainly that it is private and unpublished.
  if (action?.published === false &&
      typeof action.receipt_path === "string" &&
      /^\/agents\?saved=[A-Za-z0-9-]+#saved-work$/.test(action.receipt_path)) {
    return (
      <div className="mt-2 rounded-xl border border-emerald-300/30 bg-emerald-300/5 p-3">
        <p className="text-sm font-semibold">Saved work · private, not published</p>
        <Link
          className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-emerald-400 px-4 font-semibold text-slate-950"
          to={action.receipt_path}
        >
          Open your saved work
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
