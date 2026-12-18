// Convert server-confirmed, same-owner IFund team records into the single
// NEXUS chat history (owner directive 2026-12-15). Specialist attribution
// stays on each item so receipts still name who did the work; there are
// no per-agent threads for the member to choose between.
// The canonical loadTeamHistory() adapter verifies authentication and owner scope.
import {displayCampaignActionRequest} from "./nexusCampaignActions.mjs";
import { displayTeamHistoryContent } from "./teamHistoryContent.mjs";
const AGENTS=new Set(["nexus","reach","story","orbit","polaris","forge","echo","pulse","link","discover"]);
const ANALYSIS_PREFIX="Please analyze my situation and suggest specific, realistic next steps, potential risks, and ways to measure progress. My request: ";
export function groupMemberAgentHistory(rows){
  if(!Array.isArray(rows)) throw Error("Invalid team history.");
  const threads={};
  // RPC returns newest first; display chronological order.
  for(const row of [...rows].reverse()){
    if(!row || !AGENTS.has(row.agent_id) || !["user","agent"].includes(row.speaker)
      || typeof row.content!=="string" || !row.content.trim()
      || typeof row.event_key!=="string") continue;
    const analysis=row.speaker==="user"&&row.content.startsWith(ANALYSIS_PREFIX);
    // Agent replies recorded as structured JSON (e.g. STORY drafts) render
    // as clean prose; member prose is unchanged; structured campaign commands show their action summary.
    const text=analysis?row.content.slice(ANALYSIS_PREFIX.length)
      :row.speaker==="agent"?displayTeamHistoryContent(row.content):displayCampaignActionRequest(row.content);
    const item={
      id:"saved:"+row.event_key, kind:row.speaker==="user"?"user":"answer",
      agent:row.agent_id,text,analysis,consultations:[],saved:true,
      recordedAt:row.recorded_at||null
    };
    (threads.nexus??=[]).push(item);
  }
  return threads;
}
