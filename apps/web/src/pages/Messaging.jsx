
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageSquare, MessagesSquare } from "lucide-react";
import { useAuthSession } from "@/hooks/useAuthSession";
import AgentOperationsRoom from "@/components/agents/AgentOperationsRoom";
import MemberAgentChat from "@/components/agents/MemberAgentChat";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { agentFromParam } from "@/lib/agentsPage.mjs";
import { validCampaignSelection } from "@/lib/agentFeatureRoutes.mjs";

/**
 * Single-agent messaging (owner directive 2026-12-15): members chat with
 * ZENITH only. Specialists are the functioning team behind ZENITH, shown in
 * the roster and named in receipts — there is no agent picker and no
 * forced selection. Specialist workspaces stay reachable as optional
 * shortcuts. Not user mail, CRM outreach, email, or social DMs. The
 * separate Agent Operations Room mounts only after an admin RPC check.
 * API authentication and database RLS remain the actual access boundaries.
 */
export default function Messaging() {
  const {user,status} = useAuthSession();
  const adminStatus=useAdminAccess(user);
  // Legacy per-agent links (/messaging?agent=echo&campaign=<uuid>) still
  // land in the single ZENITH chat; the campaign stays in the URL so
  // context is not lost, and the named specialist remains reachable as an
  // optional workspace from the roster/footer.
  // Folded by default, but the chat mounts only on first open (and
  // stays mounted after): mounting inside a closed <details> made
  // bottom-start depend on hidden-box metrics and a reveal race —
  // the inline chat opened at the oldest message and the "↓ New"
  // pill never appeared (2026-12-17 acceptance, round 2). Mounting
  // with real layout makes history load + bottom-start deterministic.
  const [chatOpened, setChatOpened] = useState(false);
  const [opsOpened, setOpsOpened] = useState(false);
  const [params] = useSearchParams();
  const requestedAgent = agentFromParam(params.get("agent"));
  const requestedCampaign = validCampaignSelection(params.get("campaign"));
  return <main className="mx-auto max-w-5xl space-y-3 px-3 py-3 sm:space-y-4 sm:px-6 sm:py-6">
    <header className="space-y-1">
      <div className="flex items-center gap-3">
        <span className="rounded-xl border border-cyan-500/30 bg-slate-950 p-2 text-cyan-300"><MessagesSquare size={20}/></span>
        <h1 className="text-2xl font-bold">Messaging</h1>
      </div>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card px-4 py-2">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">How Messaging works</summary>
        <p className="pb-2 text-sm text-muted-foreground">
          Chat with ZENITH, your single IFund agent. Drafts and saves are finished here with a receipt;
          publishing, payments, account changes, and external messages always stop for your go-ahead.{" "}
          <Link to="/help" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 dark:text-cyan-300 underline">Help</Link>
          {" · "}
          <Link to="/mail" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 dark:text-cyan-300 underline">Mail</Link>
          {" · "}
          <Link to="/communications" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 dark:text-cyan-300 underline">RESONANCE Outreach</Link>
        </p>
      </details>
    </header>

    {status==="loading" ? <p role="status">Verifying your account…</p> :
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"
        onToggle={event => { if (event.currentTarget.open) setChatOpened(true); }}>
        <summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-lg font-semibold">1. Open chat with ZENITH</h2></summary>
        <div className="mt-3">
      {!user ? <section className="rounded-2xl border border-border bg-card p-5" aria-label="Sign in for AI chat">
        <h2 className="text-lg font-semibold">Sign in to chat with ZENITH</h2>
        <p className="mt-2 text-sm text-muted-foreground">Free and subscribed members can ask questions, request analysis, and get drafts saved by the specialist team behind ZENITH.</p>
        <Link to="/login?returnTo=%2Fmessaging" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-cyan-700 px-4 font-semibold text-white">Sign in</Link>
      </section> :
      chatOpened && <MemberAgentChat key={user.id} user={user} agent="nexus" campaignId={requestedCampaign}/>}
        </div>
      </details>}
    {user && adminStatus==="admin" && <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"
      onToggle={event => { if (event.currentTarget.open) setOpsOpened(true); }}>
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold">2. Private administrator operations room</summary>
      <p className="my-3 text-sm text-muted-foreground">Administrative agent discussions are separate from member AI conversations.</p>
      {opsOpened && <AgentOperationsRoom key={user.id} user={user}/>}
    </details>}
    <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4">
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold">{user && adminStatus==="admin" ? "3" : "2"}. Optional specialist workspaces</summary>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <MessageSquare className="size-4 text-cyan-800 dark:text-cyan-300"/>
        <Link to={`/agents?agent=${encodeURIComponent(requestedAgent || "nexus")}${requestedCampaign ? `&campaign=${encodeURIComponent(requestedCampaign)}` : ""}`} className="inline-flex min-h-11 items-center text-sm font-medium text-cyan-800 dark:text-cyan-300 underline">Explore optional specialist workspaces</Link>
      </div>
    </details>
  </main>;
}
