// Hosted fallback routing (owner decision 2026-12-13): a configured but
// unreachable self-hosted/local endpoint must fall back to hosted Workers
// AI on every text-LLM route; endpoint unset -> hosted serves; neither
// available -> the existing 503/unconfigured behaviour is unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeTeamQuestion } from "../worker/agents/teamQuestion.js";
import { processAgentOpsTick } from "../worker/agents/opsAutonomy.js";
import { routeMissionPlan } from "../worker/missions/plan.js";
import { routeStudioStatusRequest } from "../worker/studioRoutes.js";
import weeklyResearch from "../worker/training/weeklyAgentResearch.js";

const ENDPOINT = "http://localhost:11434/v1";
const hosted = (calls) => ({
  run: async (model, input) => {
    calls.push({ model, input });
    return { response: "Hosted answer." };
  },
});

async function withFailingLocalFetch(fn) {
  const original = globalThis.fetch;
  const localCalls = [];
  globalThis.fetch = async (url, options) => {
    localCalls.push(String(url));
    throw new Error("connection refused");
  };
  try {
    return await fn(localCalls);
  } finally {
    globalThis.fetch = original;
  }
}

test("all seven text routes go through the provider layer, never direct env.AI", () => {
  const files = [
    "worker/agents/strategy.js",
    "worker/agents/teamQuestion.js",
    "worker/agents/communications.js",
    "worker/agents/opsAutonomy.js",
    "worker/missions/plan.js",
    "worker/studioRoutes.js",
    "worker/training/weeklyAgentResearch.js",
  ];
  for (const file of files) {
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    assert.match(source, /runTextModel/, file);
    assert.match(source, /isTextLlmAvailable/, file);
    assert.doesNotMatch(source, /env\.AI\.run|env\.AI\?\.run/, file);
  }
});

test("team status: hosted available counts as configured in every endpoint state", async () => {
  const status = (env) =>
    routeTeamQuestion(
      new Request("https://ifund.test/api/agents/team/status"),
      { IFUND_TEAM_QUESTIONS_ENABLED: "enabled", ...env },
    ).then((r) => r.json());
  assert.equal((await status({ AI: hosted([]) })).configured, true);
  assert.equal(
    (await status({ AI: hosted([]), IFUND_LLM_ENDPOINT: ENDPOINT })).configured,
    true,
  );
  assert.equal((await status({ IFUND_LLM_ENDPOINT: ENDPOINT })).configured, true);
  assert.equal((await status({})).configured, false);
  // Neither available: question gate keeps its existing 503.
  const denied = await routeTeamQuestion(
    new Request("https://ifund.test/api/agents/team/question", { method: "POST" }),
    { IFUND_TEAM_QUESTIONS_ENABLED: "enabled" },
  );
  assert.equal(denied.status, 503);
});

test("studio status: aiEnabled follows hosted availability", async () => {
  const uid = "a09c3b82-1758-454d-912c-e69ea4136daa";
  const fetcher = async (url) => {
    if (String(url).endsWith("/auth/v1/user"))
      return Response.json({ id: uid, app_metadata: { role: "super_admin" } });
    if (String(url).endsWith("/rpc/ifund_current_user_is_verified_super_admin"))
      return Response.json(true);
    return Response.json([]);
  };
  const base = {
    IFUND_STUDIO_ENABLED: "enabled",
    IFUND_STUDIO_AI_ENABLED: "enabled",
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
  };
  const status = (env) =>
    routeStudioStatusRequest(
      new Request("https://ifund.test/api/studio/status", {
        headers: { authorization: "Bearer test" },
      }),
      { ...base, ...env },
      fetcher,
    ).then((r) => r.json());
  assert.equal((await status({ AI: hosted([]) })).aiEnabled, true);
  assert.equal(
    (await status({ AI: hosted([]), IFUND_LLM_ENDPOINT: ENDPOINT })).aiEnabled,
    true,
  );
  assert.equal((await status({})).aiEnabled, false);
});

test("missions plan: failing local endpoint falls back to hosted and serves 200", async () => {
  const owner = "1c00c40e-7722-4d1a-8edc-2d234a440cbf";
  const mission = "c92c15ba-9a4a-4f24-a5c2-4a01d98653a9";
  const fetcher = async (location) => {
    const u = new URL(location);
    if (u.pathname === "/auth/v1/user")
      return Response.json({ id: owner, email_confirmed_at: "2026-11-20T11:00:00Z", is_anonymous: false });
    if (u.pathname.endsWith("ifund_current_account_is_active") ||
        u.pathname.endsWith("ifund_current_user_has_current_terms"))
      return Response.json(true);
    if (u.pathname === "/rest/v1/ifund_ai_permission_preferences")
      return Response.json([{ owner_id: owner, allow_ai_campaign_drafts: true, allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (u.pathname === "/rest/v1/ifund_missions")
      return Response.json([{ id: mission, owner_id: owner, original_prompt: "Create a garden plan", goal_type: "community", desired_outcome: "A community garden", summary: "", status: "draft", revision: 1 }]);
    if (u.pathname.endsWith("ifund_reserve_agent_question"))
      return Response.json({ state: "reserved", allowed: true, remaining: 4 });
    if (u.pathname.endsWith("ifund_complete_agent_question")) return Response.json(true);
    if (u.pathname.endsWith("ifund_release_agent_question")) return Response.json(true);
    return Response.json({ error: "unexpected" }, { status: 500 });
  };
  const calls = [];
  const env = {
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_qa_only",
    IFUND_WHAT_IF_AI_ENABLED: "enabled",
    IFUND_LLM_ENDPOINT: ENDPOINT,
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return { response: JSON.stringify({
          summary: "Plan a garden carefully", fundraising: false,
          steps: [
            { title: "Ask your community", detail: "Find volunteers", agent: "pulse" },
            { title: "Survey available sites", detail: "Document possible locations", agent: "discover" },
          ] }) };
      },
    },
  };
  const request = () => new Request("https://ifund.test/api/missions/plan", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test" },
    body: JSON.stringify({ mission_id: mission, request_id: "5cd804c8-d22a-4933-83f5-9b37e065677e", revision: 1 }),
  });
  await withFailingLocalFetch(async (localCalls) => {
    const result = await routeMissionPlan(request(), env, fetcher);
    assert.equal(result.status, 200);
    assert.equal(calls.length, 1);
    assert.ok(localCalls.some((u) => u.startsWith(ENDPOINT)));
  });
  // Neither available: existing 503 unchanged.
  const neither = await routeMissionPlan(request(), {
    IFUND_WHAT_IF_AI_ENABLED: "enabled",
  }, fetcher);
  assert.equal(neither.status, 503);
});

test("ops autonomy: failing local endpoint falls back to hosted; neither is unconfigured", async () => {
  const uuid = "11111111-1111-4111-8111-111111111111";
  const calls = [];
  const env = {
    IFUND_OPS_AUTONOMY_ENABLED: "enabled",
    IFUND_OPS_BOT_TOKEN: "a".repeat(64),
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "public-test",
    IFUND_LLM_ENDPOINT: ENDPOINT,
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return { response: "Source-backed advice, verified assumptions and safe next steps." };
      },
    },
  };
  const fetcher = async (url) => {
    const name = url.split("/").at(-1);
    if (name === "ifund_ops_bot_claim")
      return Response.json({ state: "claimed", run_id: uuid,
        message_id: "22222222-2222-4222-8222-222222222222",
        message: "Please review the story and campaign budget", event_type: "assignment" });
    if (name === "ifund_ops_bot_complete") return Response.json({ state: "completed", saved: 3 });
    if (name === "ifund_ops_bot_fail") return Response.json(true);
    throw Error("Unexpected RPC");
  };
  await withFailingLocalFetch(async () => {
    const result = await processAgentOpsTick(env, fetcher);
    assert.equal(result.state, "completed");
    assert.equal(calls.length, 3);
  });
  const { AI, IFUND_LLM_ENDPOINT, ...neither } = env;
  assert.deepEqual(await processAgentOpsTick(neither, fetcher), { state: "unconfigured" });
});

test("weekly research: failing local endpoint falls back to hosted and completes", async () => {
  const updates = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            run: async () => { updates.push({ sql, args }); },
            all: async () => ({ results: [] }),
            first: async () =>
              sql.includes("research_manual_daily") ? { requests: 1 }
              : sql.includes("insert into public_research") ? { attempts: 1 }
              : null,
          };
        },
        run: async () => { updates.push({ sql, args: [] }); },
        all: async () => ({ results: [] }),
      };
    },
  };
  const calls = [];
  const env = {
    DB: db,
    IFUND_LLM_ENDPOINT: ENDPOINT,
    AI: {
      run: async (model) => {
        calls.push(model);
        return { response: JSON.stringify({ summary: "Evidence summary.", candidates: [] }) };
      },
    },
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith(ENDPOINT)) throw new Error("connection refused");
    return new Response(
      "<html><body>" + "Authoritative fundraising guidance with evidence. ".repeat(20) + "</body></html>",
      { headers: { "content-type": "text/html" } },
    );
  };
  try {
    let pending;
    await weeklyResearch.scheduled({}, env, { waitUntil: (p) => { pending = p; } });
    await pending;
  } finally {
    globalThis.fetch = original;
  }
  // #488: three pending agents per tick, one hosted inference each (no evaluator call).
  assert.equal(calls.length, 3);
  assert.ok(updates.some((u) => u.sql.includes("status='complete'")));
});

import { storyRoute } from "../worker/agents/story.js";

test("workforce policy disabled/expired falls back to legacy hosted Story instead of 503", async () => {
  const uid = "11111111-1111-4111-8111-111111111111";
  const rid = "22222222-2222-4222-8222-222222222222";
  const suggestion = {
    titles: ["A", "B", "C", "D", "E"],
    summaries: ["One", "Two"],
    story: "The classroom supplies campaign tells organizers how supplies reach classrooms and how every contribution changes a student's learning. " +
      "Organizers explain the verified barrier, the specific need and the measurable impact they can show backers. ".repeat(6).trim() +
      "\n\nSupporters can follow updates here as the campaign grows. " +
      "Every contribution and share helps classrooms get the supplies students need to learn. ".repeat(6).trim(),
    image_prompt: "A mission-specific scene.",
  };
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const name = String(url).split("/").pop().split("?")[0];
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ name, body });
    if (name === "user")
      return Response.json({ id: uid, email_confirmed_at: "2026-01-01" });
    if (String(url).includes("/ifund_ai_permission_preferences"))
      return Response.json([{ owner_id: uid, allow_ai_campaign_drafts: true, allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (name === "ifund_current_account_is_active") return Response.json(true);
    if (name === "ifund_story_context")
      return Response.json({ campaign: null, research: null });
    if (name === "ifund_workforce_snapshot")
      return Response.json({
        environment: "production",
        // Expired free-plan verification surfaces exactly like this.
        policy: { enabled: false },
        implementations: [],
      });
    if (name === "ifund_story_begin")
      return Response.json({ state: "claimed", lease: rid });
    if (name === "ifund_story_finish")
      return Response.json({ id: rid, status: "draft", payload: body.p_result });
    throw Error("Unexpected endpoint " + name);
  };
  let inference = 0;
  const response = await storyRoute(
    new Request("https://ifund.test/api/agents/story/drafts", {
      method: "POST",
      headers: { authorization: "Bearer test", "content-type": "application/json" },
      body: JSON.stringify({ details: "Our community needs school supplies.", request_id: rid }),
    }),
    {
      SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "public-key",
      IFUND_STORY_ENABLED: "enabled",
      IFUND_STORY_AI_ENABLED: "enabled",
      IFUND_WORKFORCE_ENABLED: "enabled",
      IFUND_WORKFORCE_EXECUTOR_KEY: "e".repeat(64),
      AI: { run: async (model) => {
        inference++;
        assert.equal(model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
        return { response: suggestion };
      } },
    },
    fetcher,
  );
  assert.equal(response.status, 201);
  assert.equal(inference, 1);
  assert.ok(calls.some((c) => c.name === "ifund_story_begin"));
  assert.ok(calls.some((c) => c.name === "ifund_story_finish"));
  assert.ok(!calls.some((c) => c.name === "ifund_workforce_begin"));
});
