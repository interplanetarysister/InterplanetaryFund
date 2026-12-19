import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL("../supabase/migrations/20261218201000_ifund_agent_tool_permissions.sql", import.meta.url),
  "utf8",
);
const providerMigration = readFileSync(
  new URL("../supabase/migrations/20261218201100_ifund_notion_todoist_oauth_providers.sql", import.meta.url),
  "utf8",
);
const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const stranger = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const hash = "a".repeat(64);
const requestId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email_confirmed_at timestamptz, is_anonymous boolean default false);
    insert into auth.users (id, email_confirmed_at) values ('${owner}', now()), ('${stranger}', now());
    create function public.ifund_member_connection_allowed() returns boolean
      language sql stable security definer set search_path = '' as $$
      select auth.uid() is not null and exists (
        select 1 from auth.users u where u.id = auth.uid()
          and u.is_anonymous is false and u.email_confirmed_at is not null)
      $$;
    create function public.ifund_current_account_is_active() returns boolean
      language sql stable as $$ select auth.uid() is not null $$;
  `);
  const who = async (id, role = "authenticated") => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || ""]);
    if (role !== "postgres") await db.exec("set role " + role);
  };
  return { db, who, query: (q, args = []) => db.query(q, args) };
}

test("tool toggles are owner-scoped, destructive is exact-only, authorize audits every attempt", async (t) => {
  const { db, who, query } = await fixture(t);
  await db.exec(migration);

  // No direct table access for members; RPCs only.
  await who(owner);
  await assert.rejects(query("select * from public.ifund_agent_tool_permissions"), /permission denied/);
  await assert.rejects(query("select * from public.ifund_agent_tool_audit"), /permission denied/);
  assert.equal(
    (await query("select has_function_privilege('anon', 'public.ifund_my_tool_permissions()', 'execute') ok")).rows[0].ok,
    false,
  );
  assert.equal(
    (await query("select has_function_privilege('authenticated', 'public.ifund_agent_tool_authorize(uuid,text,text,text,text,text,uuid)', 'execute') ok")).rows[0].ok,
    false,
  );

  // Enable a read tool and a destructive tool (exact forced by caller rule).
  await query("select public.ifund_set_tool_permission($1,$2,$3,$4,$5)",
    ["notion", "search", "read", true, "queue"]);
  await query("select public.ifund_set_tool_permission($1,$2,$3,$4,$5)",
    ["notion", "trash_page", "destructive", true, "exact"]);
  // Destructive with queue approval is rejected in SQL.
  await assert.rejects(
    query("select public.ifund_set_tool_permission($1,$2,$3,$4,$5)",
      ["todoist", "delete_task", "destructive", true, "queue"]),
    /Invalid tool permission/,
  );
  const mine = (await query("select provider, tool_name, effect, enabled, approval_mode from public.ifund_my_tool_permissions()")).rows;
  assert.equal(mine.length, 2);

  // Stranger sees none of the owner's toggles.
  await who(stranger);
  assert.equal((await query("select * from public.ifund_my_tool_permissions()")).rows.length, 0);

  // Service-role authorize: enabled read allowed, disabled write blocked,
  // both audited; wrong effect blocked.
  await who("", "postgres");
  const ok = (await query(
    "select public.ifund_agent_tool_authorize($1,$2,$3,$4,$5,$6,$7) v",
    [owner, "notion", "search", "read", "link", hash, requestId])).rows[0].v;
  assert.equal(ok.allowed, true);
  assert.ok(ok.audit_id);
  const blocked = (await query(
    "select public.ifund_agent_tool_authorize($1,$2,$3,$4,$5,$6,$7) v",
    [owner, "notion", "create_page", "write", "story", hash, requestId])).rows[0].v;
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.status, 403);
  const wrongEffect = (await query(
    "select public.ifund_agent_tool_authorize($1,$2,$3,$4,$5,$6,$7) v",
    [owner, "notion", "search", "write", "link", hash, requestId])).rows[0].v;
  assert.equal(wrongEffect.allowed, false);

  // Completion + member audit readback (owner only).
  assert.equal(
    (await query("select public.ifund_agent_tool_complete($1,$2,$3) ok",
      [ok.audit_id, "completed", "receipt-1"])).rows[0].ok, true);
  await who(owner);
  const audit = (await query("select tool_name, status from public.ifund_my_tool_audit(10)")).rows;
  assert.equal(audit.length, 3);
  assert.ok(audit.some((row) => row.tool_name === "search" && row.status === "completed"));
  assert.ok(audit.some((row) => row.tool_name === "create_page" && row.status === "blocked"));
  await who(stranger);
  assert.equal((await query("select * from public.ifund_my_tool_audit(10)")).rows.length, 0);
});

test("notion/todoist provider widening lets the vault store and disconnect them", async (t) => {
  const { db, who, query } = await fixture(t);
  const ids15 = "'google','youtube','linkedin','x','tiktok','facebook_pages','instagram','discord','github','twitch','slack','patreon','eventbrite','pinterest','reddit'";
  await db.exec(`
    create table public.ifund_oauth_transactions (
      state_hash text, owner_id uuid, provider text check (provider in (${ids15})),
      verifier_ciphertext jsonb, redirect_uri text, expires_at timestamptz, created_at timestamptz default now());
    create table public.ifund_provider_tokens (
      owner_id uuid, provider text check (provider in (${ids15})),
      provider_subject text, token_ciphertext jsonb, granted_scopes text[] default '{}',
      expires_at timestamptz, refresh_expires_at timestamptz, key_version smallint default 1,
      status text default 'active', updated_at timestamptz default now(),
      primary key (owner_id, provider));
    create table public.ifund_provider_connection_events (
      id uuid primary key default gen_random_uuid(), owner_id uuid,
      provider text check (provider in (${ids15})), event_type text,
      metadata jsonb default '{}', occurred_at timestamptz default now());
    create table public.ifund_provider_registrations (
      provider text primary key check (provider in (${ids15})));
    create table public.ifund_connections (
      owner_id uuid, provider text, status text default 'disconnected',
      verified_at timestamptz, primary key (owner_id, provider));
  `);
  await db.exec(providerMigration);
  await who("", "postgres");
  await query("select public.ifund_store_provider_connection_v2($1::uuid,$2,$3,$4::jsonb,$5::text[],null::timestamptz,null::timestamptz,1::smallint,'connected')",
    [owner, "notion", "notion-user-1", JSON.stringify({ version: 1 }), ["default"]]);
  await query("select public.ifund_store_provider_connection_v2($1::uuid,$2,$3,$4::jsonb,$5::text[],null::timestamptz,null::timestamptz,1::smallint,'connected')",
    [owner, "todoist", "12345", JSON.stringify({ version: 1 }), ["data:read_write"]]);
  await assert.rejects(
    query("select public.ifund_store_provider_connection_v2($1::uuid,$2,$3,$4::jsonb,$5::text[],null::timestamptz,null::timestamptz,1::smallint,'connected')",
      [owner, "myspace", "x", JSON.stringify({ version: 1 }), []]),
    /Invalid provider connection payload/,
  );
  await who(owner);
  assert.equal((await query("select public.ifund_disconnect_provider($1) ok", ["todoist"])).rows[0].ok, true);
  await who("", "postgres");
  const rows = (await query("select provider, status from public.ifund_provider_tokens order by provider")).rows;
  assert.deepEqual(rows, [{ provider: "notion", status: "active" }]);
});
