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
// --- Generation grounding (acceptance repair 2026-12-18) ---------------
// A creation instruction is not campaign content. Explicit title/label
// requirements are parsed out and honored verbatim, instruction/meta
// clauses are stripped from the purpose used for generation, and every
// length cap trims on a word/sentence boundary — never mid-word or
// mid-sentence, which produced truncated instruction fragments as
// titles, descriptions and story openings.
const QUOTED_LABEL = /["“]([^"”]{2,100})["”]|'([^']{2,100})'/;
function cleanLabel(value) {
  const label = String(value || "").replace(/\s+/g, " ")
    .replace(/^[\s:=\-—–]+|[\s,;]+$/g, "").trim();
  return label.length >= 2 && label.length <= 100 &&
    !/^(?:a|an|the|something|anything)$/i.test(label) ? label : null;
}
export function parseRequiredTitleLabel(value) {
  const text = String(value || "");
  // Natural phrasings (retest 2026-12-18): "required title label, use
  // verbatim: X", "title label: X", 'titled "X"', "title is X",
  // "use the title X", "label it X", quoted or bare.
  const patterns = [
    /\b(?:required\s+)?(?:title|label|name)(?:\s+label)?\b[^.;]{0,40}?\b(?:use\s+)?verbatim\b\s*(?:is\s*)?[:=]?\s*/i,
    /\b(?:use|using)\s+(?:the\s+)?(?:exact\s+)?(?:title|label|name)\b\s*(?:verbatim\s*)?[:=]?\s*/i,
    /\b(?:title|label|name)\s*(?:label\s*)?[:=]\s*/i,
    /\b(?:titled|named|called)\s+/i,
    /\blabel\s+(?:it|the\s+campaign)\s+/i,
    /\b(?:title|label|name)\b[^.;]{0,40}?\b(?:must|should|needs? to|has to|is required to)?\s*(?:contain|include|have|say|read|be|is)\b\s*(?:the\s+(?:words?|text|label|phrase)\s*)?[:=]?\s*/i,
    /\b(?:include|put|add)\b\s*(?:the\s+(?:words?|text|label|phrase)\s*)?/i,
  ];
  for (const pattern of patterns) {
    const directive = pattern.exec(text);
    if (!directive) continue;
    const rest = text.slice(directive.index + directive[0].length);
    if (/^(?:include|put|add)\b/i.test(directive[0]) &&
        !/\b(?:in|to|on)\s+(?:the\s+)?(?:title|label|name)\b/i.test(rest.slice(0, 160)))
      continue;
    const quoted = QUOTED_LABEL.exec(rest.slice(0, 140));
    if (quoted && quoted.index <= 4) return cleanLabel(quoted[1] || quoted[2]);
    const bare = rest.split(/[.;\n]/)[0].split(/,\s*(?=(?:goal|target|purpose)\b|\$)/i)[0]
      .replace(/\b(?:in|to|on)\s+(?:the\s+)?(?:title|label|name)\b.*$/i, "")
      .replace(/\s+(?:goal|target)\b.*$/i, "")
      .replace(/^(?:the\s+)?(?:words?|text|label|phrase)\s+/i, "");
    const label = cleanLabel(bare);
    if (label) return label;
  }
  return null;
}
// Remove instruction/meta clauses so only the member's stated purpose
// remains: create directives, title-label directives (quoted or not),
// goal directives, publish/draft directives and quoting instructions.
export function stripInstructionMeta(value) {
  let text = String(value || "");
  const label = parseRequiredTitleLabel(text);
  if (label) text = text.split(label).join(" ");
  return text
    .replace(/\b(?:required\s+)?(?:title|label|name)(?:\s+label)?\b[^.;]{0,60}?\bverbatim\b\s*(?:is\s*)?[:=]?\s*(?:["“][^"”]*["”]|'[^']*')/gi, " ")
    .replace(/\b(?:required\s+)?(?:title|label|name)(?:\s+label)?\b[^.;]{0,60}?\bverbatim\b[^.;]*/gi, " ")
    .replace(/\b(?:use|using)\s+(?:the\s+)?(?:exact\s+)?(?:title|label|name)\b[^.;]*/gi, " ")
    .replace(/\b(?:title|label|name)\s*(?:label\s*)?[:=]\s*(?:["“][^"”]*["”]|'[^']*')/gi, " ")
    .replace(/\b(?:title|label|name)\s*(?:label\s*)?[:=][^.;]*/gi, " ")
    .replace(/\b(?:titled|named|called)\s+(?:["“][^"”]*["”]|'[^']*'|[^,.;:]+)/gi, " ")
    .replace(/\blabel\s+(?:it|the\s+campaign)\b[^.;]*/gi, " ")
    .replace(/\b(?:the\s+)?(?:title|label|name)\b[^.;]{0,60}?\b(?:must|should|needs? to|has to)?\s*(?:contain|include|have|say|read|be|is)\b[^.;]*/gi, " ")
    .replace(/\b(?:include|put|add)\b[^.;]{0,80}?\b(?:in|to|on)\s+(?:the\s+)?(?:title|label|name)\b/gi, " ")
    .replace(/^(?:please\s+)?(?:can|could|would)\s+you\s+(?:please\s+)?/i, " ")
    .replace(/\b(?:create|make|start|set up|setup|build|draft|launch)\s+(?:a\s+|an\s+|my\s+|our\s+|the\s+|new\s+|test\s+|draft\s+)*(?:campaign|fundraiser|fundraising page)\b/gi, " ")
    .replace(/\b(?:goal|target)(?:\s+amount)?\s*(?:of|to|is|:|=)?\s*\$?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\b/gi, " ")
    .replace(/\bwith\s+(?:a\s+)?\$?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*(?:goal|target)\b/gi, " ")
    .replace(/\$\s?[0-9][0-9,]*(?:\.[0-9]{1,2})?/g, " ")
    .replace(/\b(?:do not|don't|never)\s+(?:publish|post|launch|share|make\s+(?:it\s+)?live)\b[^.;]*/gi, " ")
    .replace(/\bkeep\s+(?:it\s+)?(?:as\s+)?(?:a\s+)?(?:private\s+)?draft\b[^.;]*/gi, " ")
    .replace(/\b(?:in|with)\s+(?:double\s+)?quotes\b/gi, " ")
    .replace(/\bpurpose\s*[:=]\s*/gi, " ")
    .replace(/\b(?:test\s+)?(?:campaign|fundraiser)\s+draft\b/gi, " ")
    // Leftover instruction adjectives ("a private draft campaign …"
    // left "Private,.." in the purpose and then in the title).
    .replace(/\b(?:private|unpublished)\s+(?:draft\s+)?(?=[,.;]|$)/gi, " ")
    .replace(/[,;:]\s*[.,;:]+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/["“”]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^[\s,;:.-]+|[\s,;:-]+$/g, "")
    .trim();
}
const META_ECHO = /\b(?:create|make|start|set up|build|draft)\s+(?:a\s+|an\s+|my\s+|the\s+|new\s+|test\s+|draft\s+)*(?:campaign|fundraiser)\b|\b(?:required\s+)?title\s+(?:label\s*)?(?:must|should|needs? to|verbatim|:|=)|\buse\s+verbatim\b|\bgoal\s+(?:of|is|:)\s*\$|\bdo not publish\b|\bpurpose\s*[:=]/i;
export function containsInstructionEcho(value) {
  const text = String(value || "").trim();
  // Truncated fragments (unclosed parenthesis/quote, dangling clause)
  // are never saved as content.
  if (/[(\["“]\s*$/.test(text) || /\b(?:for|to|with|and|the|a|an)\s*[.!?]?$/i.test(text) && text.length < 80)
    return true;
  return META_ECHO.test(text);
}
// Trim to a length cap without cutting a word in half.
export function trimToWordBoundary(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!maxLength || text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const boundary = cut.lastIndexOf(" ");
  return (boundary > 0 ? cut.slice(0, boundary) : cut)
    .replace(/[\s,;:.-]+$/, "").trim();
}
// Trim prose to complete sentences: prefer ending at a sentence
// boundary inside the cap; otherwise word-boundary trim and close the
// sentence, so no fragment is ever saved as a description or story.
export function completeSentences(value, maxLength) {
  const text = String(value || "").trim();
  if (!maxLength || text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const boundary = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "),
    cut.lastIndexOf("? "), cut.lastIndexOf(".\n"));
  if (boundary > maxLength * 0.4) return cut.slice(0, boundary + 1).trim();
  const trimmed = trimToWordBoundary(text, maxLength - 1)
    .replace(/[\s,;:.-]+$/, "");
  return trimmed ? trimmed + "." : trimmed;
}
// Guarantee the member's required label appears verbatim in a title,
// trimming only the generated remainder on a word boundary to fit.
export function honorRequiredTitleLabel(title, label, maxLength = 120) {
  const cleanTitle = trimToWordBoundary(title, maxLength);
  const required = String(label || "").trim();
  if (!required) return cleanTitle;
  if (cleanTitle.includes(required)) return cleanTitle;
  if (required.length >= maxLength) return trimToWordBoundary(required, maxLength);
  const room = maxLength - required.length - 3;
  const rest = room > 8 ? trimToWordBoundary(cleanTitle, room)
    .replace(/[\s,;:.-]+$/, "") : "";
  return rest ? `${required} — ${rest}` : required;
}
export function isExactTitleDirective(value) {
  return /\b(?:titled|named|called)\s+["“']/i.test(String(value||"")) ||
    /\b(?:title|name)\s*[:=]\s*["“']/i.test(String(value||"")) ||
    /\b(?:use|using)\s+(?:the\s+)?(?:exact\s+)?title\b/i.test(String(value||""));
}
export function usablePurpose(value) {
  const text=stripInstructionMeta(String(value||"").trim().replace(/^(?:can|could|would) you\s*/i,"")); 
  return text.length>=3 && !/^\[redacted[^\]]*\]$/i.test(text) && !/^(?:for\s+)?(?:me|myself|us|it|this|that|something|a|an|the|new|draft|please|for|to|and|with|goal|target|purpose|test|called|named|untitled|now)(?:[\s.,!?]+(?:me|myself|us|it|this|that|something|a|an|the|new|draft|please|for|to|and|with|goal|target|purpose|test|called|named|untitled|now))*[\s.,!?]*$/i.test(text) ? text : "";
}
export function uniqueOptions(values,count,maxLength) {
  const seen=new Set(),result=[];
  for(const raw of values) {
    if(typeof raw!=="string") continue;
    const text=trimToWordBoundary(raw,maxLength);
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
export function findDuplicateDraft(rows, { title, ownerId, label } = {}) {
  const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(title);
  const wantedLabel = norm(label);
  if ((!wanted && !wantedLabel) || !Array.isArray(rows)) return null;
  // Exact title, or the required label as a prefix of either title
  // (a retry with the clean label must match the earlier draft whose
  // title was label + generated remainder, and vice versa).
  const prefixOf = (a, b) => a.length >= 8 && (b === a || b.startsWith(a + " "));
  return rows.find((r) => {
    if (!r || r.owner_id !== ownerId || r.status !== "draft") return false;
    const existing = norm(r.title);
    return existing === wanted ||
      (wantedLabel && prefixOf(wantedLabel, existing)) ||
      (wanted && prefixOf(wanted, existing)) ||
      (wanted && prefixOf(existing, wanted));
  }) || null;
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
