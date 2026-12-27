import test from "node:test";
import assert from "node:assert/strict";
import { createChecklistWorkflow, resumeChecklistWorkflow } from "./checklistExecution.mjs";
import { campaignTodo, findDuplicateDraft, regenerateField } from "./campaignTodo.mjs";
import { buildRecommendations, qualityScores, applyAnalysisRecommendation, compareAnalyses } from "./groundedAnalysisTool.mjs";

test("engine: independent items continue when another is blocked", () => {
  const wf = createChecklistWorkflow({ id: "wf-1", version: "v1", tool: "t", items: [
    { id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C", dependencies: ["a"] }] });
  assert.deepEqual(wf.readyItems().sort(), ["a", "b"]);
  wf.transition("a", "awaiting_user_information", { detail: "need purpose" });
  assert.deepEqual(wf.readyItems(), ["b"]);
  wf.transition("b", "running"); wf.transition("b", "completed", { evidence: "saved row verified" });
  assert.equal(wf.questions()[0].id, "a");
  assert.throws(() => wf.receipt(), /checklist_incomplete/);
});

test("engine: completion requires evidence; resume never completes interrupted work", () => {
  const wf = createChecklistWorkflow({ id: "wf-2", version: "v1", tool: "t", items: [{ id: "a", label: "A" }] });
  wf.transition("a", "running");
  assert.throws(() => wf.transition("a", "completed"), /requires_evidence/);
  const resumed = resumeChecklistWorkflow(wf.serialize());
  assert.equal(resumed.state.items[0].state, "retrying");
  resumed.transition("a", "running");
  resumed.transition("a", "completed", { evidence: "verified" });
  assert.deepEqual(resumed.receipt().completed, ["a"]);
  assert.equal(resumed.state.items[0].idempotency_key, "wf-2:a:v1");
});

test("campaign todo v3 receipt keeps legacy shape and accounts every step", () => {
  const todo = campaignTodo({ workflowId: "campaign-todo-test-1" });
  for (const [id, st] of [["permission","done"],["purpose","done"],["goal","needs_input"],
    ["category","done"],["titles","done"],["summaries","done"],["story","done"],
    ["agreement","done"],["duplicate_check","done"],["save","done"],["cover","deferred"],["publish","deferred"]])
    todo.set(id, st, "evidence");
  const r = todo.receipt();
  assert.equal(r.version, "2026-12-18-v3");
  assert.equal(r.draft_ready, true);
  assert.deepEqual(r.needs_input, ["goal"]);
  assert.ok(r.steps.every((s) => s.status !== "pending" && s.state));
  assert.ok(r.checkpoint.items.length === 12);
});

test("duplicate guard and field regeneration preserve accepted content", () => {
  const rows = [{ id: "x", owner_id: "u1", status: "draft", title: "Help  Our Garden!" },
                { id: "y", owner_id: "u2", status: "draft", title: "Help our garden" }];
  assert.equal(findDuplicateDraft(rows, { title: "help our garden", ownerId: "u1" }).id, "x");
  assert.equal(findDuplicateDraft(rows, { title: "other", ownerId: "u1" }), null);
  const accepted = { title: "Old", summary: "Keep me", story: "x".repeat(1100) };
  const next = regenerateField(accepted, "title", ["Old", "New title"]);
  assert.equal(next.title, "New title"); assert.equal(next.summary, "Keep me");
  assert.equal(regenerateField(accepted, "story", ["too short"]), null);
});

test("grounded recommendations are field-linked with verified evidence", () => {
  const c = { title: "Untitled campaign", has_summary: false, story_chars: 10,
    goal_amount_usd: null, has_cover: false, status: "draft",
    verified_raised_usd: null, goal_progress_percent: null };
  const recs = buildRecommendations(c);
  assert.deepEqual(recs.map((r) => r.field), ["goal_amount", "summary", "story", "cover_image_url", "title"]);
  assert.ok(recs.every((r) => r.basis === "verified_fact" && r.evidence));
  assert.equal(qualityScores(c).readiness, 6);
});

test("apply recommendation is owner-draft compare-and-set and verified", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const camp = "22222222-2222-4222-8222-222222222222";
  let saved = null;
  const api = { user: { id: owner }, rest: async (method, path, patch) => {
    assert.match(path, new RegExp(`owner_id=eq\\.${owner}`));
    assert.match(path, /status=eq\.draft/);
    if(method === "GET") return saved ? [saved] : [];
    assert.equal(method,"PATCH");
    saved = { id: camp, owner_id: owner, status: "draft", ...patch };
    return [saved];
  } };
  const out = await applyAnalysisRecommendation({ api, campaignId: camp, field: "summary", value: "New summary" });
  assert.equal(out.verified, true);
  const wrongOwner = { ...api, rest: async (method,path,patch) =>
    method === "GET" ? [{...saved,owner_id:camp}] : api.rest(method,path,patch) };
  await assert.rejects(() => applyAnalysisRecommendation({api:wrongOwner,campaignId:camp,field:"summary",value:"Another summary"}), /analysis_apply_readback_unverified/);
  await assert.rejects(() => applyAnalysisRecommendation({ api, campaignId: camp, field: "status", value: "active" }), /invalid_analysis_apply_field/);
  const before = { facts: { campaigns: [{ quality: { readiness: 20 }, readiness_gaps: [1, 2], verified_raised_usd: null }] } };
  const after = { facts: { campaigns: [{ quality: { readiness: 80 }, readiness_gaps: [], verified_raised_usd: null }] } };
  assert.equal(compareAnalyses(before, after).readiness_after, 80);
});
