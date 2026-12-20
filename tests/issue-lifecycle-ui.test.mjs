// Issue-lifecycle UI wiring + confirmation dedupe (2026-12-19).
// Members report/track issues, super_admins transition them in the
// Admin audit tab; confirmations are server-side on verified only.
// The dedupe/proof-allowlist migration is also executed on a real
// Postgres (PGlite) against minimal stubs of its dependencies.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  validateProofLink, validateIssueReport, validateIssueTransition,
  validateIssueRows, reportIssue, transitionIssue, listIssues,
  RECOMMENDED_PROOF_PATHS, issueStatusLabel,
} from "../apps/web/src/lib/issueLifecycle.mjs";
import { loadPGlite, readMigration } from "./helpers/pglite.js";

const source = (path) => readFile(resolve(path), "utf8");
const UUID = "11111111-1111-4111-8111-111111111111";

test("every recommended proof path passes SQL pattern and UI allowlist", () => {
  for (const path of RECOMMENDED_PROOF_PATHS) {
    const check = validateProofLink(path);
    assert.equal(check.ok, true, path + ": " + check.error);
    assert.equal(check.destination, path);
  }
  assert.equal(validateProofLink("/campaign/" + UUID).ok, true);
  assert.equal(validateProofLink("/admin?tab=audit").ok, true);
});

test("proof links that would dead-end in the UI are rejected client-side", () => {
  for (const bad of ["/unknown-page", "/Admin", "https://example.com/x",
    "//evil.example", "/notifications?token=secret", "/campaign/not-a-uuid",
    "/notifications#", "", null, "/notifications?tab=Audit"]) {
    assert.equal(validateProofLink(bad).ok, false, String(bad));
  }
  assert.match(validateProofLink("/unknown-page").error, /allowlist/);
});

test("report and transition validation mirror the SQL rules", () => {
  assert.equal(validateIssueReport({ title: "ab" }).ok, false);
  assert.equal(validateIssueReport({ title: "x".repeat(201) }).ok, false);
  assert.deepEqual(
    validateIssueReport({ title: "  Broken badge ", detail: " " }).value,
    { title: "Broken badge", detail: null });
  // repairing/repaired need no proof and send no confirmation.
  assert.equal(validateIssueTransition({ status: "repairing" }).ok, true);
  assert.equal(validateIssueTransition({ status: "found" }).ok, false);
  // verified requires allowlist-safe proof + a real note.
  assert.equal(validateIssueTransition({ status: "verified",
    proofUrl: "/unknown", note: "Checked it thoroughly." }).ok, false);
  assert.equal(validateIssueTransition({ status: "verified",
    proofUrl: "/notifications", note: "short" }).ok, false);
  assert.deepEqual(validateIssueTransition({ status: "verified",
    proofUrl: "/notifications", note: " Badge now clears. " }).value,
    { status: "verified", proofUrl: "/notifications",
      note: "Badge now clears." });
  // Stored proof is reused when the admin does not override it.
  assert.equal(validateIssueTransition({ status: "verified",
    note: "Checked it thoroughly.",
    currentProofUrl: "/mail" }).value.proofUrl, "/mail");
});

test("issue rows validate and only verified rows expose a proof link", () => {
  const rows = validateIssueRows([
    { id: UUID, title: "Badge", status: "repairing", proof_url: "/notifications",
      verification_note: null, created_at: "2026-12-19T00:00:00Z",
      verified_at: null },
    { id: UUID, title: "Badge", status: "verified", proof_url: "/mail#outbox",
      verification_note: "Sent and read back.",
      created_at: "2026-12-19T00:00:00Z",
      verified_at: "2026-12-19T01:00:00Z" },
  ]);
  assert.equal(rows[0].proofDestination, null);
  assert.equal(rows[1].proofDestination, "/mail#outbox");
  assert.equal(issueStatusLabel("verified"), "Verified repaired");
  assert.throws(() => validateIssueRows([{ id: UUID, title: "x",
    status: "closed", proof_url: null, verification_note: null,
    created_at: "2026-12-19T00:00:00Z", verified_at: null }]));
  assert.throws(() => validateIssueRows("nope"));
});

test("RPC wrappers call the lifecycle RPCs with exact arguments", async () => {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === "ifund_issue_report") return { data: UUID, error: null };
    if (name === "ifund_issue_transition") return { data: args.p_status, error: null };
    return { data: [], error: null };
  } };
  assert.equal(await reportIssue(client, { title: "Broken badge" }), UUID);
  assert.deepEqual(calls[0], ["ifund_issue_report",
    { p_title: "Broken badge", p_detail: null, p_proof_url: "/notifications" }]);
  await transitionIssue(client, { id: UUID, proofUrl: "/notifications" },
    { status: "verified", note: "Badge now clears." });
  assert.deepEqual(calls[1], ["ifund_issue_transition",
    { p_issue: UUID, p_status: "verified", p_proof_url: "/notifications",
      p_verification_note: "Badge now clears." }]);
  assert.deepEqual(await listIssues(client), []);
  const failing = { rpc: async () => ({ data: null, error: new Error("x") }) };
  await assert.rejects(reportIssue(failing, { title: "Broken badge" }),
    /Nothing was recorded/);
});

test("member and admin UI are wired platform-wide, no special cases", async () => {
  const [notifications, help, audit, card, queue] = await Promise.all([
    source("apps/web/src/pages/Notifications.jsx"),
    source("apps/web/src/pages/Help.jsx"),
    source("apps/web/src/pages/AdminAudit.jsx"),
    source("apps/web/src/components/notifications/IssueReportCard.jsx"),
    source("apps/web/src/components/notifications/AdminIssueQueue.jsx"),
  ]);
  assert.match(notifications, /import IssueReportCard/);
  assert.match(notifications, /<IssueReportCard \/>/);
  assert.match(help, /to="\/notifications#report-issue"/);
  assert.match(card, /headingId="report-issue"/);
  assert.match(audit, /import AdminIssueQueue/);
  assert.match(audit, /<AdminIssueQueue \/>/);
  // Honest copy: confirmations are server-side, verified only.
  assert.match(card, /only after the repair is verified/);
  assert.match(queue, /sent by the server only when an issue is verified/);
  assert.match(queue, /Mark verified & send confirmation/);
  assert.match(queue, /RECOMMENDED_PROOF_PATHS/);
  // Platform-wide for every member/admin; nobody is special-cased.
  assert.doesNotMatch(card + queue, /\bhera\b|interplanetarysister/i);
});

test("new JSX compiles", async (t) => {
  let transformWithEsbuild;
  try { ({ transformWithEsbuild } = await import("vite")); }
  catch { t.skip("vite is not installed"); return; }
  for (const path of [
    "apps/web/src/components/notifications/IssueReportCard.jsx",
    "apps/web/src/components/notifications/AdminIssueQueue.jsx",
    "apps/web/src/pages/Notifications.jsx",
    "apps/web/src/pages/AdminAudit.jsx",
    "apps/web/src/pages/Help.jsx",
  ]) {
    const result = await transformWithEsbuild(await source(path), path,
      { loader: "jsx" });
    assert.ok(result.code.length > 0, path);
  }
});

const MIGRATION =
  "supabase/migrations/20261219240000_ifund_issue_confirmation_dedupe_proof_allowlist.sql";

test("migration dedupes structurally and keeps super_admin-only scope", async () => {
  const sql = await source(MIGRATION);
  assert.match(sql, /u\.id is distinct from v_row\.reporter_id/);
  assert.match(sql, /ifund_issue_proof_link_ok/);
  assert.match(sql, /raw_app_meta_data->>'role' = 'super_admin'/);
  // Admin notice scope is not broadened to the (empty) admin role.
  assert.doesNotMatch(sql, /role' = 'admin'/);
  // Confirmations still exist only under the verified branch.
  const verifiedBranch = sql.slice(sql.indexOf("if p_status = 'verified' then\n    if v_row.reporter_id"));
  assert.match(verifiedBranch, /Repair confirmed/);
  assert.equal((sql.match(/insert into public\.ifund_notifications/g) || []).length, 2);
  assert.match(sql, /grant execute on function public\.ifund_issue_transition\(uuid,text,text,text\)\s+to authenticated/);
});

const PGlite = await loadPGlite();
const SKIP = PGlite ? false : "@electric-sql/pglite is not installed";
const REPORTER_ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ADMIN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MEMBER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

async function seededDb() {
  const db = new PGlite();
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text,
      raw_app_meta_data jsonb not null default '{}',
      email_confirmed_at timestamptz, is_anonymous boolean not null default false);
    create or replace function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create or replace function auth.role() returns text language sql stable
      as $$ select nullif(current_setting('test.role', true), '') $$;
    create role anon; create role authenticated;
    create table public.ifund_notifications (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid, title text, body text, type text, link text,
      canonical_operation_id text);
    create unique index ifund_notifications_canonical_idx
      on public.ifund_notifications (canonical_operation_id)
      where canonical_operation_id is not null;
    create table public.ifund_issue_events (
      id uuid primary key default gen_random_uuid(),
      reporter_id uuid references auth.users(id) on delete set null,
      title text not null, detail text,
      status text not null default 'found'
        check (status in ('found','repairing','repaired','verified')),
      proof_url text, verification_note text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      verified_at timestamptz);
    alter table public.ifund_issue_events enable row level security;
    create or replace function public.ifund_current_user_is_verified_super_admin()
    returns boolean language sql stable security definer set search_path='' as $$
      select exists (select 1 from auth.users u where u.id = auth.uid()
        and u.raw_app_meta_data->>'role' = 'super_admin'
        and u.email_confirmed_at is not null and u.is_anonymous is false) $$;
    create or replace function public.ifund_notify_super_admins(
      p_title text, p_body text, p_link text, p_key text)
    returns integer language plpgsql volatile security definer
    set search_path='' set row_security='off' as $fn$
    declare v_count integer;
    begin
      insert into public.ifund_notifications(owner_id,title,body,type,link,canonical_operation_id)
      select u.id, left(p_title,200), left(p_body,4000), 'system', p_link,
             p_key || ':' || u.id::text
      from auth.users u
      where u.raw_app_meta_data->>'role' = 'super_admin'
        and u.email_confirmed_at is not null and u.is_anonymous is false
      on conflict (canonical_operation_id)
        where canonical_operation_id is not null do nothing;
      get diagnostics v_count = row_count;
      return v_count;
    end $fn$;
    insert into auth.users(id,email,raw_app_meta_data,email_confirmed_at) values
      ('${REPORTER_ADMIN}','a@example.com','{"role":"super_admin"}',now()),
      ('${OTHER_ADMIN}','b@example.com','{"role":"super_admin"}',now()),
      ('${MEMBER}','m@example.com','{}',now());
  `);
  await db.exec(readMigration(MIGRATION));
  return db;
}
const asUser = (db, uid) => db.exec(
  `select set_config('test.uid','${uid}',false), set_config('test.role','authenticated',false)`);
const noticesFor = async (db, uid) => (await db.query(
  `select title, link from public.ifund_notifications where owner_id='${uid}' order by title`)).rows;

test("reporter-admin gets exactly one confirmation; other admin gets one", { skip: SKIP }, async () => {
  const db = await seededDb();
  await asUser(db, REPORTER_ADMIN);
  const id = (await db.query(
    `select public.ifund_issue_report('Badge stuck', null, '/notifications') as id`)).rows[0].id;
  // Repairing/repaired send no confirmation.
  await db.query(`select public.ifund_issue_transition('${id}','repairing')`);
  await db.query(`select public.ifund_issue_transition('${id}','repaired')`);
  assert.equal((await noticesFor(db, REPORTER_ADMIN))
    .filter((n) => n.title.startsWith("Repair confirmed")).length, 0);
  // Dead-end proof links are refused at verify time.
  await assert.rejects(db.query(
    `select public.ifund_issue_transition('${id}','verified','/unknown-page','Checked it thoroughly.')`));
  await db.query(
    `select public.ifund_issue_transition('${id}','verified','/notifications','Badge now clears.')`);
  const reporterNotices = (await noticesFor(db, REPORTER_ADMIN))
    .filter((n) => n.title.startsWith("Repair confirmed"));
  assert.equal(reporterNotices.length, 1);
  assert.equal(reporterNotices[0].link, "/notifications");
  assert.equal((await noticesFor(db, OTHER_ADMIN))
    .filter((n) => n.title.startsWith("Repair confirmed")).length, 1);
  // Re-verifying is idempotent: still exactly one each.
  await db.query(
    `select public.ifund_issue_transition('${id}','verified','/notifications','Badge now clears.')`);
  assert.equal((await noticesFor(db, REPORTER_ADMIN))
    .filter((n) => n.title.startsWith("Repair confirmed")).length, 1);
});

test("member reporter is confirmed once and proof allowlist holds in SQL", { skip: SKIP }, async () => {
  const db = await seededDb();
  const ok = async (path) => (await db.query(
    `select public.ifund_issue_proof_link_ok($1) as ok`, [path])).rows[0].ok;
  for (const path of RECOMMENDED_PROOF_PATHS)
    assert.equal(await ok(path), true, path);
  for (const bad of ["/unknown-page", "/notifications?token=x",
    "/campaign/nope", "https://example.com", "/Admin", null])
    assert.equal(await ok(bad), false, String(bad));
  await asUser(db, MEMBER);
  const id = (await db.query(
    `select public.ifund_issue_report('Mail badge', 'detail', '/mail') as id`)).rows[0].id;
  await assert.rejects(db.query(
    `select public.ifund_issue_report('Bad proof', null, '/unknown-page')`));
  // A member cannot transition issues.
  await assert.rejects(db.query(
    `select public.ifund_issue_transition('${id}','repairing')`));
  await asUser(db, OTHER_ADMIN);
  await db.query(
    `select public.ifund_issue_transition('${id}','verified',null,'Mail badge now clears.')`);
  const memberNotices = (await noticesFor(db, MEMBER))
    .filter((n) => n.title.startsWith("Repair confirmed"));
  assert.equal(memberNotices.length, 1);
  assert.equal(memberNotices[0].link, "/mail");
});
