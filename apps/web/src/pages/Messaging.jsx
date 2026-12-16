import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { MessageSquare, MessagesSquare } from "lucide-react";
import { useAuthSession } from "@/hooks/useAuthSession";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";
import AgentOperationsRoom from "@/components/agents/AgentOperationsRoom";
import MemberAgentChat from "@/components/agents/MemberAgentChat";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { agentFromParam } from "@/lib/agentsPage.mjs";

import { CHAT_AGENT_IDS } from "@/lib/agentRoster.mjs";

const AGENT_ORDER = CHAT_AGENT_IDS;

/**
 * Agent messaging, not user mail, CRM outreach, email, or social DMs.
 * Signed-in members get a full-size personal chat and AI analysis composer.
 * The separate Agent Operations Room mounts only after an admin RPC check.
 * API authentication and database RLS remain the actual access boundaries.
 */
export default function Messaging() {
  const {user,status} = useAuthSession();
  const [active,setActive] = useState("nexus");
  const adminStatus=useAdminAccess(user);
  // Sprint 6 (2026-11-25): per-agent "continue conversation" links arrive
  // as /messaging?agent=echo&campaign=<uuid>. The agent is validated, the
  // side conversation opens for that agent, and the campaign stays in the
  // URL so context is not lost when navigating back to the Agents page.
  const [params] = useSearchParams();
  const requestedAgent = agentFromParam(params.get("agent"));
  const requestedCampaign = params.get("campaign");
  useEffect(() => {
    if (requestedAgent) setActive(requestedAgent);
  }, [requestedAgent]);
  // Selecting a specialist changes the full-size chat composer. The floating
  // companion is independently available elsewhere, but must not cover this chat.
  function openAgent(agent) { setActive(agent); }
  return <main className="mx-auto max-w-5xl space-y-4 px-4 py-4 sm:px-6 sm:py-6">
    <header className="space-y-1">
      <div className="flex items-center gap-3">
        <span className="rounded-xl border border-cyan-500/30 bg-slate-950 p-2 text-cyan-300"><MessagesSquare size={20}/></span>
        <h1 className="text-2xl font-bold">Messaging</h1>
      </div>
      <p className="text-sm text-muted-foreground">
        Talk with your iFund agents. Advisory only — answers never authorize publishing,
        payments, account changes, or external messages.{" "}
        <Link to="/help" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 underline">Help</Link>
        {" · "}
        <Link to="/mail" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 underline">Mail</Link>
        {" · "}
        <Link to="/communications" className="inline-flex min-h-11 items-center font-semibold text-cyan-800 underline">ECHO Outreach</Link>
      </p>
    </header>

    <section aria-label="Message your agents">
      <h2 className="sr-only">Choose an agent</h2>
      <div className="flex flex-wrap gap-2">
        {AGENT_ORDER.map(id => {
          const agent=AGENT_IDENTITIES[id];
          return <button type="button" key={id}
            onClick={()=>openAgent(id)}
            aria-label={"Message "+agent.name+", "+agent.role}
            aria-pressed={active===id}
            title={agent.name+" — "+agent.role}
            className={"inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors hover:bg-cyan-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring "+
              (active===id?"border-cyan-500 bg-cyan-500/10 font-bold":"border-border bg-card font-medium")}>
            <AgentIdentityIcon identity={id} size={28}/>
            <span>{agent.name}</span>
          </button>;
        })}
      </div>
    </section>

    {status==="loading" ? <p role="status">Verifying your account…</p> :
      !user ? <section className="rounded-2xl border border-border bg-card p-5" aria-label="Sign in for AI chat">
        <h2 className="text-lg font-semibold">Sign in to chat with your AI team</h2>
        <p className="mt-2 text-sm text-muted-foreground">Free and subscribed members can ask questions and request personal AI analysis.</p>
        <Link to="/login?returnTo=%2Fmessaging" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-cyan-700 px-4 font-semibold text-white">Sign in</Link>
      </section> :
      <MemberAgentChat key={user.id} user={user} agent={active}/>}
    {user && adminStatus==="admin" && <details className="rounded-2xl border border-slate-600/50 bg-card p-4">
      <summary className="min-h-11 cursor-pointer text-base font-semibold">Private administrator operations room</summary>
      <p className="my-3 text-sm text-muted-foreground">Administrative agent discussions are separate from member AI conversations.</p>
      <AgentOperationsRoom key={user.id} user={user}/>
    </details>}
    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
      <MessageSquare className="size-4 text-cyan-800"/>
      <Link to={active ? `/agents?agent=${encodeURIComponent(active)}${requestedCampaign ? `&campaign=${encodeURIComponent(requestedCampaign)}` : ""}` : "/agents"} className="inline-flex min-h-11 items-center text-sm font-medium text-cyan-800 underline">Explore agent tools and specialties</Link>
    </div>
  </main>;
}
