// Phase 1 single-agent orchestrator (owner approval 2026-12-15):
// ZENITH executes specialist draft/save dispatch itself and returns the
// finished work + receipt URL in the same reply. Money/publish/send/
// submit/consent checkpoints and advice questions never execute.
import test from "node:test";
import assert from "node:assert/strict";
import { routeTeamQuestion } from "../worker/agents/teamQuestion.js";
import {
  buildDispatch, planDispatchExecution, SPECIALIST_TOOL_MATRIX,
} from "../worker/agents/chiefOfStaffDispatch.js";
import { assessAgentAction } from "../worker/agents/agentActionPolicy.mjs";
import { countParagraphs } from "../worker/agents/agentActions.js";

const UID = "11111111-1111-4111-8111-111111111111";
const CAMP = "44444444-4444-4444-8444-444444444444";
const CAMP2 = "44444444-4444-4444-8444-444444444445";
const MSG = "77777777-7777-4777-8777-777777777777";
const RECORD = "88888888-8888-4888-8888-888888888888";
let seq = 0;
const request = (question, agent = "nexus") => new Request(
  "https://ifund.test/api/agents/team/question", {
    method: "POST",
    headers: { Authorization: "Bearer test-token", "content-type": "application/json" },
    body: JSON.stringify({
      request_id: `55555555-5555-4555-8555-${String(++seq).padStart(12, "0")}`,
      question, agent }),
  });

const LONG_STORY = [
  "This campaign is raising support for a community food drive, and every contribution helps neighbours put food on the table with dignity. The need is practical and immediate: fresh food, basic supplies, and a reliable way for supporters to help.",
  "Supporters are invited to be part of this effort. Giving, sharing the page, and sending encouragement all help, and updates will be posted here so everyone who supports the campaign can see how it is going. Every share puts this page in front of someone new, and every contribution, whatever its size, is a real step toward the goal.",
  "If you are able to give, thank you. If giving is not possible right now, sharing this campaign with people who care about causes like this one helps just as much. Thank you for reading, for caring, and for any help you can give.",
].join("\n\n");

function harness({ campaigns = [], failAgentRecords = 0, termsVersion = "2026-12-15-v5" } = {}) {
  const calls = [];
  let agentRecordAttempts = 0;
  const fetcher = async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push([url, method, body]);
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: UID, email_confirmed_at: "2026-11-01T00:00:00Z", is_anonymous: false });
    if (url.endsWith("/rpc/ifund_current_account_is_active")) return Response.json(true);
    if (url.includes("/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: UID, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_reserve_agent_question"))
      return Response.json({ allowed: true, state: "reserved", remaining: 19, unlimited: false });
    if (url.endsWith("/rpc/ifund_complete_agent_question")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_release_agent_question")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_team_recent")) return Response.json([]);
    if (url.endsWith("/rpc/ifund_team_record_user")) return Response.json(RECORD);
    if (url.endsWith("/rpc/ifund_team_record_agent")) {
      agentRecordAttempts += 1;
      if (agentRecordAttempts <= failAgentRecords)
        return Response.json({ error: "unavailable" }, { status: 500 });
      return Response.json(RECORD);
    }
    if (url.includes("/ifund_legal_acceptances?"))
      return Response.json([{ owner_id: UID, terms_version: termsVersion, explicit_consent: true }]);
    if (url.endsWith("/rpc/ifund_communications_save"))
      return Response.json({ message: { id: MSG } });
    if (url.includes("/rpc/ifund_training_approved_skills")) return Response.json([]);
    if (url.includes("/rest/v1/ifund_campaigns?")) {
      if (method === "GET") return Response.json(campaigns);
      if (method === "PATCH") {
        const base = campaigns.find(c => url.includes(c.id)) || campaigns[0];
        return Response.json([{ ...base, ...body }]);
      }
    }
    throw Error("Unexpected upstream call: " + url);
  };
  const env = {
    IFUND_TEAM_QUESTIONS_ENABLED: "enabled",
    IFUND_TEAM_CONTEXT_ENABLED: "enabled",
    IFUND_WORKFORCE_EXECUTOR_KEY: "a".repeat(64),
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "public-test",
    AI: { run: async (model, { messages }) => {
      const system = messages[0].content;
      if (system.includes("You are SAGA") || system.includes("story draft"))
        return { response: LONG_STORY };
      if (system.includes("supporter message draft"))
        return { response: JSON.stringify({ subject: "Thank you",
          content: "Hello, and thank you for supporting this campaign. Your kindness makes a real difference." }) };
      if (system.includes("specialist subagent"))
        return { response: "Here is the finished draft, built only from the facts you supplied: start with the goal in one sentence, take the first concrete step this week, and review the result before the next step." };
      return { response: "Here is general guidance you can use right away.\n\nTell me the exact change you would like and I will make it for you." };
    } },
  };
  return { fetcher, env, calls };
}
const ownCampaign = { id: CAMP, owner_id: UID, title: "Community Food Drive",
  summary: "Food for neighbours.", story: "Old story.", category: "community",
  goal_amount: 5000, status: "draft" };

test("tool matrix is least-privilege: draft/save allowed, checkpoints denied", () => {
  const proof = { identityVerified: true, ownerScoped: true, serverAuthorized: true,
    auditReady: true, idempotent: true };
  for (const [specialist, entry] of Object.entries(SPECIALIST_TOOL_MATRIX)) {
    assert.equal(assessAgentAction(entry.policy_action, proof).allowed, true, specialist);
    for (const never of entry.never)
      assert.equal(assessAgentAction(never, proof).allowed, false,
        `${specialist} must never execute ${never} through dispatch`);
  }
  // Advice, checkpoint verbs, money and mixed domains never execute.
  const story = buildDispatch({ question: "Draft my story and save it", requestId: UID });
  assert.ok(planDispatchExecution(story, "Draft my story and save it"));
  assert.equal(planDispatchExecution(story, "How do I write a story?"), null);
  const echo = buildDispatch({ question: "Send a thank-you email to supporters", requestId: UID });
  assert.equal(planDispatchExecution(echo, "Send a thank-you email to supporters"), null);
  const orbit = buildDispatch({ question: "Withdraw my budget funds", requestId: UID });
  assert.equal(planDispatchExecution(orbit, "Withdraw my budget funds"), null);
  assert.equal(buildDispatch({ question: "Draft my story and prepare a budget breakdown", requestId: UID }), null);
});

test("acceptance: 'draft my story and save it' ends saved with receipt URL, no workspace hop", async () => {
  const h = harness({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(request("Draft my story and save it"), h.env, h.fetcher);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.agent, "nexus");
  assert.equal(body.actions_performed, true);
  assert.equal(body.dispatch.status, "completed");
  assert.equal(body.dispatch.specialist, "story");
  assert.equal(body.dispatch.requires_member_launch, false);
  assert.equal(body.dispatch.receipt_url,
    `https://interplanetaryfund.com/workspace/campaign/${CAMP}`);
  assert.match(body.answer, new RegExp(`https://interplanetaryfund\\.com/workspace/campaign/${CAMP}`));
  const patch = h.calls.find(([url, method]) => url.includes("/ifund_campaigns?") && method === "PATCH");
  assert.ok(patch, "story was saved to the campaign");
  assert.ok(patch[2].story.length >= 1000);
});

test("story draft with no campaign yet is saved as a private draft with receipt", async () => {
  const h = harness({ campaigns: [] });
  const res = await routeTeamQuestion(
    request("Draft my story and save it for my community food drive"), h.env, h.fetcher);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.actions_performed, true);
  assert.equal(body.dispatch.status, "completed");
  // Receipt links directly to the saved draft entry, never the generic
  // specialist workspace (live polish 2026-12-16).
  assert.equal(body.dispatch.receipt_path, `/agents?saved=${RECORD}#saved-work`);
  assert.equal(body.dispatch.receipt_url,
    `https://interplanetaryfund.com/agents?saved=${RECORD}#saved-work`);
  assert.equal(body.dispatch.saved_record_id, RECORD);
  assert.match(body.answer, new RegExp(`agents\\?saved=${RECORD}#saved-work`));
  assert.doesNotMatch(body.answer, /agents\?agent=story/);
  assert.match(body.answer, /SAGA drafted and saved/);
  assert.ok(body.answer.length >= 1000, "finished story is in the same reply");
  const record = h.calls.find(([url, method, b]) =>
    url.endsWith("/rpc/ifund_team_record_agent") && method === "POST" &&
    typeof b?.p_content === "string" && b.p_content.includes('"status":"completed"'));
  assert.ok(record, "completed dispatch record was saved owner-scoped");
  assert.match(record[2].p_content, /"receipt_path":null/,
    "stored record is the saved work itself; receipt names its id");
});

test("ambiguous campaigns: private draft saved, attaching stays the checkpoint", async () => {
  const h = harness({ campaigns: [ownCampaign, { ...ownCampaign, id: CAMP2, title: "Second Drive" }] });
  const res = await routeTeamQuestion(request("Draft my story and save it"), h.env, h.fetcher);
  const body = await res.json();
  assert.equal(body.dispatch.status, "completed");
  assert.match(body.dispatch.checkpoint, /attaching it to a campaign/);
  assert.equal(h.calls.some(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "PATCH"), false,
    "no campaign was guessed or overwritten");
});

test("strategy brief and budget check execute as saved specialist drafts", async () => {
  const h1 = harness();
  const brief = await (await routeTeamQuestion(
    request("Make me a strategy brief for my goal"), h1.env, h1.fetcher)).json();
  assert.equal(brief.dispatch.status, "completed");
  assert.equal(brief.dispatch.specialist, "polaris");
  assert.equal(brief.dispatch.receipt_url,
    `https://interplanetaryfund.com/agents?saved=${RECORD}#saved-work`);
  assert.ok(countParagraphs(brief.answer) <= 2, "2-paragraph cap holds");
  assert.match(brief.answer, /MERIDIAN drafted and saved/);

  const h2 = harness();
  const budget = await (await routeTeamQuestion(
    request("Check my budget breakdown"), h2.env, h2.fetcher)).json();
  assert.equal(budget.dispatch.status, "completed");
  assert.equal(budget.dispatch.specialist, "orbit");
  assert.match(budget.dispatch.checkpoint, /no money was moved/);
  assert.ok(countParagraphs(budget.answer) <= 2);
});

test("thank-you email draft saves via RESONANCE; sending stays a checkpoint", async () => {
  const h = harness({ campaigns: [ownCampaign] });
  const body = await (await routeTeamQuestion(
    request("Prepare a thank-you email for my supporters"), h.env, h.fetcher)).json();
  assert.equal(body.actions_performed, true);
  assert.equal(body.dispatch.status, "completed");
  assert.equal(body.dispatch.specialist, "echo");
  assert.equal(body.dispatch.receipt_path, `/agents?saved=${RECORD}#saved-work`,
    "message draft receipt opens the exact saved draft entry");
  assert.match(body.answer, new RegExp(`agents\\?saved=${RECORD}#saved-work`));
  assert.match(body.dispatch.checkpoint, /Sending still needs your go-ahead/);

  const h2 = harness({ campaigns: [ownCampaign] });
  const sent = await (await routeTeamQuestion(
    request("Send a thank-you email to my supporters"), h2.env, h2.fetcher)).json();
  assert.equal(sent.actions_performed, false);
  assert.notEqual(sent.dispatch?.status, "completed");
  assert.equal(h2.calls.some(([url]) => url.includes("ifund_communications_save")), false);
});

test("advice and money asks never produce a completed dispatch", async () => {
  const h = harness({ campaigns: [ownCampaign] });
  const advice = await (await routeTeamQuestion(
    request("How do I write a good campaign story?"), h.env, h.fetcher)).json();
  assert.equal(advice.actions_performed, false);
  assert.equal(advice.dispatch, undefined);
  assert.equal(h.calls.some(([, method]) => method === "PATCH"), false);

  // Live flaw 2026-12-16: negated action verbs in an advice request
  // ("don't create or change anything") produced a Prepared-for-MERIDIAN
  // card instead of a direct answer.
  const h3 = harness({ campaigns: [ownCampaign] });
  const tip = await (await routeTeamQuestion(
    request("Advice only, please don't create or change anything: what is one simple tip for choosing a clear campaign goal amount?"),
    h3.env, h3.fetcher)).json();
  assert.equal(tip.actions_performed, false);
  assert.equal(tip.dispatch, undefined, "advice never produces a dispatch card");
  assert.ok(countParagraphs(tip.answer) <= 2);

  const h2 = harness({ campaigns: [ownCampaign] });
  const money = await (await routeTeamQuestion(
    request("Withdraw my funds to my bank"), h2.env, h2.fetcher)).json();
  assert.equal(money.actions_performed, false);
  assert.notEqual(money.dispatch?.status, "completed");
});

test("unverified save falls back to honest prepared dispatch, never completed", async () => {
  const h = harness({ failAgentRecords: 2 });
  const res = await routeTeamQuestion(
    request("Make me a strategy brief for my goal"), h.env, h.fetcher);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.actions_performed, false);
  assert.equal(body.dispatch.status, "prepared");
  assert.equal(body.dispatch.requires_member_launch, true);
});

test("client accepts completed/needs-input receipts and drops forged ones", async () => {
  const { askIFundAgent } = await import("../apps/web/src/lib/agentQuestions.js");
  const user = { id: UID, email_confirmed_at: "2026-11-01T00:00:00Z", is_anonymous: false };
  const client = { auth: {
    getUser: async () => ({ data: { user }, error: null }),
    getSession: async () => ({ data: { session: { user, access_token: "token" } }, error: null }),
  } };
  const base = { agent: "nexus", answer: "Done.", actions_performed: true,
    inference_completed: true, consultations: [] };
  const completed = { ...base, dispatch: { kind: "chief_of_staff_dispatch",
    status: "completed", specialist: "story", tool: "Private AI campaign writing",
    workspace_path: "/agents?agent=story", receipt_path: `/workspace/campaign/${CAMP}`,
    receipt_url: "https://evil.example/steal", actions_performed: true,
    requires_member_launch: false, deliverable: "story draft",
    checkpoint: "Publishing still needs your go-ahead.", context_saved: true } };
  const ok = await askIFundAgent(client, { question: "q", agent: "nexus", ownerId: UID,
    fetcher: async () => Response.json(completed) });
  assert.equal(ok.dispatch.status, "completed");
  assert.equal(ok.dispatch.receipt_url,
    `https://interplanetaryfund.com/workspace/campaign/${CAMP}`,
    "receipt URL is rebuilt from the validated path, never trusted");
  const forged = { ...completed, dispatch: { ...completed.dispatch,
    receipt_path: "https://evil.example/steal" } };
  const dropped = await askIFundAgent(client, { question: "q", agent: "nexus", ownerId: UID,
    fetcher: async () => Response.json(forged) });
  assert.equal(dropped.dispatch, null);
  const savedWork = { ...completed, dispatch: { ...completed.dispatch,
    receipt_path: `/agents?saved=${RECORD}#saved-work` } };
  const direct = await askIFundAgent(client, { question: "q", agent: "nexus", ownerId: UID,
    fetcher: async () => Response.json(savedWork) });
  assert.equal(direct.dispatch.receipt_path, `/agents?saved=${RECORD}#saved-work`);
  const forgedSaved = { ...completed, dispatch: { ...completed.dispatch,
    receipt_path: "/agents?saved=not-a-uuid#saved-work" } };
  const droppedSaved = await askIFundAgent(client, { question: "q", agent: "nexus", ownerId: UID,
    fetcher: async () => Response.json(forgedSaved) });
  assert.equal(droppedSaved.dispatch, null, "non-UUID saved receipt is dropped");
  const needs = { ...base, actions_performed: false, dispatch: {
    kind: "chief_of_staff_dispatch", status: "needs_input", specialist: "story",
    tool: "Private AI campaign writing", workspace_path: "/agents?agent=story",
    actions_performed: false, requires_member_launch: false,
    checkpoint: "One step needs you." } };
  const waiting = await askIFundAgent(client, { question: "q", agent: "nexus", ownerId: UID,
    fetcher: async () => Response.json(needs) });
  assert.equal(waiting.dispatch.status, "needs_input");
});

test("completed dispatch history renders the saved draft, never raw JSON", async () => {
  const { displayTeamHistoryContent } = await import("../apps/web/src/lib/teamHistoryContent.mjs");
  const shown = displayTeamHistoryContent(JSON.stringify({ chief_of_staff_dispatch: {
    kind: "chief_of_staff_dispatch", status: "completed", specialist: "polaris",
    deliverable: "strategy brief draft", receipt_path: "/strategy",
    checkpoint: "Nothing has been published or sent.",
    result: { deliverable: "strategy brief draft", draft_text: "Start with the goal in one sentence." },
  } }));
  assert.match(shown, /Done by MERIDIAN/);
  assert.match(shown, /Start with the goal/);
  assert.doesNotMatch(shown, /chief_of_staff_dispatch|draft_text/);
});

test("single-agent UI: ZENITH chat, team roster, no picker, one team permission", async () => {
  const { readFileSync } = await import("node:fs");
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const messaging = read("../apps/web/src/pages/Messaging.jsx");
  assert.match(messaging, /agent="nexus"/);
  assert.doesNotMatch(messaging, /Choose an agent|openAgent|AGENT_ORDER/);
  const chat = read("../apps/web/src/components/agents/MemberAgentChat.jsx");
  assert.match(chat, /const selected = "nexus"/);
  assert.match(chat, /Chat with ZENITH/);
  assert.match(chat, /AgentTeamRoster/);
  assert.match(chat, /One permission covers ZENITH and the whole specialist team/);
  const panel = read("../apps/web/src/components/agents/AgentSidePanel.jsx");
  assert.match(panel, /const identity = "nexus"/);
  assert.doesNotMatch(panel, /Switch agent|ifund-agent-panel-choices/);
  const board = read("../apps/web/src/pages/AgentsTeam.jsx");
  assert.doesNotMatch(board, /Who should answer|Pick a specialist|select a specialist yourself/);
  assert.match(board, /const agentMode="nexus"/);
  assert.match(board, /Your team behind ZENITH/);
  assert.match(board, /One AI permission covers ZENITH and the whole team/);
  const roster = read("../apps/web/src/components/agents/AgentTeamRoster.jsx");
  assert.match(roster, /You chat with ZENITH — one agent, one conversation, no picking who to ask/);
  assert.match(roster, /One AI permission covers ZENITH and the whole specialist team/);
  assert.match(roster, /money movement/);
  assert.match(roster, /optional shortcuts — ask ZENITH here/);
  const consent = read("../apps/web/src/components/permissions/AIPermissionPreferences.jsx");
  assert.match(consent, /a grant\n\/\/ for ZENITH is a grant for every IFund specialist/);
  assert.match(consent, /never grant access agent by agent/);
  // History is one ZENITH thread; specialist attribution stays on items.
  const { groupMemberAgentHistory } = await import("../apps/web/src/lib/memberAgentHistory.mjs");
  const grouped = groupMemberAgentHistory([
    { event_key: "11111111-1111-4111-8111-111111111111", speaker: "agent", agent_id: "story", content: "Draft saved.", recorded_at: "2026-12-15T00:01:00Z" },
    { event_key: "22222222-2222-4222-8222-222222222222", speaker: "user", agent_id: "nexus", content: "Draft my story", recorded_at: "2026-12-15T00:00:00Z" },
  ]);
  assert.deepEqual(Object.keys(grouped), ["nexus"]);
  assert.equal(grouped.nexus.length, 2);
  assert.equal(grouped.nexus[1].agent, "story");
});

test("Terms v6 acceptance fixture: dispatch still executes and saves", async () => {
  const h = harness({ campaigns: [ownCampaign], termsVersion: "2026-12-17-v6" });
  const res = await routeTeamQuestion(request("Draft my story and save it"), h.env, h.fetcher);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.actions_performed, true);
  assert.equal(body.dispatch.status, "completed");
  const termsCall = h.calls.find(([url]) => url.includes("/ifund_legal_acceptances?"));
  assert.ok(termsCall, "legal acceptance was checked");
  assert.match(termsCall[0], /2026-12-17-v6/, "v6 accepted alongside v5");
});
