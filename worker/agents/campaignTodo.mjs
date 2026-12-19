// Server-owned campaign creation to-do tool. No model may mark a step done.
// The executor records results, not intentions, and distinguishes private
// draft readiness from the separate human-authorized publishing workflow.
// v3 runs on the shared checklist execution engine: every step carries an
// execution state, dependencies, attempts, evidence and an idempotency key,
// and the workflow serializes for resume. The legacy receipt shape
// (steps[].status done/needs_input/blocked/deferred) is preserved.
import { createChecklistWorkflow, resumeChecklistWorkflow } from "./checklistExecution.mjs";
export const CAMPAIGN_TODO_VERSION = "2026-12-18-v3";
const STEPS = [
  ["permission", "Verify campaign AI permission", []],
  ["purpose", "Identify the member's stated purpose", []],
  ["goal", "Identify the fundraising goal without guessing", []],
  ["category", "Choose a supported category", []],
  ["titles", "Prepare five title choices", []],
  ["summaries", "Prepare two short descriptions", []],
  ["story", "Prepare and check the story", []],
  ["cover", "Generate, verify and attach a cover if authorized", ["save"]],
  ["agreement", "Check member agreement", []],
  ["duplicate_check", "Check for an existing duplicate draft", []],
  ["save", "Save and verify owner-scoped private draft", ["permission", "purpose", "titles", "summaries", "story", "agreement", "duplicate_check"]],
  ["publish", "Keep publication behind member approval", ["save"]],
];
const LEGACY = { completed: "done", awaiting_user_information: "needs_input", blocked: "blocked", awaiting_authorization: "deferred", failed: "blocked" };
export function campaignTodo({ workflowId = null, agent = "nexus", checkpoint = null } = {}) {
  const workflow = checkpoint
    ? resumeChecklistWorkflow(checkpoint)
    : createChecklistWorkflow({
        id: workflowId || `campaign-todo-${crypto.randomUUID()}`,
        version: CAMPAIGN_TODO_VERSION, tool: "campaign_creation_todo", agent,
        items: STEPS.map(([id, label, dependencies]) => ({
          id, label, dependencies,
          required_permissions: id === "permission" ? ["campaign_ai_consent"] : id === "publish" ? ["member_publication_approval"] : [],
          completion_criteria: label,
        })),
      });
  return {
    workflow,
    set(id, status, detail) { workflow.recordLegacy(id, status, detail); },
    receipt() {
      const r = workflow.receipt();
      const steps = r.items.map((i) => ({
        id: i.id, label: i.label, status: LEGACY[i.state] || i.state,
        state: i.state, attempts: i.attempts,
        ...(i.detail ? { detail: i.detail } : {}),
        ...(i.evidence ? { evidence: i.evidence } : {}),
      }));
      return {
        version: CAMPAIGN_TODO_VERSION, workflow_id: r.workflow_id,
        draft_ready: steps.find((s) => s.id === "save")?.status === "done",
        needs_input: steps.filter((s) => s.status === "needs_input").map((s) => s.id),
        questions: workflow.questions(),
        steps, checkpoint: workflow.serialize(),
      };
    },
    blockRemaining(detail) { workflow.blockRemaining(detail); },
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
// Duplicate guard: an owner draft with the same normalized title created
// recently is treated as the same campaign, never silently duplicated.
export function findDuplicateDraft(rows, { title, ownerId } = {}) {
  const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(title);
  if (!wanted || !Array.isArray(rows)) return null;
  return rows.find((r) => r && r.owner_id === ownerId && r.status === "draft" && norm(r.title) === wanted) || null;
}
// Individual field regeneration preserves every accepted field: only the
// named field is replaced, and only with a verified non-empty option.
export function regenerateField(accepted, field, options) {
  if (!["title", "summary", "story"].includes(field)) throw Error("invalid_regeneration_field");
  const next = uniqueOptions(Array.isArray(options) ? options : [options], 5, field === "story" ? 15000 : 600)
    .find((o) => o !== accepted?.[field]);
  if (!next || (field === "story" && next.length < 1000)) return null;
  return { ...accepted, [field]: next, regenerated_field: field };
}
