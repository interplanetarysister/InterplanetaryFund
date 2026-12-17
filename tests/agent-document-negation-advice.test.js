import test from "node:test";
import assert from "node:assert/strict";
import {
  detectAgentAction,
  executeAgentAction,
  hasNegatedPublish,
  isAdviceQuestion,
  negatedActions,
} from "../worker/agents/agentActions.js";
import {
  buildDispatch,
  planDispatchExecution,
} from "../worker/agents/chiefOfStaffDispatch.js";

const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174000";

test("document intent saves a document draft only, never campaign/publish", () => {
  for (const q of [
    "Create a document about my bake sale, do not publish it",
    "Write a document for my campaign and do not publish anything",
    "Draft a memo about our outreach plan. Don't post it.",
    "Prepare a document draft, keep it private",
  ]) {
    const action = detectAgentAction(q);
    assert.equal(action?.kind, "save_document_draft", q);
    assert.equal(action.negatedPublish, true, q);
  }
  // Strategy briefs keep their specialist dispatch path.
  assert.equal(detectAgentAction("Make me a strategy brief for my goal"), null);
});

test("negation guard suppresses publish/status/social actions", () => {
  assert.equal(detectAgentAction("Do not publish my campaign").kind, "negated_action");
  assert.equal(detectAgentAction("Don't pause my campaign").kind, "negated_action");
  assert.equal(detectAgentAction("Do not post this update").kind, "negated_action");
  assert.equal(detectAgentAction("Never delete my draft campaign").kind, "negated_action");
  // Positive work in the same message still runs, as a draft.
  const create = detectAgentAction("Create a campaign for Maya's van, do not publish it");
  assert.equal(create.kind, "create_campaign");
  assert.equal(create.negatedPublish, true);
  // Verb-specific: not posting externally does not block publishing here.
  assert.equal(
    detectAgentAction("Do not post this to Facebook, publish my campaign").kind,
    "set_campaign_status",
  );
  assert.equal(detectAgentAction("Publish my campaign").kind, "set_campaign_status");
  assert.equal(detectAgentAction("Post an update thanking supporters").kind, "create_social_post");
  assert.deepEqual(negatedActions("do not publish or send it").sort(), ["publish", "send"]);
  assert.equal(hasNegatedPublish("keep it as a draft"), true);
  assert.equal(hasNegatedPublish("publish my campaign"), false);
});

test("negated action executes nothing", async () => {
  const api = {
    user: { id: "owner-1" }, jwt: "a.b.c",
    rest: async () => { throw Error("must not write"); },
    rpc: async () => { throw Error("must not write"); },
  };
  const outcome = await executeAgentAction({
    api, env: {}, action: detectAgentAction("Do not publish my campaign"),
    campaignId: null, requestId: REQUEST_ID,
  });
  assert.equal(outcome.actions_performed, false);
  assert.match(outcome.answer, /won't publish/);
  assert.match(outcome.answer, /nothing has been changed or published/);
});

test("document draft is saved privately with a receipt and no publish upsell", async () => {
  const savedId = "123e4567-e89b-42d3-a456-426614174001";
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return { ok: true, json: async () => savedId };
  };
  try {
    const outcome = await executeAgentAction({
      api: { user: { id: "owner-1" }, jwt: "a.b.c" },
      env: {
        IFUND_TEAM_CONTEXT_ENABLED: "enabled",
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "publishable",
        IFUND_WORKFORCE_EXECUTOR_KEY: "a".repeat(64),
      },
      action: detectAgentAction("Create a document about my bake sale fundraiser, do not publish it"),
      campaignId: null, requestId: REQUEST_ID,
    });
    assert.equal(outcome.actions_performed, true);
    assert.equal(outcome.action.kind, "save_document_draft");
    assert.equal(outcome.action.published, false);
    assert.equal(outcome.action.receipt_path, `/agents?saved=${savedId}#saved-work`);
    assert.match(outcome.answer, /not been published, posted or sent/);
    assert.doesNotMatch(outcome.answer, /tell me to publish/i);
    assert.equal(calls.length, 1);
    const stored = JSON.parse(calls[0].body.p_content);
    assert.equal(stored.document_draft.status, "draft");
    assert.equal(stored.document_draft.published, false);
    assert.ok(stored.document_draft.text.length > 20);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("advice-only builder asks never dispatch or execute", () => {
  for (const q of [
    "Advice only: create a document and publish it",
    "What should I build next for my campaign?",
    "Builder advice please — should I create a growth plan draft?",
    "Give me your opinion on building a launch sequence, do not create anything",
    "Help me think through whether I should launch this week",
  ]) {
    assert.equal(isAdviceQuestion(q), true, q);
    assert.equal(detectAgentAction(q), null, q);
    assert.equal(buildDispatch({ question: q, requestId: REQUEST_ID }), null, q);
  }
  const dispatch = buildDispatch({
    question: "Draft my story and save it", requestId: REQUEST_ID,
  });
  assert.ok(dispatch);
  assert.equal(planDispatchExecution(dispatch, "Advice only, draft my story"), null);
  assert.equal(
    planDispatchExecution(dispatch, "Create a document about my story, do not publish"),
    null,
  );
});
