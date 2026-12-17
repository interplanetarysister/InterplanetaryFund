import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { safePublicationUrl, validatedContentItems } from "../apps/web/src/lib/agentContent.mjs";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("M7 content RPC derives owner from auth.uid and scopes canonical receipt and review reads", async () => {
  const sql = await read("../supabase/migrations/20261217140000_nexus_agent_content_list_receipt_boundary.sql");
  assert.match(sql, /v_uid uuid := auth\.uid\(\)/);
  assert.match(sql, /d\.owner_user_id = v_uid::text/);
  assert.match(sql, /q\.owner_id = v_uid/);
  assert.match(sql, /r\.owner_id = v_uid/);
  assert.match(sql, /r\.draft_id = q\.id/);
  assert.match(sql, /revoke all on function[\s\S]*from public, anon/i);
  assert.match(sql, /grant execute on function[\s\S]*to authenticated/i);
  assert.doesNotMatch(sql, /d\.payload->>'(?:posted_at|external_url|receipt_url|publication_status)'/);
});

test("M7 route is read-only and does not accept caller-supplied owner", async () => {
  const route = await read("../worker/agents/contentList.js");
  const worker = await read("../worker/index.js");
  const pages = await read("../apps/web/functions/api/[[path]].js");
  assert.match(route, /request\.method !== "GET"/);
  assert.match(route, /ifund_agent_content_list/);
  assert.doesNotMatch(route, /owner_user_id|owner_id|p_owner/i);
  assert.match(worker, /pathname === '\/api\/agent\/content'/);
  assert.match(pages, /ifundApi\.fetch\(context\.request/);
});

test("M7 validates URLs and suppresses unverified or non-posted publication fields", () => {
  const draft = { id: "a", kind: "social_post", status: "draft", title: "Draft" };
  assert.deepEqual(validatedContentItems([{ ...draft, external_url: "https://fake.example/", posted_at: "2026-12-17T00:00:00Z", owner_id: "hidden" }]), [draft]);
  assert.equal(validatedContentItems([{ ...draft, status: "posted", external_url: "javascript:alert(1)", posted_at: "2026-12-17T00:00:00Z" }]), null);
  assert.equal(validatedContentItems([{ ...draft, status: "posted", external_url: "https://www.facebook.com/123/posts/456", posted_at: "bad" }]), null);
  assert.equal(validatedContentItems([draft, draft]), null);
  assert.equal(safePublicationUrl("https://user:pass@example.com/"), null);
  assert.equal(safePublicationUrl("data:text/html,foo"), null);
  assert.equal(safePublicationUrl("https://www.facebook.com/123/posts/456"), "https://www.facebook.com/123/posts/456");
});

test("Admin Content uses authenticated session, aborts old requests and only renders validated links", async () => {
  const ui = await read("../apps/web/src/pages/AdminAgentContent.jsx");
  assert.match(ui, /client\.auth\.getSession\(\)/);
  assert.match(ui, /data\.session\.user\?\.id !== ownerId/);
  assert.match(ui, /latest\?\.session\?\.user\?\.id !== ownerId/);
  assert.match(ui, /Authorization: "Bearer " \+ token/);
  assert.match(ui, /validatedContentItems\(body\?\.items\)/);
  assert.match(ui, /activeRequest\.current\?\.abort\(\)/);
  assert.match(ui, /item\.status === "posted" && item\.external_url/);
  assert.match(ui, /does not approve, schedule, publish, or send anything/);
});

test("Agent Content is a protected Admin Console tab and deep link", async () => {
  const hub = await read("../apps/web/src/pages/AdminHub.jsx");
  const app = await read("../apps/web/src/App.jsx");
  assert.match(hub, /id: "content", label: "Agent content", superAdminOnly: true/);
  assert.match(hub, /superAdminTabPanel\("content", <AdminAgentContent key=\{user\?\.id\} ownerId=\{user\?\.id\} \/>\)/);
  assert.match(app, /"sponsor-inquiries", "content"/);
});
