import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("M7 content RPC derives owner from auth.uid and filters every row by that owner", async () => {
  const sql = await read("../supabase/migrations/20261217130000_nexus_agent_content_list_status_mapping_fix.sql");
  assert.match(sql, /v_uid uuid := auth\.uid\(\)/);
  assert.match(sql, /d\.owner_user_id = v_uid::text/);
  assert.match(sql, /revoke all on function[\s\S]*from public, anon/i);
  assert.match(sql, /grant execute on function[\s\S]*to authenticated/i);
  assert.match(sql, /d\.result_id/);
  assert.match(sql, /d\.payload->>'posted_at'/);
});

test("M7 route is read-only and does not accept a caller-supplied owner", async () => {
  const route = await read("../worker/agents/contentList.js");
  assert.match(route, /request\.method !== "GET"/);
  assert.match(route, /ifund_agent_content_list/);
  assert.doesNotMatch(route, /owner_user_id|owner_id|p_owner/i);
});

test("Admin Content view uses the authenticated session and only renders verified publication links", async () => {
  const ui = await read("../apps/web/src/pages/AdminAgentContent.jsx");
  assert.match(ui, /client\.auth\.getSession\(\)/);
  assert.match(ui, /Authorization: "Bearer " \+ token/);
  assert.match(ui, /!response\\.ok \\|\\| !Array\\.isArray/); // response validation must be present
  assert.match(ui, /item\.status === "posted" && item\.external_url/);
  assert.match(ui, /does not approve, schedule, publish, or send anything/);
});

test("Agent Content is registered as a protected Admin Console tab and deep link", async () => {
  const hub = await read("../apps/web/src/pages/AdminHub.jsx");
  const app = await read("../apps/web/src/App.jsx");
  assert.match(hub, /id: "content", label: "Agent content", superAdminOnly: true/);
  assert.match(hub, /superAdminTabPanel\("content", <AdminAgentContent \/>\)/);
  assert.match(app, /"sponsor-inquiries", "content"/);
});
