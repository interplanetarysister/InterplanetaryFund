import React from "react";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "./AgentIdentityIcon";

/**
 * Only render backend-confirmed specialist invocations. No fabricated tool
 * activity. Collapsed by default (owner directive 2026-12-13): the answer
 * itself is capped at 2 visible paragraphs, so this specialist/team-help
 * detail sits behind a one-line toggle instead of adding paragraphs on top.
 */
export default function AgentConsultationTrail({ consultations=[] }){
  const confirmed=(Array.isArray(consultations)?consultations:[])
    .filter(call=>AGENT_IDENTITIES[call.agent] &&
      call.status==="completed" && call.kind==="advisory_analysis");
  if(confirmed.length===0) return null;
  return <details aria-label="How the team helped" className="mt-3 rounded-xl border border-slate-600/50 bg-slate-950/40 px-3">
    <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-sm font-semibold">
      <AgentIdentityIcon identity="nexus" size={24}/>
      How the team helped · {confirmed.length===1
        ? "1 specialist consulted"
        : confirmed.length+" specialists consulted"}
    </summary>
    <div className="space-y-3 pb-3">
      <p className="text-sm text-slate-300">ZENITH asked these specialists. Read-only suggestions — nothing was sent or changed.</p>
      {confirmed.map((call,index)=>{
        const identity=AGENT_IDENTITIES[call.agent];
        if(!identity || call.status!=="completed" || call.kind!=="advisory_analysis") return null;
        return <div className="flex items-start gap-3 rounded-lg border border-slate-600/30 p-3" key={call.agent+":"+index}>
          <AgentIdentityIcon identity={call.agent} size={34}/>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{identity.name} <span className="font-normal text-slate-300">· {identity.role} · Read-only suggestion</span></p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{call.summary}</p>
          </div>
        </div>;
      })}
    </div>
  </details>;
}
