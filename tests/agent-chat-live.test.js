import test from "node:test";
import assert from "node:assert/strict";
import { routeTeamQuestion } from "../worker/agents/teamQuestion.js";
import { CHAT_AGENT_IDS } from "../apps/web/src/lib/agentRoster.mjs";

// Owner directive 2026-12-12: every agent listed in the site chat must
// actually respond live. Each roster id is driven through the real route
// (mocked Supabase + Workers AI) and must answer as itself.
const UID = "11111111-1111-4111-8111-111111111111";
const env = {
  IFUND_TEAM_QUESTIONS_ENABLED: "enabled",
  IFUND_TEAM_CONTEXT_ENABLED: "enabled",
  IFUND_WORKFORCE_EXECUTOR_KEY: "a".repeat(64),
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "public-test",
  AI: { run: async () => ({ response: "A helpful advisory answer with concrete next steps." }) },
};
const fetcher = async (url) => {
  if (url.endsWith("/auth/v1/user")) return Response.json({ id: UID, is_anonymous: false });
  if (url.endsWith("/rpc/ifund_current_account_is_active")) return Response.json(true);
  if (url.includes("/ifund_ai_permission_preferences?"))
    return Response.json([{ owner_id: UID, allow_ai_campaign_drafts: true,
      allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
  if (url.endsWith("/rpc/ifund_reserve_agent_question"))
    return Response.json({ allowed: true, state: "reserved", remaining: 19, unlimited: false });
  if (url.endsWith("/rpc/ifund_complete_agent_question") ||
      url.endsWith("/rpc/ifund_release_agent_question")) return Response.json(true);
  if (url.endsWith("/rpc/ifund_team_recent")) return Response.json([]);
  if (url.includes("/rpc/ifund_team_record_"))
    return Response.json("44444444-4444-4444-8444-444444444444");
  if (url.endsWith("/rpc/ifund_training_approved_skills")) return Response.json([]);
  throw Error("unexpected upstream " + url);
};

test("status names every live chat agent, and none when unconfigured", async () => {
  const live = await routeTeamQuestion(
    new Request("https://ifund.test/api/agents/team/status"), env, fetcher);
  const body = await live.json();
  assert.equal(body.configured, true);
  assert.equal(body.chat, "live");
  assert.deepEqual([...body.agents].sort(), [...CHAT_AGENT_IDS].sort());

  const off = await routeTeamQuestion(
    new Request("https://ifund.test/api/agents/team/status"), {}, fetcher);
  const offBody = await off.json();
  assert.equal(offBody.configured, false);
  assert.equal(offBody.chat, "unavailable");
  assert.deepEqual(offBody.agents, []);
});

test("every roster agent answers live as itself", async () => {
  let n = 0;
  for (const agent of CHAT_AGENT_IDS) {
    n += 1;
    const request = new Request("https://ifund.test/api/agents/team/question", {
      method: "POST",
      headers: { Authorization: "Bearer test.member.jwt", "content-type": "application/json" },
      body: JSON.stringify({
        request_id: `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
        question: "Help me plan outreach, budget and story for my goal",
        agent,
      }),
    });
    const response = await routeTeamQuestion(request, env, fetcher);
    const body = await response.json();
    assert.equal(response.status, 200, `${agent}: ${body.error || ""}`);
    assert.equal(body.agent, agent);
    assert.equal(body.inference_completed, true);
    assert.equal(body.actions_performed, false);
    assert.ok(body.answer.trim().length > 0);
  }
});
