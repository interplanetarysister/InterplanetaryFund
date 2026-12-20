import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = p => readFileSync(new URL("../../../"+p, import.meta.url), "utf8");
const web = p => readFileSync(new URL("../"+p, import.meta.url), "utf8");
const migration = root("supabase/migrations/20261219210000_ifund_mail_admin_notifications_issue_lifecycle.sql");

test("admin notifications cover business mail, moderation, support with proof links", () => {
  assert.match(migration, /admin_inbound_email/);
  assert.match(migration, /'\/mail#business-mail'/);
  assert.match(migration, /ifund_social_reports/);
  assert.match(migration, /'\/admin\?tab=social-moderation'/);
  assert.match(migration, /ifund_support_ticket/);
  assert.match(migration, /'\/help\?tab=tickets'/);
  // Recipients are role-based, never email matching.
  assert.match(migration, /raw_app_meta_data->>'role' = 'super_admin'/);
  assert.doesNotMatch(migration, /@gmail\.com|@interplanetaryfund\.com'/);
});

test("mail arrival and outbox terminal states notify the owner", () => {
  assert.match(migration, /ifund_inbox_arrival_notice/);
  assert.match(migration, /'inbox-arrival:' \|\| new\.id::text/);
  assert.match(migration, /new\.status in \('sent','failed'\)/);
  assert.match(migration, /'\/mail#outbox'/);
});

test("repair confirmations only on verified transition with proof", () => {
  assert.match(migration, /create table if not exists public\.ifund_issue_events/);
  assert.match(migration, /status in \('found','repairing','repaired','verified'\)/);
  assert.match(migration, /Verified requires an internal proof link and verification note/);
  assert.match(migration, /'Repair confirmed: '/);
  assert.match(migration, /issue-verified:/);
  // Transition is super_admin/service only; table is not client-readable.
  assert.match(migration, /ifund_current_user_is_verified_super_admin/);
  assert.match(migration, /revoke all on public\.ifund_issue_events from public, anon, authenticated/);
});

test("inbox deep links keep bounded query/hash; stale mail copy repaired", () => {
  const inbox = web("src/pages/Inbox.jsx");
  assert.match(inbox, /return safeNoticeDestination\(value\);/);
  assert.doesNotMatch(inbox, /if \(url\.search \|\| url\.hash\) return null;/);
  assert.match(inbox, /id="business-mail"/);
  assert.match(inbox, /id="outbox"/);
  const notifications = web("src/pages/Notifications.jsx");
  assert.doesNotMatch(notifications, /replying from Mail is not available yet/);
  assert.match(notifications, /queued message has not been sent yet/);
});

test("outbox section always renders, even when empty or no mailbox", () => {
  const inbox = web("src/pages/Inbox.jsx");
  // Exactly one #outbox anchor, not gated on rows existing.
  assert.equal(inbox.match(/id="outbox"/g).length, 1);
  assert.match(inbox, /<section id="outbox" aria-label="Outbox"/);
  assert.doesNotMatch(inbox, /outbox\.length > 0 &&/);
  assert.doesNotMatch(inbox, /businessOutbox\.length > 0 &&/);
  // Honest empty states for member, no-mailbox, and business (admin) paths.
  assert.match(inbox, /No queued mail\./);
  assert.match(inbox, /No queued business mail\./);
  assert.match(inbox, /Queued mail has not been sent until outbound mail is verified\./);
  assert.match(inbox, /Business outbox/);
});
