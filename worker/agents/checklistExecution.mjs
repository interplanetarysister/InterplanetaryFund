// Shared checklist execution engine for agent tools (owner directive
// 2026-12-18). Server-owned: a model claim never completes an item —
// completion requires verification evidence recorded by the executor.
// Independent items stay executable when another item is blocked, and a
// serialized workflow resumes from its checkpoint without re-running
// completed work (idempotency keys are stable per workflow+item).
export const CHECKLIST_STATES = Object.freeze([
  "pending", "ready", "running", "completed", "blocked",
  "awaiting_user_information", "awaiting_authorization", "failed",
  "retrying", "verification_required",
]);
const TRANSITIONS = Object.freeze({
  pending: ["ready", "blocked", "awaiting_user_information", "awaiting_authorization"],
  ready: ["running", "blocked", "awaiting_user_information", "awaiting_authorization"],
  running: ["completed", "blocked", "awaiting_user_information", "awaiting_authorization", "failed", "verification_required"],
  verification_required: ["completed", "failed", "blocked"],
  failed: ["retrying", "blocked"],
  retrying: ["running", "blocked", "failed"],
  blocked: ["ready", "awaiting_user_information", "awaiting_authorization"],
  awaiting_user_information: ["ready", "blocked"],
  awaiting_authorization: ["ready", "blocked"],
  completed: [],
});
// Legacy v2 campaign-todo statuses mapped onto engine states.
export const LEGACY_STATUS_MAP = Object.freeze({
  done: "completed", needs_input: "awaiting_user_information",
  blocked: "blocked", deferred: "awaiting_authorization", pending: "pending",
});
const clean = (v, max = 300) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : null;

export function createChecklistWorkflow({ id, version, tool, agent = "nexus", items, now = () => new Date().toISOString() } = {}) {
  if (!id || !version || !tool || !Array.isArray(items) || !items.length)
    throw Error("invalid_checklist_workflow");
  const seen = new Set();
  const state = {
    id: String(id), version: String(version), tool: String(tool), agent: String(agent),
    created_at: now(), updated_at: now(),
    items: items.map((item) => {
      if (!item?.id || seen.has(item.id)) throw Error("invalid_checklist_item");
      seen.add(item.id);
      return {
        id: item.id, label: clean(item.label, 200) || item.id,
        state: "pending",
        dependencies: Array.isArray(item.dependencies) ? [...item.dependencies] : [],
        assigned_agent: item.assigned_agent || agent,
        required_skill: item.required_skill || null,
        required_tool: item.required_tool || tool,
        required_permissions: Array.isArray(item.required_permissions) ? [...item.required_permissions] : [],
        input_refs: [], output_refs: [],
        completion_criteria: clean(item.completion_criteria, 300),
        attempts: 0, max_attempts: Number.isInteger(item.max_attempts) ? item.max_attempts : 3,
        error: null, evidence: null,
        idempotency_key: `${id}:${item.id}:${version}`,
        created_at: now(), updated_at: now(),
      };
    }),
  };
  for (const item of state.items)
    for (const dep of item.dependencies)
      if (!seen.has(dep)) throw Error("invalid_checklist_dependency");
  return wrap(state, now);
}

function wrap(state, now) {
  const byId = (id) => state.items.find((i) => i.id === id);
  const depsDone = (item) => item.dependencies.every((d) => byId(d)?.state === "completed");
  const api = {
    state,
    refreshReady() {
      for (const item of state.items)
        if (item.state === "pending" && depsDone(item)) item.state = "ready";
      return api.readyItems();
    },
    readyItems() {
      return state.items.filter((i) => i.state === "ready" && depsDone(i)).map((i) => i.id);
    },
    transition(id, next, { detail = null, evidence = null, error = null, outputRefs = null } = {}) {
      const item = byId(id);
      if (!item || !CHECKLIST_STATES.includes(next)) throw Error("invalid_checklist_transition");
      if (item.state === next) return item; // idempotent re-record
      if (!TRANSITIONS[item.state].includes(next))
        throw Error(`invalid_checklist_transition:${item.state}->${next}`);
      if (next === "running") {
        if (!depsDone(item)) throw Error("checklist_dependencies_incomplete");
        if (item.attempts >= item.max_attempts) throw Error("checklist_attempts_exhausted");
        item.attempts += 1;
      }
      if (next === "completed" && !evidence && !item.evidence)
        throw Error("checklist_completion_requires_evidence");
      item.state = next;
      if (detail) item.detail = clean(detail, 500);
      if (evidence) item.evidence = clean(evidence, 500);
      if (error) item.error = clean(error, 500);
      if (Array.isArray(outputRefs)) item.output_refs = outputRefs.slice(0, 20).map((r) => clean(String(r), 200));
      item.updated_at = now(); state.updated_at = now();
      api.refreshReady();
      return item;
    },
    // Convenience for legacy executors that report done/needs_input/etc.
    recordLegacy(id, legacyStatus, detail) {
      const item = byId(id);
      if (!item || !(legacyStatus in LEGACY_STATUS_MAP)) throw Error("invalid_campaign_todo_step");
      const target = LEGACY_STATUS_MAP[legacyStatus];
      if (item.state === target) { if (detail) item.detail = clean(detail, 500); return item; }
      api.refreshReady();
      if (item.state === "pending") item.state = "ready"; // executor reached it
      if (target === "completed") {
        if (["awaiting_user_information", "awaiting_authorization", "blocked"].includes(item.state))
          api.transition(id, "ready");
        if (item.state !== "running" && item.state !== "verification_required")
          api.transition(id, "running");
        return api.transition(id, "completed", { detail, evidence: detail || "executor verified" });
      }
      if (TRANSITIONS[item.state].includes(target))
        return api.transition(id, target, { detail });
      // e.g. running -> awaiting_* is allowed; ready -> blocked allowed.
      if (item.state === "ready") { api.transition(id, "running"); return api.transition(id, target, { detail }); }
      throw Error(`invalid_checklist_transition:${item.state}->${target}`);
    },
    blockRemaining(detail) {
      for (const item of state.items)
        if (["pending", "ready"].includes(item.state)) {
          item.state = "blocked"; item.detail = clean(detail, 500); item.updated_at = now();
        }
      state.updated_at = now();
    },
    questions() {
      return state.items
        .filter((i) => i.state === "awaiting_user_information")
        .map((i) => ({ id: i.id, label: i.label, detail: i.detail || null }));
    },
    receipt() {
      if (state.items.some((i) => ["pending", "ready", "running", "retrying", "verification_required"].includes(i.state)))
        throw Error("checklist_incomplete");
      return {
        workflow_id: state.id, version: state.version, tool: state.tool, agent: state.agent,
        completed: state.items.filter((i) => i.state === "completed").map((i) => i.id),
        awaiting_user_information: api.questions().map((q) => q.id),
        awaiting_authorization: state.items.filter((i) => i.state === "awaiting_authorization").map((i) => i.id),
        blocked: state.items.filter((i) => i.state === "blocked").map((i) => i.id),
        failed: state.items.filter((i) => i.state === "failed").map((i) => i.id),
        items: structuredClone(state.items),
      };
    },
    serialize() { return structuredClone(state); },
  };
  api.refreshReady();
  return api;
}

export function resumeChecklistWorkflow(serialized, { now } = {}) {
  if (!serialized?.id || !Array.isArray(serialized.items)) throw Error("invalid_checklist_checkpoint");
  const state = structuredClone(serialized);
  for (const item of state.items) {
    if (!CHECKLIST_STATES.includes(item.state)) throw Error("invalid_checklist_checkpoint");
    // A workflow interrupted mid-run resumes as retrying, never completed.
    if (item.state === "running") item.state = item.attempts >= (item.max_attempts || 3) ? "blocked" : "retrying";
  }
  return wrap(state, now || (() => new Date().toISOString()));
}
