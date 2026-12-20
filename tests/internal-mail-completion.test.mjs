// Internal mail completion (2026-12-19): business reply on the shared
// outbox, ACL alignment, routing-verification writer, @mail visibility.
// Migrations 230/250/260 execute on real Postgres (PGlite) with stubs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { replyBusinessMail, loadBusinessMailOutbox } from "../apps/web/src/lib/memberMail.mjs";
import { loadPGlite, readMigration } from "./helpers/pglite.js";

const source = (path) => readFile(resolve(path), "utf8");
const SUPER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"; // super_admin, no ACL row
const ACL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"; // ACL reader, not super
const MEMBER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"; // unlimited member
const OUTSIDER = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const PGlite = await loadPGlite();
const SKIP = PGlite ? false : "@electric-sql/pglite is not installed";

async function seededDb() {
  const db = new PGlite();
  await db.exec(`
    create schema if not exists auth;
    create schema if not exists ifund_access;
    create schema if not exists ifund_ops;
    create table auth.users (id uuid primary key, email text,
      raw_app_meta_data jsonb not null default '{}',
      email_confirmed_at timestamptz, is_anonymous boolean not null default false);
    create or replace function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create or replace function auth.role() returns text language sql stable
      as $$ select nullif(current_setting('test.role', true), '') $$;
    create role anon; create role authenticated; create role service_role;
    create table public.ifund_notifications (
      id uuid primary key default gen_random_uuid(), owner_id uuid,
      title text, body text, type text, link text, canonical_operation_id text);
    create unique index ifund_notifications_canonical_idx
      on public.ifund_notifications (canonical_operation_id)
      where canonical_operation_id is not null;
    create table public.ifund_inbox_items (
      id uuid primary key default gen_random_uuid(), owner_id uuid not null,
      platform text not null, type text not null default 'system',
      author text, content text not null default '', link text,
      status text not null default 'open', campaign_id uuid,
      campaign_title text, recipient_address text, external_message_id text,
      connection_id text, reply_support text not null default 'unknown',
      mailbox_priority text, canonical_operation_id text,
      created_at timestamptz not null default now());
    create unique index ifund_inbox_canonical_idx
      on public.ifund_inbox_items (canonical_operation_id)
      where canonical_operation_id is not null;
    create table public.ifund_profiles (id uuid primary key,
      account_status text not null default 'active',
      account_deletion_pending boolean not null default false);
    create table public.ifund_campaigns (id uuid primary key, owner_id uuid, title text);
    create table public.ifund_campaign_email_options (
      owner_id uuid primary key, local_part text, opted_in boolean,
      campaign_id uuid, routing_verified_at timestamptz);
    create table ifund_access.member_entitlements (
      owner_id uuid, tier text, status text, provider text,
      verified_at timestamptz, valid_until timestamptz, receipt_id text);
    create table ifund_ops.campaign_email_addon_billing (
      owner_id uuid primary key, provider text, environment text,
      provider_plan_id text, amount_cents integer, currency text,
      state text, verified_at timestamptz, paid_through timestamptz,
      last_provider_event_id text, routing_verified_at timestamptz);
    create table ifund_ops.campaign_email_billing_plan (
      singleton boolean primary key, provider_plan_id text, enabled boolean,
      provider text, environment text, amount_cents integer, currency text,
      interval text, provider_verified_at timestamptz,
      webhook_verified_at timestamptz);
    create table public.ifund_member_mail_outbox (
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null references auth.users(id) on delete cascade,
      from_address text not null, to_address text not null,
      subject text not null default '', body_text text not null,
      in_reply_to uuid, status text not null default 'queued'
        check (status in ('queued','sending','sent','failed','cancelled')),
      idempotency_key text not null, provider_message_id text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (owner_id, idempotency_key));
    create or replace function public.ifund_current_user_is_verified_super_admin()
    returns boolean language sql stable security definer set search_path='' as $$
      select exists (select 1 from auth.users u where u.id = auth.uid()
        and u.raw_app_meta_data->>'role' = 'super_admin'
        and u.email_confirmed_at is not null and u.is_anonymous is false) $$;
    create or replace function public.ifund_paid_campaign_email_inbound_recipient(p_address text)
    returns table(owner_id uuid, campaign_id uuid, recipient_address text)
    language sql stable as $$ select null::uuid, null::uuid, null::text where false $$;
    create or replace function public.ifund_member_mail_access()
    returns jsonb language sql stable as $$
      select jsonb_build_object('allowed', false) $$;
    insert into auth.users(id,email,raw_app_meta_data,email_confirmed_at) values
      ('${SUPER}','s@example.com','{"role":"super_admin"}',now()),
      ('${ACL}','a@example.com','{}',now()),
      ('${MEMBER}','m@example.com','{}',now()),
      ('${OUTSIDER}','o@example.com','{}',now());
    insert into public.ifund_profiles(id) values ('${MEMBER}');
    insert into public.ifund_campaign_email_options(owner_id,local_part,opted_in)
      values ('${MEMBER}','memberhandle',true);
    insert into ifund_access.member_entitlements
      values ('${MEMBER}','unlimited','active','paypal',now()-interval '1 day',
              now()+interval '30 days','rcpt-1');
  `);
  await db.exec(readMigration(
    "supabase/migrations/20261219230000_ifund_mail_outbox_dispatcher.sql"));
  await db.exec(readMigration(
    "supabase/migrations/20261219250000_ifund_business_mail_schema_commit.sql"));
  await db.exec(readMigration(
    "supabase/migrations/20261219260000_ifund_internal_mail_completion.sql"));
  // Terminal-notice trigger (from 20261219210000, live) on the new function.
  await db.exec(`
    create trigger ifund_outbox_terminal_notice
      after update of status on public.ifund_member_mail_outbox
      for each row execute function public.ifund_outbox_terminal_notice();
    insert into public.ifund_admin_mail_access(user_id) values ('${ACL}');
  `);
  return db;
}
const asUser = (db, uid) => db.exec(
  `select set_config('test.uid','${uid}',false), set_config('test.role','authenticated',false)`);

test("business reply: ACL union super_admin, server-derived addressing", { skip: SKIP }, async () => {
  const db = await seededDb();
  const msg = (await db.query(`
    insert into public.admin_inbound_email(recipient_address,sender_address,subject,body_text)
    values ('support@interplanetaryfund.com','Sender Name <sender@example.com>','Help me','body')
    returning id`)).rows[0].id;
  // Outsider and plain member are denied read + reply.
  await asUser(db, OUTSIDER);
  await assert.rejects(db.query(`select public.ifund_admin_mail_list()`));
  await assert.rejects(db.query(
    `select public.ifund_admin_mail_reply('${msg}','hi','key-1234567890abcdef')`));
  // Super_admin WITHOUT an ACL row can read and reply (ACL gap fixed).
  await asUser(db, SUPER);
  assert.equal((await db.query(`select public.ifund_admin_mail_list() as l`))
    .rows[0].l.length, 1);
  const reply = (await db.query(
    `select public.ifund_admin_mail_reply('${msg}','On it.','key-1234567890abcdef') as r`))
    .rows[0].r;
  assert.equal(reply.status, "queued"); // honest: not sent
  assert.equal(reply.from_address, "support@interplanetaryfund.com");
  assert.equal(reply.to_address, "sender@example.com");
  const row = (await db.query(
    `select kind, subject, in_reply_to_admin_mail from public.ifund_member_mail_outbox where id='${reply.id}'`)).rows[0];
  assert.equal(row.kind, "business");
  assert.equal(row.subject, "Re: Help me");
  assert.equal(row.in_reply_to_admin_mail, msg);
  assert.equal((await db.query(
    `select is_read from public.admin_inbound_email where id='${msg}'`)).rows[0].is_read, true);
  assert.equal((await db.query(
    `select count(*)::int c from public.ifund_admin_mail_audit where action='reply_queued'`)).rows[0].c, 1);
  // Idempotent retry returns the same row; conflicting body is refused.
  const again = (await db.query(
    `select public.ifund_admin_mail_reply('${msg}','On it.','key-1234567890abcdef') as r`)).rows[0].r;
  assert.equal(again.id, reply.id);
  await assert.rejects(db.query(
    `select public.ifund_admin_mail_reply('${msg}','Different','key-1234567890abcdef')`));
  // Claim gate: business row is dispatchable only with ACL recheck.
  const claimed = (await db.query(`select public.ifund_member_mail_claim(10) as c`)).rows[0].c;
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].kind, "business");
  assert.equal(claimed[0].routing_verified, true);
  // Terminal fan-out reaches ACL reader + super_admin, proof link set.
  await db.query(`update public.ifund_member_mail_outbox set status='sent' where id='${reply.id}'`);
  const notices = (await db.query(
    `select owner_id, link from public.ifund_notifications order by owner_id`)).rows;
  assert.deepEqual(notices.map(n => n.owner_id).sort(), [SUPER, ACL].sort());
  assert.ok(notices.every(n => n.link === "/mail#business-mail"));
});

test("routing writer: first signed delivery verifies Unlimited alias", { skip: SKIP }, async () => {
  const db = await seededDb();
  assert.equal((await db.query(
    `select routing_verified_at from public.ifund_campaign_email_options where owner_id='${MEMBER}'`))
    .rows[0].routing_verified_at, null);
  const id = (await db.query(`
    select public.ifund_receive_paid_campaign_email(
      'memberhandle@interplanetaryfund.com','ext@example.com','Hi','hello','msg-1') as id`)).rows[0].id;
  assert.ok(id);
  assert.notEqual((await db.query(
    `select routing_verified_at from public.ifund_campaign_email_options where owner_id='${MEMBER}'`))
    .rows[0].routing_verified_at, null);
  assert.equal((await db.query(
    `select count(*)::int c from public.ifund_inbox_items where owner_id='${MEMBER}'`)).rows[0].c, 1);
  // Business addresses and unknown aliases still fail closed.
  await assert.rejects(db.query(`
    select public.ifund_receive_paid_campaign_email(
      'support@interplanetaryfund.com','ext@example.com','Hi','hello','msg-2')`));
  await assert.rejects(db.query(`
    select public.ifund_receive_paid_campaign_email(
      'nobodyhere@interplanetaryfund.com','ext@example.com','Hi','hello','msg-3')`));
  // Attestation needs super_admin + evidence; member cannot self-verify.
  await asUser(db, MEMBER);
  await assert.rejects(db.query(
    `select public.ifund_attest_email_routing('memberhandle@interplanetaryfund.com','routing test msg-1 delivered')`));
  await asUser(db, SUPER);
  await assert.rejects(db.query(
    `select public.ifund_attest_email_routing('memberhandle@interplanetaryfund.com','short')`));
  const att = (await db.query(
    `select public.ifund_attest_email_routing('memberhandle@interplanetaryfund.com','Cloudflare routing test delivered msg-1') as r`)).rows[0].r;
  assert.equal(att.routing_verified, true);
  assert.equal((await db.query(
    `select count(*)::int c from public.ifund_email_routing_attestations`)).rows[0].c, 1);
});

test("@mail messages sync to owner inbox or fail closed", { skip: SKIP }, async () => {
  const db = await seededDb();
  const box = (await db.query(`
    insert into business_mail.mailboxes(organization_id,owner_user_id,local_part,status,entitlement_verified_at,paid_until)
    values ('org','${MEMBER}','memberhandle','active',now(),now()+interval '30 days')
    returning id`)).rows[0].id;
  await db.query(`
    insert into business_mail.addresses(mailbox_id,local_part,status)
    values ('${box}','memberhandle','active')`);
  await db.query(`
    select public.ifund_receive_member_email(
      'memberhandle@mail.interplanetaryfund.com','ext@example.com','Subj','body','pm-1')`);
  const items = (await db.query(
    `select recipient_address, link from public.ifund_inbox_items where owner_id='${MEMBER}'`)).rows;
  assert.equal(items.length, 1);
  assert.equal(items[0].recipient_address, "memberhandle@mail.interplanetaryfund.com");
  // Unresolvable owner: insert fails closed, nothing lands invisibly.
  const badBox = (await db.query(`
    insert into business_mail.mailboxes(organization_id,owner_user_id,local_part,status,entitlement_verified_at,paid_until)
    values ('org','not-a-uuid','otherhandle','active',now(),now()+interval '30 days')
    returning id`)).rows[0].id;
  await db.query(`
    insert into business_mail.addresses(mailbox_id,local_part,status)
    values ('${badBox}','otherhandle','active')`);
  await assert.rejects(db.query(`
    select public.ifund_receive_member_email(
      'otherhandle@mail.interplanetaryfund.com','ext@example.com','Subj','body','pm-2')`));
  assert.equal((await db.query(
    `select count(*)::int c from business_mail.messages where provider_message_id='pm-2'`)).rows[0].c, 0);
});

test("reply UI + lib wiring, honest queued copy, no special cases", async () => {
  const [inbox, lib] = await Promise.all([
    source("apps/web/src/pages/Inbox.jsx"),
    source("apps/web/src/lib/memberMail.mjs"),
  ]);
  assert.match(inbox, /replyBusinessMail/);
  assert.match(inbox, /Business outbox/);
  assert.match(inbox, /it has not been sent yet/);
  assert.doesNotMatch(inbox + lib, /\bhera\b|interplanetarysister/i);
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === "ifund_admin_mail_reply")
      return { data: { ok: true, id: "11111111-1111-4111-8111-111111111111", status: "queued" }, error: null };
    return { data: [], error: null };
  } };
  await replyBusinessMail(client, {
    messageId: "22222222-2222-4222-8222-222222222222", body: "hi",
    idempotencyKey: "key-1234567890abcdef" });
  assert.deepEqual(calls[0], ["ifund_admin_mail_reply", {
    p_message: "22222222-2222-4222-8222-222222222222", p_body: "hi",
    p_idempotency_key: "key-1234567890abcdef" }]);
  assert.deepEqual(await loadBusinessMailOutbox(client), []);
});

test("notifications Worker source matches recovered live hashes", async () => {
  const expected = {
    "workers/ifund-notifications/worker/bodyLimit.js":
      "b9d75b284f7fbaae953b95162f14979d5d3ad0be6eca1d5aea09e236f6fee7e9",
    "workers/ifund-notifications/worker/notificationsWorker.js":
      "64401fc0031087bd21f23604a36db2aa2ba397030ae426e60fce375c62f2949a",
    "workers/ifund-notifications/worker/reads.js":
      "da53ac34b753ab234feeba3dc74f1a205a434294ee2b7f731054ff60de759d6f",
  };
  for (const [path, hash] of Object.entries(expected)) {
    const bytes = await readFile(resolve(path));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hash, path);
  }
  const config = await source("workers/ifund-notifications/wrangler.jsonc");
  assert.match(config, /"main": "worker\/notificationsWorker\.js"/);
  assert.match(config, /"keep_vars": true/);
});
