import assert from "node:assert/strict";
import test from "node:test";
import { routeAgentTools } from "../worker/tools/mcpRoute.js";
import { encryptOAuthValue } from "../worker/oauth.js";

const uid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const baseEnv = {
  SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "publishable-test-key",
  SUPABASE_SECRET_KEY: "sb_secret_test_key_value_123456",
  OAUTH_ENCRYPTION_KEY: encryptionKey,
  IFUND_MCP_TOOLS_ENABLED: "enabled",
  NOTION_OAUTH_ENABLED: "true",
  NOTION_OAUTH_CLIENT_ID: "notion-client",
  NOTION_OAUTH_CLIENT_SECRET: "notion-secret",
};

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json", ...headers },
  });
}

// Mock Supabase Auth + RPCs + provider MCP endpoint. `authorizeAllowed`
// controls the SQL toggle verdict; calls are recorded for assertions.
async function mockFetcher({ authorizeAllowed = true } = {}) {
  const calls = [];
  const tokenCiphertext = await encryptOAuthValue(
    { access_token: "member-notion-token", refresh_token: "r", subject: "notion-user-1" },
    baseEnv,
  );
  const fetcher = async (url, options = {}) => {
    const u = String(url);
    calls.push({ url: u, options });
    if (u.endsWith("/auth/v1/user")) return json({ id: uid, is_anonymous: false });
    if (u.endsWith("/rpc/ifund_current_account_is_active")) return json(true);
    if (u.endsWith("/rpc/ifund_agent_tool_authorize"))
      return json({ allowed: authorizeAllowed, status: authorizeAllowed ? 200 : 403, approval_mode: "queue", audit_id: "audit-1" });
    if (u.endsWith("/rpc/ifund_agent_tool_complete")) return json(true);
    if (u.endsWith("/rpc/ifund_my_tool_permissions")) return json([]);
    if (u.endsWith("/rpc/ifund_set_tool_permission")) return json(true);
    if (u.includes("/rest/v1/ifund_provider_tokens"))
      return json([{ provider_subject: "notion-user-1", token_ciphertext: tokenCiphertext, granted_scopes: ["default"], updated_at: "2026-12-18T00:00:00Z" }]);
    if (u === "https://mcp.notion.com/mcp") {
      const body = JSON.parse(options.body);
      assert.equal(options.headers.authorization, "Bearer member-notion-token");
      if (body.method === "initialize")
        return json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26" } },
          200, { "mcp-session-id": "session-1" });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (body.method === "tools/call")
        return json({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "found" }] } });
    }
    throw new Error("unexpected fetch " + u);
  };
  return { fetcher, calls };
}

function invokeRequest(body, { auth = true } = {}) {
  return new Request("https://interplanetaryfund.com/api/agents/tools/invoke", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(auth ? { authorization: "Bearer member-jwt-token" } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("invoke fails closed when the flag is off, and requires sign-in when on", async () => {
  const { fetcher } = await mockFetcher();
  const off = await routeAgentTools(
    invokeRequest({ provider: "notion", tool: "search", input: {} }),
    { ...baseEnv, IFUND_MCP_TOOLS_ENABLED: "disabled" }, fetcher);
  assert.equal(off.status, 503);
  const unauth = await routeAgentTools(
    invokeRequest({ provider: "notion", tool: "search", input: {} }, { auth: false }),
    baseEnv, fetcher);
  assert.equal(unauth.status, 401);
});

test("admin/later/skip tools are rejected for members even when catalogued", async () => {
  const { fetcher, calls } = await mockFetcher();
  for (const [provider, tool] of [
    ["supabase", "execute_sql"], ["cloudflare", "execute"],
    ["sentry", "search_issues"], ["notion", "submit_feedback"],
  ]) {
    const res = await routeAgentTools(
      invokeRequest({ provider, tool, input: {} }), baseEnv, fetcher);
    assert.equal(res.status, 403, `${provider}:${tool}`);
  }
  assert.equal(calls.some((c) => c.url.includes("ifund_agent_tool_authorize")), false);
});

test("write and destructive tools queue for approval and never execute", async () => {
  const { fetcher, calls } = await mockFetcher();
  for (const [provider, tool] of [["notion", "create_page"], ["todoist", "delete_task"]]) {
    const res = await routeAgentTools(
      invokeRequest({ provider, tool, input: { title: "x" } }), baseEnv, fetcher);
    assert.equal(res.status, 202);
    const payload = await res.json();
    assert.equal(payload.status, "awaiting_authorization");
    assert.match(payload.input_hash, /^[a-f0-9]{64}$/);
  }
  assert.equal(calls.some((c) => c.url.includes("mcp.notion.com")), false);
  assert.equal(calls.filter((c) => c.url.includes("ifund_agent_tool_complete")).length, 2);
});

test("enabled read tool executes through the provider MCP server with the vault token", async () => {
  const { fetcher, calls } = await mockFetcher();
  const res = await routeAgentTools(
    invokeRequest({ provider: "notion", tool: "search", input: { query: "fundraiser" } }),
    baseEnv, fetcher);
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.status, "completed");
  assert.equal(payload.result.content[0].text, "found");
  const mcpCalls = calls.filter((c) => c.url === "https://mcp.notion.com/mcp");
  assert.deepEqual(mcpCalls.map((c) => JSON.parse(c.options.body).method),
    ["initialize", "notifications/initialized", "tools/call"]);
});

test("tool the member has not enabled is blocked by the SQL authorize verdict", async () => {
  const { fetcher } = await mockFetcher({ authorizeAllowed: false });
  const res = await routeAgentTools(
    invokeRequest({ provider: "notion", tool: "search", input: {} }), baseEnv, fetcher);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, "tool_not_enabled");
});

test("permissions POST validates against the catalog and forces destructive exact", async () => {
  const { fetcher, calls } = await mockFetcher();
  const req = (body) => new Request("https://interplanetaryfund.com/api/agents/tools/permissions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer member-jwt-token" },
    body: JSON.stringify(body),
  });
  const admin = await routeAgentTools(
    req({ provider: "supabase", tool: "execute_sql", enabled: true }), baseEnv, fetcher);
  assert.equal(admin.status, 403);
  const destructive = await routeAgentTools(
    req({ provider: "todoist", tool: "delete_task", enabled: true, approval_mode: "queue" }),
    baseEnv, fetcher);
  assert.equal(destructive.status, 200);
  assert.equal((await destructive.json()).approval_mode, "exact");
  const rpcCall = calls.find((c) => c.url.includes("ifund_set_tool_permission"));
  assert.equal(JSON.parse(rpcCall.options.body).p_approval_mode, "exact");
});

test("catalog route reports adopt providers and honest configured flags", async () => {
  const { fetcher } = await mockFetcher();
  const res = await routeAgentTools(new Request(
    "https://interplanetaryfund.com/api/agents/tools/catalog",
    { headers: { authorization: "Bearer member-jwt-token" } }), baseEnv, fetcher);
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.counts.total, 339);
  assert.deepEqual(payload.providers.map((p) => p.id), ["cloudflare", "notion", "todoist"]);
  assert.equal(payload.providers.find((p) => p.id === "todoist").configured, false);
  assert.equal(payload.providers.find((p) => p.id === "notion").configured, true);
});
