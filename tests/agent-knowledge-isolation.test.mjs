import test from "node:test";
import assert from "node:assert/strict";
import { PLATFORM_FEATURES, platformKnowledgeBrief, platformKnowledgeVersion, REASONING_FIRST_RULE } from "../worker/agents/platformKnowledge.mjs";
import { loadMemberPlatformContext, ownerOnly } from "../worker/agents/memberContext.mjs";
import { validateUserDataSelection } from "../worker/adminUserData.js";
import { teamQuestionMessages, reachMessages } from "../worker/agents/teamQuestion.js";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

test("registry derives from live catalogs and versions by content", () => {
  assert.ok(PLATFORM_FEATURES.length >= 50);
  assert.ok(PLATFORM_FEATURES.some((f) => f.id.startsWith("help-")));
  assert.ok(PLATFORM_FEATURES.some((f) => f.id === "chat-actions" && f.actions.includes("create_campaign")));
  assert.ok(PLATFORM_FEATURES.some((f) => f.id === "mcp-tools" && /Live catalog: \d+ tools/.test(f.detail)));
  assert.ok(PLATFORM_FEATURES.some((f) => f.id.startsWith("workspace-")));
  assert.notEqual(platformKnowledgeVersion(), platformKnowledgeVersion([...PLATFORM_FEATURES, { id: "x" }]));
  const brief = platformKnowledgeBrief("make a video for my campaign");
  assert.ok(brief.features.some((f) => /video/i.test(f.name)));
  assert.equal(brief.version, platformKnowledgeVersion());
});

test("reasoning-first rule in specialist and front-desk prompts", () => {
  const rec = { target: "nexus", requiresCoordination: false, topics: [] };
  const a = teamQuestionMessages({ question: "make a video", selected: "nexus", recommendation: rec });
  const b = reachMessages({ question: "promote it" });
  for (const m of [a, b]) assert.ok(m[0].content.includes(REASONING_FIRST_RULE));
  assert.match(REASONING_FIRST_RULE, /Reason first, ask last/);
  assert.match(REASONING_FIRST_RULE, /Never ask the member to specify/);
});

test("member context is owner-scoped and drops other-owner rows", async () => {
  const calls = [];
  const api = { user: { id: OWNER }, rest: async (method, path) => {
    calls.push(path);
    if (path.includes("ifund_campaigns")) return [
      { id: "c1", owner_id: OWNER, title: "Mine", status: "draft" },
      { id: "c2", owner_id: OTHER, title: "Theirs", status: "draft" }];

    return [{ id: "m1", owner_id: OWNER, content_kind: "video", file_name: "a.mp4", provenance: "concierge" },
            { id: "m2", owner_id: OTHER, content_kind: "video", file_name: "b.mp4", provenance: "uploaded" }];
  } };
  const env = { SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" };
  const fetcher = async (url) => { const rows = url.includes("state=eq.awaiting_concierge")
    ? [{ request_id: "j1", created_at: "2026-12-20T00:00:00Z", claimed_at: null }]
    : [{ request_id: "j1", owner_id: OWNER, provider: "executive-concierge", state: "awaiting_concierge", prompt: "rocket", attempts: 0 },
       { request_id: "j2", owner_id: OTHER, provider: "executive-concierge", state: "awaiting_concierge", prompt: "secret", attempts: 0 }];
    return { ok: true, text: async () => JSON.stringify(rows), json: async () => rows }; };
  const ctx = await loadMemberPlatformContext(api, env, fetcher);
  assert.equal(ctx.scope, "this_member_only");
  assert.deepEqual(ctx.campaigns.items.map((i) => i.title), ["Mine"]);
  assert.equal(ctx.campaigns.dropped_other_owner_rows, 1);
  assert.deepEqual(ctx.video_jobs.active_queue.map((j) => j.prompt), ["rocket"]);
  assert.deepEqual(ctx.library.recent.map((i) => i.file_name), ["a.mp4"]);
  assert.equal(ctx.library.personal_library_only, true);
  assert.ok(calls.every((p) => p.includes("owner_id=eq." + OWNER)));
  assert.equal(ctx.video_jobs.active_queue[0].queue_position, 1);
  assert.ok(!JSON.stringify(ctx).includes("secret"));
});

test("unavailable source is honest, never invented", async () => {
  const api = { user: { id: OWNER }, rest: async () => { throw Error("down"); } };
  const ctx = await loadMemberPlatformContext(api, {}, async () => { throw Error("down"); });
  assert.equal(ctx.campaigns.state, "unavailable");
  assert.equal(ctx.video_jobs.state, "unavailable");
  assert.deepEqual(ownerOnly(null, OWNER), { rows: [], dropped: 0 });
});

test("admin user-data requires explicit user + reason + request", () => {
  const req = "33333333-3333-4333-8333-333333333333";
  assert.equal(validateUserDataSelection({}), null);
  assert.equal(validateUserDataSelection({ user_id: OWNER, request_id: req }), null);
  assert.equal(validateUserDataSelection({ user_id: OWNER, request_id: req, reason: "short" }), null);
  assert.equal(validateUserDataSelection({ user_id: "all", request_id: req, reason: "support case review" }), null);
  assert.deepEqual(
    validateUserDataSelection({ user_id: OWNER, request_id: req, reason: "support case review" }),
    { userId: OWNER, reason: "support case review", requestId: req });
});
