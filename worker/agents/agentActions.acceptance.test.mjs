// Acceptance repairs 2026-12-18: ZENITH campaign creation grounding,
// cover path, and edit/apply routing to an existing campaign.
import test from "node:test";
import assert from "node:assert/strict";
import {
  detectAgentAction, executeAgentAction, extractPurpose,
  isAdviceQuestion, isExplicitEditRequest, authoredSummary,
} from "./agentActions.js";
import {
  parseRequiredTitleLabel, stripInstructionMeta, trimToWordBoundary,
  completeSentences, honorRequiredTitleLabel, uniqueOptions,
} from "./campaignTodo.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const CAMP = "22222222-2222-4222-8222-222222222222";
const LABEL = "Acceptance Test — delete me";
const BRIEF = `Create a campaign for a neighborhood tool library. ` +
  `The title must contain "${LABEL}". Goal $500. Do not publish it.`;

test("explicit required title label is parsed and honored verbatim", () => {
  assert.equal(parseRequiredTitleLabel(BRIEF), LABEL);
  assert.equal(parseRequiredTitleLabel(
    `Create a campaign, title must contain ${LABEL}`), LABEL);
  assert.equal(parseRequiredTitleLabel(
    `Include "${LABEL}" in the title`), LABEL);
  const action = detectAgentAction(BRIEF);
  assert.equal(action.kind, "create_campaign");
  assert.equal(action.requiredTitleLabel, LABEL);
  assert.equal(action.title, null);
  assert.ok(honorRequiredTitleLabel("Support for a tool library", LABEL)
    .includes(LABEL));
  assert.ok(honorRequiredTitleLabel("x".repeat(200), LABEL).length <= 120);
  assert.ok(honorRequiredTitleLabel("x".repeat(200), LABEL).includes(LABEL));
});

test("instruction/meta phrases are stripped from the purpose", () => {
  const purpose = extractPurpose(BRIEF);
  assert.match(purpose, /neighborhood tool library/);
  for (const meta of ["Create a campaign", "title must contain", LABEL,
                      "$500", "Do not publish"])
    assert.ok(!purpose.includes(meta), `${meta} in: ${purpose}`);
  assert.ok(!stripInstructionMeta(BRIEF).includes("title must contain"));
});

test("no truncated fragments: caps trim on word/sentence boundaries", () => {
  const long = "word ".repeat(60).trim();
  const trimmed = trimToWordBoundary(long, 47);
  assert.ok(trimmed.length <= 47 && !trimmed.endsWith("wor"), trimmed);
  assert.ok(long.startsWith(trimmed));
  const prose = completeSentences(
    "First complete sentence here. Second sentence runs on and on " +
    "with many more words that would be cut in the middle of a thought", 60);
  assert.ok(prose.endsWith("."), prose);
  assert.ok(!/thoug$|middl$/.test(prose), prose);
  for (const option of uniqueOptions([long, long + " again"], 5, 40))
    assert.ok(option.length <= 40 && long.startsWith(option.replace(/ again$/, "")) || option.length <= 40);
  const summary = authoredSummary("a neighborhood tool library " + long, 500);
  assert.ok(summary.length <= 600 && summary.endsWith("."), summary);
});

function mockApi({ campaigns = [] } = {}) {
  const calls = [];
  const rows = campaigns.map(c => ({ ...c })); // stateful: readback sees PATCH
  const api = {
    user: { id: OWNER, email_confirmed_at: "2026-12-01" },
    jwt: "test-jwt",
    aiPermission: async () => true,
    rest: async (method, path, body) => {
      calls.push([method, path, body]);
      if (path.includes("ifund_legal_acceptances"))
        return [{ owner_id: OWNER, terms_version: "2026-12-17-v6", explicit_consent: true }];
      if (method === "GET") return rows.map(c => ({ ...c }));
      if (method === "POST")
        return [{ id: CAMP, owner_id: OWNER, status: "draft", ...body }];
      if (method === "PATCH") {
        const base = rows.find(c => path.includes(c.id)) || rows[0];
        Object.assign(base, body);
        return [{ ...base }];
      }
      throw Error("unexpected " + method + " " + path);
    },
  };
  return { api, calls };
}
const noAi = {}; // generation unavailable: authored fallback must be real content
const echoAi = { AI: { run: async () => ({ response: JSON.stringify({
  title: BRIEF, summary: BRIEF, story: BRIEF,
  titles: [BRIEF], summaries: [BRIEF] }) }) } };

test("create honors the label and never echoes the instruction", async () => {
  for (const env of [noAi, echoAi]) {
    const { api, calls } = mockApi();
    const action = detectAgentAction(BRIEF);
    const outcome = await executeAgentAction({ api, env, action,
      campaignId: null, requestId: CAMP, fetcher: async () => { throw Error("no cover fetch"); } });
    assert.equal(outcome.actions_performed, true, outcome.answer);
    const insert = calls.find(([m]) => m === "POST")[2];
    assert.ok(insert.title.includes(LABEL), insert.title);
    assert.ok(outcome.action.title_options[0].includes(LABEL),
      outcome.action.title_options.join(" | "));
    for (const field of ["title", "summary", "story"]) {
      assert.ok(!insert[field].includes("Create a campaign"), `${field}: ${insert[field]}`);
      assert.ok(!insert[field].includes("title must contain"), `${field}: ${insert[field]}`);
    }
    for (const option of outcome.action.title_options) {
      assert.ok(!option.includes("Create a campaign"), option);
      assert.ok(option.length <= 120, option);
    }
    assert.match(insert.summary, /tool library/);
    assert.ok(insert.summary.endsWith("."), insert.summary);
    assert.ok(insert.story.length >= 1000);
    assert.equal(insert.status, "draft");
    assert.equal(insert.goal_amount, 500);
  }
});

const draft = { id: CAMP, owner_id: OWNER, status: "draft",
  title: `${LABEL}: Support for a tool library`,
  summary: "Old summary.", story: "Old story.", category: "community",
  goal_amount: 500 };

test("edit routing targets the existing campaign by id and by title, never creates", async () => {
  const byId = detectAgentAction(
    `Edit campaign ${CAMP}: improve the summary`);
  assert.equal(byId.kind, "update_campaign");
  assert.equal(byId.campaignId, CAMP);
  assert.equal(byId.field, "summary");

  const byTitle = detectAgentAction(
    `Update my campaign "${LABEL}" — improve the summary, do not create a new campaign`);
  assert.equal(byTitle.kind, "update_campaign");
  assert.equal(byTitle.targetTitle, LABEL);

  for (const action of [byId, byTitle]) {
    const { api, calls } = mockApi({ campaigns: [draft] });
    const outcome = await executeAgentAction({ api, env: noAi, action,
      campaignId: null, requestId: CAMP });
    assert.equal(outcome.actions_performed, true, outcome.answer);
    assert.equal(outcome.action.campaign_id, CAMP);
    assert.ok(!calls.some(([m]) => m === "POST"), "must not create a duplicate");
    const patch = calls.find(([m]) => m === "PATCH");
    assert.ok(patch[1].includes(CAMP) && patch[1].includes("owner_id=eq." + OWNER));
    assert.ok(patch[2].summary && patch[2].summary !== draft.summary);
  }
});

test("explicit apply/edit is never advice-only; judgement asks stay advice", () => {
  for (const q of [
    `Apply your recommendation to campaign ${CAMP}: set the summary to "A warmer summary for supporters."`,
    "Apply the suggested title to my campaign",
    "Improve my campaign summary",
    "Edit my campaign and fix the story",
  ]) {
    assert.equal(isExplicitEditRequest(q) || /\bapply\b/i.test(q), true, q);
    assert.equal(isAdviceQuestion(q), false, q);
    assert.notEqual(detectAgentAction(q), null, q);
  }
  assert.equal(detectAgentAction(
    `Apply your recommendation to campaign ${CAMP}: set the summary to "A warmer summary."`).kind,
    "apply_analysis_recommendation");
  for (const q of ["Should I update my campaign title?",
                   "What do you think about my campaign summary?"])
    assert.equal(isAdviceQuestion(q), true, q);
});

test("grounded-analysis apply verifies the owner-checked draft save", async () => {
  const action = detectAgentAction(
    `Apply your recommendation to campaign ${CAMP}: set the summary to "A warmer summary for supporters."`);
  const { api, calls } = mockApi({ campaigns: [draft] });
  const outcome = await executeAgentAction({ api, env: noAi, action,
    campaignId: null, requestId: CAMP });
  assert.equal(outcome.actions_performed, true, outcome.answer);
  assert.equal(outcome.action.kind, "apply_analysis_recommendation");
  assert.equal(outcome.action.campaign_id, CAMP);
  assert.equal(outcome.action.field, "summary");
  assert.equal(outcome.action.verified, true);
  assert.ok(!calls.some(([m]) => m === "POST"));
  const patch = calls.find(([m]) => m === "PATCH");
  assert.ok(patch[1].includes("status=eq.draft"), patch[1]);
  assert.ok(patch[1].includes("owner_id=eq." + OWNER), patch[1]);
  assert.equal(patch[2].summary, "A warmer summary for supporters.");

  // Unverified save is reported honestly, never claimed as applied.
  const broken = mockApi({ campaigns: [draft] });
  broken.api.rest = async (method, path, body) =>
    method === "PATCH" ? [] : mockApi({ campaigns: [draft] }).api.rest(method, path, body);
  const failed = await executeAgentAction({ api: broken.api, env: noAi,
    action, campaignId: null, requestId: CAMP });
  assert.equal(failed.actions_performed, false);
  assert.match(failed.answer, /couldn't verify/);
});

import { validateTeamQuestion, validateStructuredApplyAction, routeTeamQuestion }
  from "./teamQuestion.js";

test("structured analysis apply is allowlisted and length-validated", () => {
  const story = "A real story paragraph. ".repeat(60); // >1,000 chars
  const input = validateTeamQuestion({
    request_id: "55555555-5555-4555-8555-555555555555",
    agent: "nexus", campaign_id: CAMP,
    question: "Apply the analysis recommendation to my campaign.",
    action: { kind: "apply_analysis_recommendation",
      campaign_id: CAMP, field: "story", value: story },
  });
  assert.equal(input.structuredAction.field, "story");
  assert.equal(input.structuredAction.campaignId, CAMP);
  for (const bad of [
    { kind: "create_campaign", campaign_id: CAMP, field: "story", value: story },
    { kind: "apply_analysis_recommendation", campaign_id: CAMP, field: "status", value: "active" },
    { kind: "apply_analysis_recommendation", campaign_id: CAMP, field: "story", value: "too short" },
    { kind: "apply_analysis_recommendation", campaign_id: CAMP, field: "summary", value: "x".repeat(601) },
    { kind: "apply_analysis_recommendation", campaign_id: CAMP, field: "goal_amount", value: -5 },
    { kind: "apply_analysis_recommendation", campaign_id: CAMP, field: "title", value: "Ok", extra: 1 },
  ]) assert.throws(() => validateStructuredApplyAction(bad, CAMP), /could not be applied/);
  assert.throws(() => validateStructuredApplyAction(
    { kind: "apply_analysis_recommendation", campaign_id: CAMP,
      field: "title", value: "Ok" },
    "99999999-9999-4999-8999-999999999999"), /could not be applied/);
});

test("structured story apply dispatches end-to-end with verified receipt", async () => {
  const story = ("Supporters deserve the full story here. ".repeat(30)).trim();
  assert.ok(story.length >= 1000);
  const calls = [];
  const stored = { ...draft };
  const fetcher = async (url, options = {}) => {
    const method = options.method || "GET";
    calls.push([method, url]);
    if (url.endsWith("/auth/v1/user"))
      return Response.json({ id: OWNER, email_confirmed_at: "2026-12-01", is_anonymous: false });
    if (url.endsWith("/rpc/ifund_current_account_is_active")) return Response.json(true);
    if (url.includes("/ifund_ai_permission_preferences?"))
      return Response.json([{ owner_id: OWNER, allow_ai_campaign_drafts: true,
        allow_ai_outreach_drafts: true, allow_future_internal_ai_assistance: true }]);
    if (url.endsWith("/rpc/ifund_reserve_agent_question"))
      return Response.json({ allowed: true, state: "reserved", remaining: 19, limit: 20, unlimited: false });
    if (url.endsWith("/rpc/ifund_complete_agent_question")) return Response.json(true);
    if (url.endsWith("/rpc/ifund_release_agent_question")) return Response.json(true);
    if (url.includes("/ifund_legal_acceptances?"))
      return Response.json([{ owner_id: OWNER, terms_version: "2026-12-17-v6", explicit_consent: true }]);
    if (url.includes("/rest/v1/ifund_campaigns?")) {
      if (method === "GET") return Response.json([stored]);
      if (method === "PATCH") {
        assert.ok(url.includes("status=eq.draft"), url);
        assert.ok(url.includes("owner_id=eq." + OWNER), url);
        Object.assign(stored, JSON.parse(options.body));
        return Response.json([{ ...stored }]);
      }
    }
    throw Error("Unexpected upstream call: " + url);
  };
  const env = { IFUND_TEAM_QUESTIONS_ENABLED: "enabled",
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "public-test",
    AI: { run: async () => ({ response: "unused" }) } };
  const request = new Request("https://ifund.test/api/agents/team/question", {
    method: "POST",
    headers: { Authorization: "Bearer test-token", "content-type": "application/json" },
    body: JSON.stringify({
      request_id: "55555555-5555-4555-8555-555555555556",
      agent: "nexus", campaign_id: CAMP,
      question: "Apply the analysis recommendation to my campaign.",
      action: { kind: "apply_analysis_recommendation",
        campaign_id: CAMP, field: "story", value: story },
    }) });
  const res = await routeTeamQuestion(request, env, fetcher);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.actions_performed, true);
  assert.deepEqual(
    { kind: body.action.kind, applied: body.action.applied,
      verified: body.action.verified, campaign_id: body.action.campaign_id,
      field: body.action.field },
    { kind: "apply_analysis_recommendation", applied: true,
      verified: true, campaign_id: CAMP, field: "story" });
  assert.ok(!calls.some(([m, u]) => m === "POST" && u.includes("ifund_campaigns")),
    "structured apply must not create a campaign");
});

// --- Repair round 2 (retest 2026-12-18 21:49 PT) -----------------------
const RETEST = "Create a test campaign draft, $100 goal, do not publish. " +
  "Required title label, use verbatim: Acceptance Retest — delete me. " +
  "Purpose: acceptance testing agent tools.";

test("round2: verbatim-label phrasing parses and purpose is clean", () => {
  assert.equal(parseRequiredTitleLabel(RETEST), "Acceptance Retest — delete me");
  assert.equal(parseRequiredTitleLabel(
    'Create a campaign with required title label, use verbatim: "Acceptance Retest — delete me" for acceptance testing'),
    "Acceptance Retest — delete me");
  assert.equal(parseRequiredTitleLabel(
    'Create a campaign titled "Help Our Garden Grow" for a community garden'),
    "Help Our Garden Grow");
  const action = detectAgentAction(RETEST);
  assert.equal(action.kind, "create_campaign");
  assert.equal(action.requiredTitleLabel, "Acceptance Retest — delete me");
  assert.equal(action.goal, 100);
  const purpose = extractPurpose(RETEST);
  assert.match(purpose, /acceptance testing agent tools/);
  for (const meta of ["Create a test campaign", "Required title label",
                      "use verbatim", "Acceptance Retest", "Purpose:", "$100"])
    assert.ok(!purpose.includes(meta), `${meta} in: ${purpose}`);
});

test("round2: edit naming campaign by title sets summary, not title", () => {
  const action = detectAgentAction(
    'Edit the campaign titled "Acceptance Retest — delete me": set the short description to "A verified test summary."');
  assert.equal(action.kind, "update_campaign");
  assert.equal(action.field, "summary");
  assert.equal(action.targetTitle, "Acceptance Retest — delete me");
  assert.equal(action.quoted, "A verified test summary.");
  const byId = detectAgentAction(
    "Update campaign 12549d28-be8c-4297-840f-765109fefb88 short description: \"New summary here.\"");
  assert.equal(byId.field, "summary");
  assert.equal(byId.campaignId, "12549d28-be8c-4297-840f-765109fefb88");
});
