import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read = relative => readFileSync(new URL("../"+(relative.startsWith("apps/web/") ? relative.slice(9) : relative),import.meta.url),"utf8");

test("Mail and Messaging are separate authenticated routes with the legacy Inbox route preserved",()=>{
 const app=read("apps/web/src/App.jsx");
 assert.match(app,/path="\/mail" element=\{<MemberAccess><Inbox\s*\/><\/MemberAccess>\}/);
 assert.match(app,/path="\/messaging" element=\{<MemberAccess><Messaging\s*\/><\/MemberAccess>\}/);
 assert.match(app,/path="\/inbox" element=\{<MemberAccess><Inbox\s*\/><\/MemberAccess>\}/);
 // Sprint 6 (2026-11-25): /communications folds into the tabbed Agents page;
 // the legacy route stays a MemberAccess-guarded redirect, so RESONANCE outreach
 // remains a separate destination from Mail and agent Messaging.
 assert.match(app,/path="\/communications" element=\{<MemberAccess><LegacyAgentsRedirect tab="communications" \/><\/MemberAccess>\}/);
});
test("navigation distinguishes Mail, agent Messaging and campaign outreach",()=>{
 // Slice 3: destinations live in lib/navModel.mjs, point at final
 // non-redirect routes, and use plain labels. Outreach is the Agents
 // communications tab directly, not the legacy /communications redirect.
 const source=read("apps/web/src/lib/navModel.mjs");
 assert.match(source,/to: "\/mail", label: "Mail"/);
 assert.match(source,/to: "\/messaging", label: "Transmissions", sub: "Messaging"/);
 assert.match(source,/to: "\/agents\?tab=communications", label: "Outreach"/);
 assert.doesNotMatch(source,/to: "\/inbox", label: "Inbox"/);
 assert.doesNotMatch(source,/to: "\/communications"/);
});
test("Mail is owner-scoped and does not accidentally expose the admin agent room",()=>{
 const page=read("apps/web/src/pages/Inbox.jsx");
 const service=read("apps/web/src/lib/inbox.js");
 assert.match(page,/>Mail<\/h1>/);
 assert.match(page,/to="\/messaging"/);
 assert.doesNotMatch(page,/AgentOperationsRoom/);
 assert.match(service,/\.eq\("owner_id", owner\)/);
});
test("Messaging is the single ZENITH chat with separate guarded operations room",()=>{
 const page=read("apps/web/src/pages/Messaging.jsx");
 const room=read("apps/web/src/components/agents/AgentOperationsRoom.jsx");
 assert.match(page,/agent="nexus"/);
 assert.match(page,/AgentOperationsRoom key=\{user.id\} user=\{user\}/);
 assert.ok(page.includes('<MemberAgentChat key={user.id} user={user} agent="nexus" campaignId={requestedCampaign}/>'));
 assert.match(page,/adminStatus==="admin"/);
 assert.ok(page.includes("useAdminAccess(user)"));
 assert.ok(!page.includes("window.dispatchEvent(new CustomEvent"));
 assert.match(page,/to="\/mail"/);
 assert.match(room,/ifund_current_user_is_verified_admin/);
 assert.match(room,/ifund_agent_operations_messages/);
 assert.doesNotMatch(page,/ifund_inbox_items/);
});
test("Messaging actions use readable IFund wording and touch-sized links",()=>{
 const page=read("apps/web/src/pages/Messaging.jsx");
 assert.match(page,/Chat with ZENITH, your single IFund agent/);
 assert.match(page,/inline-flex min-h-11 items-center font-semibold text-cyan-800 dark:text-cyan-300 underline/);
 assert.match(page,/text-sm text-muted-foreground/);
 assert.doesNotMatch(page,/Choose an agent/);
});
