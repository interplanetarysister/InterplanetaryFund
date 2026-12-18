import test from "node:test";
import assert from "node:assert/strict";
import {detectAgentAction} from "../worker/agents/agentActions.js";
test("authoring requests for external channels produce private review drafts",()=>{
 for(const question of ["Write an Instagram caption for my fundraiser","Draft a LinkedIn announcement","Create content for TikTok","Compose a YouTube description","Write an email update"]){
  const action=detectAgentAction(question);
  assert.equal(action.kind,"queue_external_publish",question);
  assert.equal(action.draftOnly,true,question);
  assert.equal(action.quoted,null,question);
 }
});
test("advice and multiple destinations never silently select an external account",()=>{
 assert.equal(detectAgentAction("How should I write a Facebook post?"),null);
 assert.equal(detectAgentAction("Write content for Facebook and Instagram").boundary,"destination_choice");
 assert.notEqual(detectAgentAction("Don't write an Instagram caption")?.kind,"queue_external_publish");
 assert.notEqual(detectAgentAction("Post my update to Facebook").draftOnly,true);
});
