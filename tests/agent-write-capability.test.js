// Write-capability parity (2026-12-17): no agent read-only; owner-scoped
// writes with receipts, money/publish/submission checkpoints preserved.
import test from "node:test";
import assert from "node:assert/strict";
import { detectAgentAction } from "../worker/agents/agentActions.js";
import { assessAgentAction } from "../worker/agents/agentActionPolicy.mjs";
import { SPECIALIST_TOOL_MATRIX, SPECIALIST_WORKSPACES, detectDispatchIntent }
  from "../worker/agents/chiefOfStaffDispatch.js";
import { specialistSkillCard } from "../worker/agents/sharedSkillCatalog.mjs";
import { validateBuilderTask, validateBuilderTransition, guardBuilderAnswer }
  from "../worker/adminBuilder.js";

const proof = { identityVerified: true, ownerScoped: true, serverAuthorized: true,
  auditReady: true, idempotent: true };
const REQ = "55555555-5555-4555-8555-555555555555";

test("every specialist incl BEACON has a write dispatch, none analyze-only", () => {
  for (const id of ["story","echo","polaris","orbit","forge","pulse","link","discover","reach"]) {
    assert.ok(SPECIALIST_WORKSPACES[id], id);
    assert.equal(SPECIALIST_TOOL_MATRIX[id].policy_action, "save_owner_draft", id);
    assert.equal(assessAgentAction(SPECIALIST_TOOL_MATRIX[id].policy_action, proof).allowed, true, id);
    assert.equal(specialistSkillCard(id).tool.kind, "owner_write", id);
  }
  assert.equal(specialistSkillCard("nexus").tool.kind, "owner_write");
  assert.deepEqual(detectDispatchIntent("Draft a connections plan to share my campaign"),
    { specialist: "reach" });
});

test("new owner-write kinds detect; checkpoints preserved", () => {
  assert.equal(detectAgentAction("Draft a budget for my campaign").kind, "save_budget_draft");
  assert.equal(detectAgentAction("Create a media brief for a cover image").kind, "save_media_brief");
  assert.equal(detectAgentAction("Draft a grant application for equipment").kind, "save_application_draft");
  assert.equal(detectAgentAction("Add a task to call the shelter").kind, "create_owner_task");
  assert.equal(detectAgentAction("Post this to Facebook for me").kind, "queue_external_publish");
  assert.equal(detectAgentAction("Should I post this to Facebook?"), null);
  assert.equal(detectAgentAction("Do not post this to Facebook, publish my campaign").kind,
    "set_campaign_status");
  for (const a of ["save_budget_draft","save_media_brief","save_application_draft",
    "create_owner_task","queue_external_publish_review"])
    assert.equal(assessAgentAction(a, proof).allowed, true, a);
  assert.equal(assessAgentAction("withdraw_funds", proof).allowed, false);
});

test("builder typed actions and transitions validate strictly", () => {
  assert.deepEqual(validateBuilderTask(
    { task: "Fix it", request_id: REQ, action_type: "bug_fix", priority: "high" }),
    { task: "Fix it", requestId: REQ, actionType: "bug_fix", priority: "high" });
  assert.equal(validateBuilderTask(
    { task: "Fix it", request_id: REQ, action_type: "deploy_now" }), null);
  assert.equal(validateBuilderTransition(
    { task_id: REQ, transition: "claim", request_id: REQ })?.transition, "claim");
  assert.equal(validateBuilderTransition(
    { task_id: REQ, transition: "deploy", request_id: REQ }), null);
  assert.doesNotMatch(guardBuilderAnswer({ response: "I have deployed the fix." }),
    /^I have deployed/);
});
