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

test("content list rejects unknown, duplicate and non-integer query parameters", async () => {
  for (const query of ["owner_id=other", "limit=1&limit=2", "limit=1e1", "status=", "goal_case_id=other", "kind=bad%20kind"]) {
    const calls = [];
    const response = await routeAgentContentList(new Request("https://ifund.test/api/agent/content?" + query), env, fetcher(calls));
    assert.equal(response.status, 400, query);
    assert.equal(calls.length, 0);
  }
});

test("content list never reaches inventory RPC for anonymous or inactive member", async () => {
  for (const scenario of ["anonymous", "inactive"]) {
    const calls = [];
    const mock = async (url, init) => {
      calls.push(String(url));
      if (String(url).endsWith("/auth/v1/user"))
        return Response.json({ id: uid, is_anonymous: scenario === "anonymous" });
      if (String(url).endsWith("/rpc/ifund_current_account_is_active")) return Response.json(false);
      throw new Error("Unexpected inventory request");
    };
    const response = await routeAgentContentList(new Request("https://ifund.test/api/agent/content", {
      headers: { authorization: "Bearer test.jwt.value" },
    }), env, mock);
    assert.equal(response.status, scenario === "anonymous" ? 401 : 403);
    assert.ok(!calls.some(url => url.endsWith("/rpc/ifund_agent_content_list")));
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("content list removes unverified fields and fails closed for malformed posted claims", async () => {
  const request = () => new Request("https://ifund.test/api/agent/content", {
    headers: { authorization: "Bearer test.jwt.value" },
  });
  const draft = { id: "draft", kind: "social_post", status: "draft", title: "Draft" };
  const valid = await routeAgentContentList(request(), env, fetcher([], [{ ...draft,
    external_url: "https://example.com/", posted_at: "2026-12-17T00:00:00Z", secret: "not projected" }]));
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get("cache-control"), "no-store");
  assert.deepEqual(await valid.json(), { items: [draft] });
  const invalid = await routeAgentContentList(request(), env, fetcher([], [{ ...draft, status: "posted",
    external_url: "javascript:alert(1)", posted_at: "2026-12-17T00:00:00Z" }]));
  assert.equal(invalid.status, 503);
});

test("canonical Pages catch-all and Worker router dispatch M7 without exposing guest data", async () => {
  const { onRequest } = await import("../../apps/web/functions/api/[[path]].js");
  const calls = [];
  const originalFetch = globalThis.fetch;
  const item = { id: "page-draft", kind: "campaign_changes", status: "draft", title: "Fixture saved content" };
  globalThis.fetch = fetcher(calls, [item]);
  try {
    const guest = await onRequest({ request: new Request("https://ifund.test/api/agent/content"), env });
    assert.equal(guest.status, 401);
    assert.equal(calls.length, 0);
    const member = await onRequest({ request: new Request("https://ifund.test/api/agent/content", {
      headers: { authorization: "Bearer test.jwt.value" },
    }), env });
    assert.equal(member.status, 200);
    assert.deepEqual(await member.json(), { items: [item] });
    assert.ok(calls.some(call => call.url.endsWith("/rpc/ifund_agent_content_list")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
