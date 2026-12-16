import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const ui=read("../src/components/agents/BuilderOperationalReview.jsx");
const panel=read("../src/components/agents/AdminBuilderPanel.jsx");
const studio=read("../src/pages/AdminStudio.jsx");
const ops=read("../src/pages/OperationsHub.jsx");
const app=read("../src/App.jsx");
const sql=read("../../../supabase/migrations/20261113_ifund_super_admin_operational_snapshot.sql");
test("private Admin Builder diagnostics require verified super-admin authority",()=>{
 // Sprint 8 (2026-11-25): /admin/studio folds into the Admin Console as the
 // Studio tab; the route stays a super-admin-guarded redirect.
 assert.match(app,/path="\/admin\/studio" element=\{<MemberAccess><SuperAdminAccess><Navigate to="\/admin\?tab=studio" replace \/><\/SuperAdminAccess><\/MemberAccess>\}/);
 assert.match(sql,/ifund_current_user_is_verified_super_admin\(\)/);
 assert.match(sql,/revoke all on function public\.ifund_super_admin_operational_snapshot\(\) from public, anon/);
 assert.match(ui,/rpc\("ifund_super_admin_operational_snapshot"\)/);
 assert.match(studio,/<BuilderOperationalReview \/>/);
 assert.match(ops,/<BuilderOperationalReview \/>/);
});
test("Admin Builder diagnostics stay read-only; the panel is the only intake surface",()=>{
 for(const key of ["unresolved_platform_incidents","failed_workflow_jobs","overdue_workflow_jobs"])assert.ok(ui.includes(key));
 assert.match(ui,/does not edit source code/);
 assert.match(ui,/Super-admin approval remains/);
 assert.doesNotMatch(ui,/\.insert\(|\.update\(|\.delete\(|\/api\/admin\/builder|deploy\(|create_pull_request/);
 // Panel mounts beside diagnostics in both super-admin surfaces only.
 assert.match(studio,/<AdminBuilderPanel \/>/);
 assert.match(ops,/<AdminBuilderPanel \/>/);
});
test("builder panel: staged, live-state, bottom-pinned chat, 44px controls",()=>{
 for(const label of ["1","Ask","2","Review","3","Queue"])assert.ok(panel.includes(label),label);
 assert.match(panel,/\/api\/admin\/builder\/status/);
 assert.match(panel,/\/api\/admin\/builder\/chat/);
 assert.match(panel,/\/api\/admin\/builder\/tasks/);
 assert.match(panel,/live \? "Live" : "Unavailable"/);
 assert.match(panel,/disclosed AI agent/);
 assert.match(panel,/does not implement or deploy/);
 // Newest at the bottom, pinned-follow until the reader scrolls up.
 assert.match(panel,/scrollTop = el\.scrollHeight/);
 assert.match(panel,/pinnedRef/);
 assert.match(panel,/overflow-y-auto/);
 // Entry field and every button meet the 44px touch target.
 assert.match(panel,/id="admin-builder-entry"[\s\S]*?className="[^"]*min-h-11/);
 assert.ok((panel.match(/min-h-11 min-w-11/g)||[]).length>=3);
 // Entry text/placeholder/border/focus use theme tokens in both themes.
 assert.match(panel,/text-foreground placeholder:text-muted-foreground/);
 assert.match(panel,/border-slate-500[^"]*dark:border-slate-400/);
 assert.match(panel,/focus:ring-2 focus:ring-primary/);
 // No direct table writes from the browser; server endpoint only.
 assert.doesNotMatch(panel,/\.insert\(|\.update\(|\.delete\(|ifund_platform_incident/);
});
