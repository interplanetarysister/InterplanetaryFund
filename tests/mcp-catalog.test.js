import test from "node:test";
import assert from "node:assert/strict";
import {
  MCP_SERVERS,
  MCP_TOOLS,
  adoptTools,
  catalogCounts,
  findMcpTool,
} from "../worker/tools/mcpCatalog.js";

test("catalog is complete: 7 servers, 339 tools, exact effect/verdict counts", () => {
  assert.equal(MCP_SERVERS.length, 7);
  assert.equal(MCP_TOOLS.length, 339);
  const c = catalogCounts();
  assert.deepEqual(
    { read: c.read, write: c.write, destructive: c.destructive },
    { read: 169, write: 93, destructive: 77 },
  );
  assert.deepEqual(
    { ADOPT: c.ADOPT, ADMIN: c.ADMIN, LATER: c.LATER, SKIP: c.SKIP },
    { ADOPT: 130, ADMIN: 41, LATER: 162, SKIP: 6 },
  );
  assert.deepEqual(c.byProvider.supabase, { total: 37, read: 21, write: 6, destructive: 10 });
  assert.deepEqual(c.byProvider.cloudflare, { total: 8, read: 4, write: 3, destructive: 1 });
  assert.deepEqual(c.byProvider.posthog, { total: 1, read: 0, write: 1, destructive: 0 });
  assert.deepEqual(c.byProvider.manufact, { total: 77, read: 36, write: 15, destructive: 26 });
  assert.deepEqual(c.byProvider.sentry, { total: 86, read: 55, write: 16, destructive: 15 });
  assert.deepEqual(c.byProvider.notion, { total: 75, read: 29, write: 33, destructive: 13 });
  assert.deepEqual(c.byProvider.todoist, { total: 55, read: 24, write: 19, destructive: 12 });
  // No duplicate provider:tool keys.
  assert.equal(new Set(MCP_TOOLS.map((t) => `${t.provider}:${t.tool}`)).size, 339);
});

test("member-adopt tools are only Notion, Todoist, and Cloudflare docs/search", () => {
  const adopt = adoptTools();
  assert.equal(adopt.length, 130);
  assert.deepEqual(
    [...new Set(adopt.map((t) => t.provider))].sort(),
    ["cloudflare", "notion", "todoist"],
  );
  assert.deepEqual(
    adopt.filter((t) => t.provider === "cloudflare").map((t) => t.tool).sort(),
    ["docs", "search"],
  );
  // Admin ops power never reaches member agents.
  for (const [provider, tool] of [
    ["supabase", "execute_sql"],
    ["supabase", "apply_migration"],
    ["cloudflare", "execute"],
    ["sentry", "search_issues"],
    ["manufact", "deploy"],
  ])
    assert.notEqual(findMcpTool(provider, tool).verdict, "ADOPT");
});

test("destructive adopt tools always require exact approval; writes queue or exact", () => {
  for (const t of adoptTools()) {
    if (t.effect === "destructive") assert.equal(t.approvalMode, "exact", `${t.provider}:${t.tool}`);
    if (t.effect === "write" && t.provider !== "cloudflare")
      assert.ok(["queue", "exact"].includes(t.approvalMode), `${t.provider}:${t.tool}`);
  }
});
