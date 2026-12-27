// Owner directive 2026-12-13: agents implement work on the member's own
// campaigns/content/profile instead of refusing, answer in at most
// 2 paragraphs (story output exempt), and keep hard boundaries.
import test from "node:test";
import assert from "node:assert/strict";
import { routeTeamQuestion, validateTeamAnswer } from "../worker/agents/teamQuestion.js";
import { detectAgentAction, limitParagraphs, countParagraphs, isAdviceQuestion, isStoryGenerationRequest, isVerbatimEcho, stripFalseActionClaims, stripUngroundedContext, campaignLink, extractPurpose } from "../worker/agents/agentActions.js";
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
    if (system.includes("You are SAGA"))
      return { response: "Para one.\n\nPara two.\n\nPara three.\n\nPara four." };
    return { response: "First paragraph answer.\n\nSecond paragraph detail.\n\nThird paragraph that must be cut.\n\nFourth too." };
  } } };

function backend({ campaigns = [] } = {}) {
  // Simulate a persistent, owner-scoped database: independent GET after a
  // write must return committed data, not the stale input fixture or PATCH echo.
  const state=campaigns.map(row=>({...row}));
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
      const params=new URL(url).searchParams;
      const matches=row=>["id","owner_id","status"].every(key=>{
        const filter=params.get(key);
        return !filter || (filter.startsWith("eq.")&&String(row[key])===filter.slice(3));
      });
      if (method === "GET") return Response.json(state.filter(matches));
      if (method === "POST") {
        const body = JSON.parse(options.body);
        const created={id:CAMP,owner_id:UID,status:"draft",title:body.title,summary:body.summary,story:body.story,
          category:body.category,goal_amount:body.goal_amount};
        state.push(created);
        return Response.json([created],{status:201});
      }
      if (method === "PATCH") {
        const body = JSON.parse(options.body);
        const updated=[];
        for(let i=0;i<state.length;i++) if(matches(state[i])) {
          state[i]={...state[i],...body};updated.push(state[i]);
        }
        return Response.json(updated);
      }
      if (method === "DELETE") {
        const deleted=state.filter(matches);
        for(let i=state.length-1;i>=0;i--)if(matches(state[i]))state.splice(i,1);
        return Response.json(deleted);
      }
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
  assert.equal(detectAgentAction("Post this to Facebook for me").kind, "queue_external_publish");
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

test("hard boundaries still hold: no payout, external publish only queued for approval", async () => {
  for (const q of ["Withdraw my funds now", "Post this to Instagram for me"]) {
    const { fetcher, calls } = backend({ campaigns: [ownCampaign] });
    const res = await routeTeamQuestion(request(q), env, fetcher);
    const body = await res.json();
    if (q.startsWith("Withdraw")) assert.equal(body.actions_performed, false);
    else assert.equal(body.action?.published, false);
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

// --- Live-verification flaw regressions (2026-12-13) ---------------------

test("flaw 1: create-campaign receipt includes the campaign link", async () => {
  const { fetcher } = backend();
  const res = await routeTeamQuestion(
    request("Create a campaign for Maya's wheelchair van, goal $5,000"), env, fetcher);
  const body = await res.json();
  assert.equal(body.action.campaign_path, `/workspace/campaign/${CAMP}`);
  assert.equal(body.action.campaign_url,
    `https://interplanetaryfund.com/workspace/campaign/${CAMP}`);
  assert.ok(body.answer.includes(body.action.campaign_url), body.answer);
  assert.ok(countParagraphs(body.answer) <= 2);
  // Published campaigns link to the public page instead.
  assert.equal(campaignLink(CAMP, "active").campaign_path, `/campaign/${CAMP}`);
  const pub = backend({ campaigns: [ownCampaign] });
  const pubBody = await (await routeTeamQuestion(
    request("Publish my campaign"), env, pub.fetcher)).json();
  assert.equal(pubBody.action.campaign_url,
    `https://interplanetaryfund.com/campaign/${CAMP}`);
  assert.ok(pubBody.answer.includes(pubBody.action.campaign_url), pubBody.answer);
});

test("flaw 2: summary/story are authored, never the request echoed back", async () => {
  const brief = "Create a campaign for Maya's wheelchair van for medical trips, goal $5,000";
  // Model echoes the request verbatim in every field.
  const echoEnv = { ...env, AI: { run: async () => ({ response: JSON.stringify({
    title: brief, summary: brief, story: brief }) }) } };
  const echo = backend();
  const echoBody = await (await routeTeamQuestion(request(brief), echoEnv, echo.fetcher)).json();
  assert.equal(echoBody.actions_performed, true);
  const echoInsert = echo.calls.find(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "POST")[2];
  for (const field of ["title", "summary", "story"]) {
    assert.notEqual(echoInsert[field], brief, field);
    assert.equal(isVerbatimEcho(echoInsert[field], brief), false, field);
    assert.ok(!echoInsert[field].includes("Create a campaign"), field);
  }
  assert.match(echoInsert.summary, /raising support for Maya's wheelchair van/);
  assert.ok(countParagraphs(echoInsert.story) >= 3, echoInsert.story);
  assert.match(echoInsert.story, /Thank you for reading/);

  // Generation unavailable entirely: authored fallback still saves prose.
  const downEnv = { ...env, AI: { run: async () => { throw Error("ai_down"); } } };
  const down = backend();
  const downBody = await (await routeTeamQuestion(request(brief), downEnv, down.fetcher)).json();
  assert.equal(downBody.actions_performed, true);
  const downInsert = down.calls.find(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "POST")[2];
  assert.equal(isVerbatimEcho(downInsert.summary, brief), false);
  assert.equal(isVerbatimEcho(downInsert.story, brief), false);
  assert.match(downInsert.summary, /\$5,000/);
});

test("flaw 2: summary/story updates reject echoing generation", async () => {
  const brief = "Rewrite my campaign summary about Maya needing a wheelchair van for medical trips";
  const echoEnv = { ...env, AI: { run: async () => ({ response: brief }) } };
  const upd = backend({ campaigns: [ownCampaign] });
  const body = await (await routeTeamQuestion(request(brief), echoEnv, upd.fetcher)).json();
  assert.equal(body.actions_performed, true);
  const patch = upd.calls.find(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "PATCH")[2];
  assert.equal(isVerbatimEcho(patch.summary, brief), false);
  assert.ok(!patch.summary.includes("Rewrite my campaign"), patch.summary);

  const storyBrief = "Write a story for my campaign about Maya needing a wheelchair van";
  const storyEchoEnv = { ...env, AI: { run: async () => ({ response: storyBrief }) } };
  const story = backend({ campaigns: [ownCampaign] });
  const storyBody = await (await routeTeamQuestion(
    request(storyBrief), storyEchoEnv, story.fetcher)).json();
  assert.equal(storyBody.actions_performed, true);
  const storyPatch = story.calls.find(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "PATCH")[2];
  assert.equal(isVerbatimEcho(storyPatch.story, storyBrief), false);
  assert.ok(countParagraphs(storyPatch.story) >= 3, storyPatch.story);
});

test("flaw 3: advice questions are advice, never executed changes", () => {
  for (const q of [
    "What title should I use for my campaign?",
    "Should I update my campaign title to \"Help Maya\"?",
    "Can you suggest a better title for my campaign?",
    "I need advice on updating my campaign title to \"Help Maya\"",
    "What do you think about changing my campaign summary?",
    "How do I write a good campaign story?",
    "Would a shorter summary help my campaign?",
  ]) {
    assert.equal(isAdviceQuestion(q), true, q);
    assert.equal(detectAgentAction(q), null, q);
  }
  // Explicit do-this requests still execute.
  assert.equal(detectAgentAction("Update my campaign title to \"Help Maya\"").kind, "update_campaign");
  assert.equal(detectAgentAction("Can you create a campaign for Maya's van?").kind, "create_campaign");
  assert.equal(isStoryGenerationRequest("How do I write a good story?"), false);
  assert.equal(isStoryGenerationRequest("Write a story for my campaign"), true);
});

test("flaw 3: false action claims are stripped and replies stay within 2 paragraphs", async () => {
  const invented = "I updated your title to \"Help Maya Get a Van\" for your wheelchair fundraiser.\n" +
    "A clear title names who it helps and what they need.\n" +
    "Keep it short enough to read at a glance.";
  const stripped = stripFalseActionClaims(invented);
  assert.ok(!/I updated your title/.test(stripped), stripped);
  assert.match(stripped, /A clear title names/);
  const validated = validateTeamAnswer({ response: invented }, "story");
  assert.equal(validated.actions_performed, false);
  assert.ok(!/I updated/.test(validated.answer), validated.answer);
  assert.ok(countParagraphs(validated.answer) <= 2, validated.answer);
  // Single-newline line breaks count as visible paragraphs.
  assert.ok(countParagraphs(limitParagraphs("One.\nTwo.\nThree.")) <= 2);

  // End to end: an advice question whose model reply invents an update
  // and runs to 3 paragraphs comes back as capped advice, no writes.
  const lyingEnv = { ...env, AI: { run: async () => ({ response:
    "I updated your title to \"Help Maya\" based on your van campaign.\n\n" +
    "A strong title is specific and warm.\n\nKeep it under eight words." }) } };
  const { fetcher, calls } = backend({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(
    request("What title should I use for my campaign?", { agent: "story" }),
    lyingEnv, fetcher);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.actions_performed, false);
  assert.ok(!/I updated your title/.test(body.answer), body.answer);
  assert.ok(countParagraphs(body.answer) <= 2, body.answer);
  assert.equal(calls.some(([url, method]) =>
    url.includes("ifund_campaigns") && method !== "GET"), false);
});


test("live regression 2026-12-13: exact tool-library draft is authored and linked", async () => {
  const brief = "Create a draft campaign for a neighborhood tool library, goal $500";
  assert.equal(extractPurpose(brief), "a neighborhood tool library");
  const action = detectAgentAction(brief);
  assert.equal(action.kind, "create_campaign");
  assert.equal(action.goal, 500);

  for (const ai of [
    { run: async () => ({ response: JSON.stringify({
      title: "a draft campaign for a neighborhood tool library, goal .",
      summary: "a draft campaign for a neighborhood tool library, goal .",
      story: "a draft campaign for a neighborhood tool library, goal .",
    }) }) },
    { run: async () => { throw Error("ai_down"); } },
  ]) {
    const { fetcher, calls } = backend();
    const body = await (await routeTeamQuestion(
      request(brief), { ...env, AI: ai }, fetcher)).json();
    assert.equal(body.actions_performed, true);
    assert.equal(body.action.campaign_path, `/workspace/campaign/${CAMP}`);
    assert.equal(body.action.campaign_url,
      `https://interplanetaryfund.com/workspace/campaign/${CAMP}`);
    assert.ok(body.answer.includes(body.action.campaign_url), body.answer);
    assert.ok(!body.answer.includes("open it from My Campaigns"), body.answer);
    const insert = calls.find(([url, method]) =>
      url.includes("/ifund_campaigns?") && method === "POST")[2];
    assert.equal(insert.goal_amount, 500);
    assert.notEqual(insert.title, insert.summary);
    assert.notEqual(insert.summary, insert.story);
    for (const field of ["title", "summary", "story"]) {
      assert.equal(isVerbatimEcho(insert[field], brief), false, field);
      assert.ok(!insert[field].includes("a draft campaign for a neighborhood tool library, goal ."),
        `${field}: ${insert[field]}`);
    }
    assert.match(insert.summary, /neighborhood tool library/i);
    assert.match(insert.summary, /\$500/);
    assert.ok(countParagraphs(insert.story) >= 3, insert.story);
  }
});

test("live regression 2026-12-13: draft-note and launch-sequence claims are stripped", async () => {
  for (const invented of [
    "I created a draft note for your campaign. A specific opening helps readers understand the need quickly.",
    "I created a draft post and launch sequence for your campaign. Start with the people affected and the concrete next step.",
    "I'm creating a draft post and launch sequence for your campaign. Start with the people affected and the concrete next step.",
    "A draft note has been created for your campaign. A specific opening helps readers understand the need quickly.",
    "Your launch sequence is ready. Start with the people affected and the concrete next step.",
  ]) {
    const stripped = stripFalseActionClaims(invented);
    assert.ok(!/draft note|draft post|launch sequence/i.test(stripped), stripped);
    assert.ok(stripped.length >= 40, stripped);
  }

  const lyingEnv = { ...env, AI: { run: async () => ({ response:
    "I created a draft note for your campaign. A specific opening helps readers understand the need quickly." }) } };
  const { fetcher, calls } = backend({ campaigns: [ownCampaign] });
  const body = await (await routeTeamQuestion(
    request("What opening should I use for my campaign story?"),
    lyingEnv, fetcher)).json();
  assert.equal(body.actions_performed, false);
  assert.ok(!/created a draft note/i.test(body.answer), body.answer);
  assert.equal(calls.some(([url, method]) =>
    url.includes("ifund_campaigns") && method !== "GET"), false);
});

test("isolated team-question Worker entrypoint exports the Mission Control route", async () => {
  const worker = (await import("../worker/agents/teamQuestionWorker.js")).default;
  assert.equal(typeof worker.fetch, "function");
});


test("live flaw 2026-12-14: generic budget/outreach question gets no invented animal-shelter context", async () => {
  const question = "How should I budget my campaign goal and plan outreach to supporters?";
  const invented = "Start by stocking food and supplies for animals at your local shelter, then set your $2,500 goal around those costs. " +
    "List your essential costs, add a small buffer, and set the goal from that total. " +
    "Plan outreach in waves: people closest to you first, then wider sharing with a specific update each time.";
  const guarded = stripUngroundedContext(invented, { question });
  assert.ok(!/shelter|animals|\$2,500/i.test(guarded), guarded);
  assert.match(guarded, /essential costs/);
  const validated = validateTeamAnswer({ response: invented }, "nexus", { question });
  assert.equal(validated.actions_performed, false);
  assert.ok(!/shelter|animals/i.test(validated.answer), validated.answer);
  assert.ok(countParagraphs(validated.answer) <= 2, validated.answer);

  // Context the member actually supplied is kept.
  const supplied = "For your animal shelter campaign, budget food and vet costs first, then outreach.";
  assert.equal(stripUngroundedContext(supplied,
    { question: "How do I budget for my animal shelter campaign?" }), supplied);
  // Prior AGENT invention does not ground later answers; member words do.
  assert.ok(!/shelter/i.test(stripUngroundedContext(supplied, { question,
    history: [{ speaker: "agent", content: "your animal shelter" }] })));
  assert.equal(stripUngroundedContext(supplied, { question,
    history: [{ speaker: "user", content: "my animal shelter campaign" }] }), supplied);
  // Clearly general guidance is untouched.
  const general = "Whether a campaign covers medical bills or a community project, itemized costs build trust.";
  assert.equal(stripUngroundedContext(general, { question }), general);

  // End to end: advice question, model invents cause + edit claim.
  const lyingEnv = { ...env, AI: { run: async () => ({ response:
    "I updated your campaign goal for your animal shelter. " +
    "List your essential costs, add a buffer, and plan outreach in waves starting with people closest to you." }) } };
  const { fetcher, calls } = backend({ campaigns: [ownCampaign] });
  const body = await (await routeTeamQuestion(
    request(question, { agent: "nexus" }), lyingEnv, fetcher)).json();
  assert.equal(body.actions_performed, false);
  assert.ok(!/shelter|I updated/i.test(body.answer), body.answer);
  assert.ok(countParagraphs(body.answer) <= 2, body.answer);
  assert.equal(calls.some(([url, method]) =>
    url.includes("ifund_campaigns") && method !== "GET"), false);
});

test("audit 2026-12-14: explicit campaign mismatch never acts on another campaign", async () => {
  // One draft exists, but the member named a different campaign: the
  // executor must ask, not delete/publish the only draft it found.
  const del = backend({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(
    request('Delete the draft campaign "Some Other Campaign"'), env, del.fetcher);
  const body = await res.json();
  assert.equal(body.actions_performed, false);
  assert.ok(!del.calls.some(([, method]) => method === "DELETE"));

  const pub = backend({ campaigns: [ownCampaign] });
  const res2 = await routeTeamQuestion(
    request("Publish my campaign", { campaign_id: "99999999-9999-4999-8999-999999999999" }),
    env, pub.fetcher);
  const body2 = await res2.json();
  assert.equal(body2.actions_performed, false);
  assert.ok(!pub.calls.some(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "PATCH"));
});

test("audit 2026-12-14: unspecified category and no-op status are honest", async () => {
  const cat = backend({ campaigns: [ownCampaign] });
  const res = await routeTeamQuestion(
    request("Change my campaign category"), env, cat.fetcher);
  const body = await res.json();
  assert.equal(body.actions_performed, false);
  assert.match(body.answer, /Which category/);
  assert.ok(!cat.calls.some(([url, method]) =>
    url.includes("/ifund_campaigns?") && method === "PATCH"));

  const live = backend({ campaigns: [{ ...ownCampaign, status: "active" }] });
  const res2 = await routeTeamQuestion(request("Publish my campaign"), env, live.fetcher);
  const body2 = await res2.json();
  assert.equal(body2.actions_performed, false);
  assert.match(body2.answer, /already published/);
});

test("audit 2026-12-14: false-claim strip catches gone-ahead and pronoun claims", () => {
  for (const claim of [
    "I've gone ahead and updated your campaign title for you. A shorter title usually reads better on mobile screens.",
    "I updated it for you just now. A shorter title usually reads better on mobile screens.",
    "All set — your campaign summary is refreshed. A shorter summary usually reads better on mobile screens.",
  ]) {
    const stripped = stripFalseActionClaims(claim);
    assert.ok(!/gone ahead|updated it|All set/.test(stripped), stripped);
    assert.match(stripped, /shorter/);
  }
});

test("audit 2026-12-14: authored story fallback meets the story floor", async () => {
  const { authoredStory } = await import("../worker/agents/agentActions.js");
  const story = authoredStory("a community garden", 2000, "Garden");
  assert.ok(story.length >= 1000, String(story.length));
  assert.ok(story.split(/\n\s*\n/).filter(Boolean).length >= 2);
});

test("campaign todo checks all steps before reporting a verified draft, even without a goal", async () => {
  const {fetcher,calls}=backend();
  const body=await (await routeTeamQuestion(request("Create a campaign for a wheelchair van"),env,fetcher)).json();
  assert.equal(body.actions_performed,true);
  const todo=body.action.checklist;
  assert.equal(todo.draft_ready,true);
  assert.deepEqual(todo.needs_input,["goal"]);
  assert.ok(todo.steps.every(step=>step.status!=="pending"));
  assert.equal(body.action.title_options.length,5);
  assert.equal(new Set(body.action.title_options).size,5);
  assert.equal(body.action.summary_options.length,2);
  const saved=calls.find(([u,m])=>u.includes("/ifund_campaigns?")&&m==="POST")[2];
  assert.equal(saved.goal_amount,0);
  assert.ok(saved.story.length>=1000);
  assert.match(body.answer,/What fundraising amount/);
  assert.equal(todo.steps.find(s=>s.id==="publish").status,"deferred");
});

test("campaign todo asks for purpose only after accounting for independent checks", async () => {
  const {fetcher,calls}=backend();
  const body=await (await routeTeamQuestion(request("Can you create a campaign for me?"),env,fetcher)).json();
  assert.equal(body.actions_performed,false);
  assert.ok(body.action.checklist.needs_input.includes("purpose"));
  assert.ok(body.action.checklist.steps.every(s=>s.status!=="pending"));
  assert.ok(!calls.some(([u,m])=>u.includes("/ifund_campaigns?")&&m==="POST"));
});

test("campaign todo refuses false success for another owner's receipt or changed content", async () => {
  for(const change of [{owner_id:"99999999-9999-4999-8999-999999999999"},{story:"different"},{id:null}]) {
    const {fetcher}=backend();
    const wrapped=async(url,opts)=>{
      const response=await fetcher(url,opts);
      if(url.includes("/ifund_campaigns?")&&opts.method==="POST") {
        const [row]=await response.json();
        return Response.json([{...row,...change}]);
      }
      return response;
    };
    const body=await (await routeTeamQuestion(request("Create a campaign for a neighborhood tool library, goal $500"),env,wrapped)).json();
    assert.equal(body.actions_performed,false);
    assert.equal(body.action.checklist.draft_ready,false);
    assert.match(body.answer,/couldn't verify the save/);
  }
});

test("campaign todo completes safe preparation but never bypasses the agreement", async () => {
  const {fetcher,calls}=backend();
  const wrapped=(url,opts)=>url.includes("/ifund_legal_acceptances?")?Promise.resolve(Response.json([])):fetcher(url,opts);
  const body=await (await routeTeamQuestion(request("Create a campaign for a neighborhood tool library, goal $500"),env,wrapped)).json();
  assert.equal(body.actions_performed,false);
  assert.equal(body.action.checklist.steps.find(s=>s.id==="story").status,"done");
  assert.ok(body.action.checklist.needs_input.includes("agreement"));
  assert.ok(!calls.some(([u,m])=>u.includes("/ifund_campaigns?")&&m==="POST"));
});

test("campaign creation with cover still invokes campaign checklist",()=>{
 assert.equal(detectAgentAction("Create a campaign for my school and generate a cover image").kind,"create_campaign");
});
test("Analyze button with a requested action stays read only",async()=>{
 const {fetcher,calls}=backend();
 const body=await (await routeTeamQuestion(request("Please analyze my situation and suggest specific, realistic next steps. My request: create a campaign for my school"),env,fetcher)).json();
 assert.equal(body.actions_performed,false);
 assert.ok(body.analysis);
 assert.ok(!calls.some(([url,method])=>url.includes("/ifund_campaigns?")&&method==="POST"));
});


test("campaign update refuses stale, cross-owner or unavailable independent readback", async()=>{
  for(const mode of ["stale","wrong-owner","unavailable"]){
    const fixture=backend({campaigns:[ownCampaign]});
    const fetcher=async(url,options={})=>{
      const result=await fixture.fetcher(url,options);
      if(url.includes("/rest/v1/ifund_campaigns?")&&(options.method||"GET")==="GET"&&url.includes("id=eq."+CAMP)){
        if(mode==="stale") return Response.json([ownCampaign]);
        if(mode==="wrong-owner")return Response.json([{...ownCampaign,owner_id:"99999999-9999-4999-8999-999999999999",goal_amount:7500}]);
        return Response.json({error:"unavailable"},{status:503});
      }
      return result;
    };
    const body=await (await routeTeamQuestion(request("Change my campaign goal to $7,500"),env,fetcher)).json();
    assert.equal(body.actions_performed,false,mode);
    assert.match(body.answer,/could not verify the saved result/);
    assert.doesNotMatch(body.answer,/nothing was changed|Done —/);
  }
});
