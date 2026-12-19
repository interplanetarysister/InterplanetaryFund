// Server-owned campaign creation to-do tool. No model may mark a step done.
// The executor records results, not intentions, and distinguishes private
// draft readiness from the separate human-authorized publishing workflow.
export const CAMPAIGN_TODO_VERSION = "2026-12-18-v1";
const STEPS = [
  ["permission", "Verify campaign AI permission"],
  ["purpose", "Identify the member's stated purpose"],
  ["goal", "Identify the fundraising goal without guessing"],
  ["category", "Choose a supported category"],
  ["titles", "Prepare five title choices"],
  ["summaries", "Prepare two short descriptions"],
  ["story", "Prepare and check the story"],
  ["cover", "Prepare a cover direction; verify actual media separately"],
  ["agreement", "Check member agreement"],
  ["save", "Save and verify owner-scoped private draft"],
  ["publish", "Keep publication behind member approval"],
];
export function campaignTodo() {
  const steps = STEPS.map(([id,label])=>({id,label,status:"pending"}));
  return {
    set(id,status,detail) {
      const step=steps.find(s=>s.id===id);
      if (!step || !["done","needs_input","blocked","deferred"].includes(status)) throw Error("invalid_campaign_todo_step");
      Object.assign(step,{status,...(detail?{detail}:{})});
    },
    receipt() {
      // Every step must be accounted for before any response is returned.
      if (steps.some(s=>s.status==="pending")) throw Error("campaign_todo_incomplete");
      return {version:CAMPAIGN_TODO_VERSION,
        draft_ready:steps.find(s=>s.id==="save").status==="done",
        needs_input:steps.filter(s=>s.status==="needs_input").map(s=>s.id),
        steps:structuredClone(steps)};
    },
    blockRemaining(detail) {
      for (const step of steps) if(step.status==="pending") this.set(step.id,"blocked",detail);
    },
  };
}
export function usablePurpose(value) {
  const text=String(value||"").trim().replace(/^(?:can|could|would) you\s*/i,"").replace(/\b(?:do not|don't|never) (?:publish|post|launch|share)\b.*$/i,"").trim();
  return text.length>=3 && !/^\[redacted[^\]]*\]$/i.test(text) && !/^(?:for\s+)?(?:me|myself|us|it|this|that|something|a|an|the|new|draft|please|for|to|and|goal|called|named|untitled|now)(?:[\s.,!?]+(?:me|myself|us|it|this|that|something|a|an|the|new|draft|please|for|to|and|goal|called|named|untitled|now))*[\s.,!?]*$/i.test(text) ? text : "";
}
export function uniqueOptions(values,count,maxLength) {
  const seen=new Set(),result=[];
  for(const raw of values) {
    if(typeof raw!=="string") continue;
    const text=raw.trim().replace(/\s+/g," ").slice(0,maxLength).trim();
    const key=text.toLowerCase();
    if(text&&!seen.has(key)) { seen.add(key); result.push(text); }
    if(result.length===count) break;
  }
  return result;
}
export function verifiedCampaignDraft(rows,expected) {
  if(!Array.isArray(rows)||rows.length!==1) return null;
  const row=rows[0];
  if(!row||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id||"")) return null;
  for(const key of ["owner_id","status","title","summary","story","category"]) if(row[key]!==expected[key]) return null;
  if(row.goal_amount==null||Number(row.goal_amount)!==expected.goal_amount) return null;
  return row;
}
