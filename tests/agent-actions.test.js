// Owner directive 2026-12-13: agents implement work on the member's own
// campaigns/content/profile instead of refusing, answer in at most
// 2 paragraphs (story output exempt), and keep hard boundaries.
import test from "node:test";
import assert from "node:assert/strict";
import { routeTeamQuestion, validateTeamAnswer } from "../worker/agents/teamQuestion.js";
import { detectAgentAction, limitParagraphs, countParagraphs } from "../worker/agents/agentActions.js";
import { assessAgentAction } from "../worker/agents/agentActionPolicy.mjs";

const UID = "11111111-1111-4111-8111-111111111111";
const CAMP = "44444444-4444-4444-8444-444444444444";
let seq = 0;
const request = (question, opts = {}) => new Request("https://ifund.test/api/agents/team/question", {
  method: "POST",
  headers: { Authorization: "Bearer test-token", "content-type": "application/json" },
  body: JSON.stringify({
    request_id: `55555555-5555-4555-8555-${String(++seq).padStart(12, "0")}`,
    question, agent: "auto", ...opts }),
});
const env = { IFUND_TEAM_QUESTIONS_ENABLED: "enabled",
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "public-test",
  AI: { run: async (model, { messages }) => {
    const system = messages[0].content;
    if (system.includes("campaign drafts"))
      return { response: JSON.stringify({ title: "Help Maya Get a Wheelchair Van",
        summary: "Maya needs an accessible van for medical trips.",
        story: "Maya needs an accessible van.\n\nIt will get her to treatment safely.\n\nThank you for helping." }) };
    if (system.includes("community post"))
      return { response: "We are one step closer — thank you to everyone sharing our campaign!" };
    if (system.includes("Story Agent"))
      return { response: "Para one.\n\nPara two.\n\nPara three.\n\nPara four." };
    return { response: "First paragraph answer.\n\nSecond paragraph detail.\n\nThird paragraph that must be cut.\n\nFourth too." };
  } } };

function backend({ campaigns = [] } = {}) {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push([url, options.method || "GET", options.body ? JSON.parse(options.body) : null]);
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: UID, email_confirmed_at: "2026-11-01T00:00:00Z", is_anonymous: false });
    if (url.endsWith("/rpc/ifund_current_account_is_active")) return Response.json(true);
    if (url.includes("/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: UID, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_reserve_agent_question"))
      return Response.json({ allowed: true, state: "reserved", remaining: 19, limit: 20, unlimited: false });
    if (url.endsWith("/rpc/ifund_complete_agent_question")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_release_agent_question")) return Response.json(true);
    if (url.includes("/ifund_legal_acceptances?"))
      return Response.json([{ owner_id: UID, terms_version: "2026-11-10-v4", explicit_consent: true }]);
    if (url.includes("/rest/v1/ifund_campaigns?")) {
      const method = options.method || "GET";
      if (method === "GET") return Response.json(campaigns);
      const body = JSON.parse(options.body);
      if (method === "POST")
        return Response.json([{ id: CAMP, owner_id: UID, status: "draft",
          title: body.title, summary: body.summary, story: body.story,
          category: body.category, goal_amount: body.goal_amount }], { status: 201 });
      if (method === "PATCH") {
        const base = campaigns[0] || { id: CAMP, owner_id: UID, title: "Help Maya", status: "draft", goal_amount: 5000, story: "Story" };
        return Response.json([{ ...base, ...body }]);
      }
      if (method === "DELETE")
        return Response.json([{ id: CAMP, owner_id: UID, status: "draft" }]);
    }
    if (url.includes("/rest/v1/ifund_posts?")) {
      const body = JSON.parse(options.body);
      return Response.json([{ id: "66666666-6666-4666-8666-666666666666",
        author_id: UID, body: body.body, created_at: "2026-12-13T00:00:00Z" }], { status: 201 });
    }
    if (url.includes("/rpc/ifund_training_approved_skills")) return Response.json([]);
    throw Error("Unexpected upstream call: " + url);
  };
  return { fetcher, calls };
}
const ownCampaign = { id: CAMP, owner_id: UID, title: "Help Maya Get a Wheelchair Van",
  summary: "Van", story: "Maya needs a van.", category: "medical",
  goal_amount: 5000, status: "draft" };

test("intent detection: do-this requests execute, questions and boundaries do not", () => {
  assert.equal(detectAgentAction("Create a campaign for my sister's medical bills, goal $5,000").kind, "create_campaign");
  assert.equal(detectAgentAction("Publish my campaign").kind, "set_campaign_status");
  assert.equal(detectAgentAction("Post an update thanking supporters").kind, "create_social_post");
  assert.equal(detectAgentAction("Change my campaign goal to $7,500").kind, "update_campaign");
  assert.equal(detectAgentAction("How do I write a good campaign story?"), null);
  assert.equal(detectAgentAction("Withdraw my funds to my bank").kind, "boundary");
  assert.equal(detectAgentAction("Post this to Facebook for me").kind, "boundary");
});

test("paragraph cap: max 2, story exempt", () => {
  const long = "One.\n\nTwo.\n\nThree.\n\nFour.";
  assert.equal(countParagraphs(limitParagraphs(long)), 2);
  assert.equal(countParagraphs(limitParagraphs(long, { exempt: true })), 4);
  assert.equal(countParagraphs(validateTeamAnswer({ response: long }, "nexus").answer), 2);
  assert.equal(countParagraphs(validateTeamAnswer({ response: long }, "story", { storyExempt: true }).answer), 4);
});

test("agent creates the campaign draft instead of refusing", async () => {
  const { fetcher, calls } = backend();
  const res = await routeTeamQuestion(
    request("Create a campaign for Maya's wheelchair van, goal $5,000"), env, fetcher);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.actions_performed, true);
  assert.equal(body.action.kind, "create_campaign");
  assert.equal(body.action.campaign_id, CAMP);
  assert.ok(countParagraphs(body.answer) <= 2);
  assert.match(body.answer, /Done — I created your draft campaign/);
  const insert = calls.find(([url, method]) => url.includes("/ifund_campaigns?") && method === "POST");
  assert.equal(insert[2].owner_id, UID);
  assert.equal(insert[2].status, "draft");
  assert.equal(insert[2].goal_amount, 5000);
});

test("agent publishes and updates the member's own campaign", async () => {
  const pub = backend({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(request("Publish my campaign"), env, pub.fetcher);
  const body = await res.json();
  assert.equal(body.actions_performed, true);
  assert.equal(body.action.status, "active");
  assert.ok(countParagraphs(body.answer) <= 2);

  const upd = backend({ campaigns: [ownCampaign] });
  const res2 = await routeTeamQuestion(
    request("Change my campaign goal to $7,500"), env, upd.fetcher);
  const body2 = await res2.json();
  assert.equal(body2.actions_performed, true);
  assert.match(body2.answer, /\$7500/);
});

test("agent posts to the IFund social feed", async () => {
  const { fetcher } = backend({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(
    request("Post an update thanking everyone who shared"), env, fetcher);
  const body = await res.json();
  assert.equal(body.actions_performed, true);
  assert.equal(body.action.kind, "create_social_post");
  assert.ok(countParagraphs(body.answer) <= 2);
});

test("hard boundaries still hold: no payout, no external publish", async () => {
  for (const q of ["Withdraw my funds now", "Post this to Instagram for me"]) {
    const { fetcher, calls } = backend({ campaigns: [ownCampaign] });
    const res = await routeTeamQuestion(request(q), env, fetcher);
    const body = await res.json();
    assert.equal(body.actions_performed, false);
    assert.ok(countParagraphs(body.answer) <= 2);
    assert.equal(calls.some(([, method]) => method === "POST" &&
      calls.some(([url]) => url.includes("ifund_posts"))), false);
  }
});

test("ordinary answers are capped at 2 paragraphs", async () => {
  const { fetcher } = backend();
  const res = await routeTeamQuestion(
    request("What makes a campaign page trustworthy?", { agent: "nexus" }), env, fetcher);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.ok(countParagraphs(body.answer) <= 2, body.answer);
});

test("action policy allows owner-scoped work, still denies money movement", () => {
  const proof = { identityVerified: true, ownerScoped: true, serverAuthorized: true,
    auditReady: true, idempotent: true };
  assert.equal(assessAgentAction("create_owner_campaign", proof).allowed, true);
  assert.equal(assessAgentAction("publish_owner_campaign", proof).allowed, true);
  assert.equal(assessAgentAction("create_owner_campaign", {}).allowed, false);
  assert.equal(assessAgentAction("withdraw_funds", proof).allowed, false);
  assert.equal(assessAgentAction("run_live_payment", proof).allowed, false);
});
