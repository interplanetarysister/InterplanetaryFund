import test from "node:test";
import assert from "node:assert/strict";
import { routeAgentContentList } from "./contentList.js";

const uid = "11111111-1111-4111-8111-111111111111";
const env = {
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};
function fetcher(calls, rows = []) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/auth/v1/user"))
      return Response.json({ id: uid, is_anonymous: false });
    if (String(url).endsWith("/rpc/ifund_current_account_is_active"))
      return Response.json(true);
    if (String(url).endsWith("/rpc/ifund_agent_content_list"))
      return Response.json(rows);
    return Response.json({}, { status: 404 });
  };
}

test("content list rejects invalid filters before contacting Supabase", async () => {
  const calls = [];
  const response = await routeAgentContentList(
    new Request("https://ifund.test/api/agent/content?limit=101"), env, fetcher(calls),
  );
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("content list requires GET", async () => {
  const response = await routeAgentContentList(
    new Request("https://ifund.test/api/agent/content", { method: "POST" }), env,
  );
  assert.equal(response.status, 405);
});

test("content list authenticates and forwards validated owner-neutral filters to the owner-scoped RPC", async () => {
  const calls = [];
  const rows = [{ id: "draft-1", kind: "social_post", status: "draft", title: "Draft" }];
  const response = await routeAgentContentList(
    new Request("https://ifund.test/api/agent/content?status=draft&limit=5", {
      headers: { authorization: "Bearer test.jwt.value" },
    }), env, fetcher(calls, rows),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: rows });
  const rpc = calls.find((x) => x.url.endsWith("/rpc/ifund_agent_content_list"));
  assert.ok(rpc);
  assert.deepEqual(JSON.parse(rpc.init.body), {
    p_goal_case_id: null, p_status: "draft", p_kind: null, p_limit: 5,
  });
  assert.equal(rpc.init.headers.Authorization, "Bearer test.jwt.value");
});

test("content list fails closed when no member bearer is supplied", async () => {
  const calls = [];
  const response = await routeAgentContentList(
    new Request("https://ifund.test/api/agent/content"), env, fetcher(calls),
  );
  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("content list fails closed on malformed RPC rows", async () => {
  const response = await routeAgentContentList(
    new Request("https://ifund.test/api/agent/content", {
      headers: { authorization: "Bearer test.jwt.value" },
    }), env, fetcher([], [{ id: "bad", kind: "post", status: "posted", title: 7 }]),
  );
  assert.equal(response.status, 503);
});
