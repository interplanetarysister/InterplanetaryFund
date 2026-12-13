import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../supabase/migrations/20261202010000_ifund_onboarding_marker.sql", import.meta.url), "utf8");
const owner = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";

test("onboarding marker migration adds a permissioned own-row onboarding_seen_at column", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
    create table public.ifund_profiles(
      id uuid primary key, handle text, display_name text,
      comm_prefs jsonb default '{}'::jsonb);
    alter table public.ifund_profiles enable row level security;
    create policy ifund_profiles_select_own on public.ifund_profiles
      for select to authenticated using (id = auth.uid());
    create policy ifund_profiles_update_own on public.ifund_profiles
      for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
    grant usage on schema public to anon,authenticated;
    grant select on public.ifund_profiles to anon,authenticated;
    grant update (handle, display_name, comm_prefs) on public.ifund_profiles to authenticated;
    insert into auth.users(id,email_confirmed_at) values
      ('${owner}',now()), ('${other}',now());
    insert into public.ifund_profiles(id,handle) values
      ('${owner}','owner'), ('${other}','other');
  `);
  // The migration must be idempotent: a re-run after a partial apply
  // (for example a deploy retry) must not fail on the existing column.
  await db.exec(migration);
  await db.exec(migration);

  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  const who = async (id, role = "authenticated") => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role " + role);
  };

  const columns = await query(
    "select column_name, data_type, is_nullable from information_schema.columns where table_schema='public' and table_name='ifund_profiles' and column_name='onboarding_seen_at'",
  );
  assert.equal(columns.length, 1);
  assert.equal(columns[0].data_type, "timestamp with time zone");
  assert.equal(columns[0].is_nullable, "YES");

  const grants = await query(
    "select grantee from information_schema.column_privileges where table_schema='public' and table_name='ifund_profiles' and column_name='onboarding_seen_at' and privilege_type='UPDATE'",
  );
  const grantees = grants.map((row) => row.grantee);
  // authenticated is the only role the migration grants; the table owner
  // (postgres in PGlite) always appears as an implicit grantee. anon and
  // PUBLIC must never hold the column.
  assert.ok(grantees.includes("authenticated"));
  assert.ok(!grantees.includes("anon"));
  assert.ok(!grantees.includes("PUBLIC"));

  // The marker starts unset: a fresh verified account is a first run.
  await who(owner);
  assert.equal((await query("select onboarding_seen_at from public.ifund_profiles where id=$1", [owner]))[0].onboarding_seen_at, null);

  // Own-row update works, and the marker is then set.
  await query("update public.ifund_profiles set onboarding_seen_at = now() where id=$1", [owner]);
  assert.notEqual((await query("select onboarding_seen_at from public.ifund_profiles where id=$1", [owner]))[0].onboarding_seen_at, null);

  // Another member cannot set the owner's marker: RLS hides the row.
  await who(other);
  await query("update public.ifund_profiles set onboarding_seen_at = now() where id=$1", [owner]);
  await who(owner);
  assert.equal((await query("select count(*)::int n from public.ifund_profiles where id=$1 and onboarding_seen_at is not null", [other]))[0].n, 0);

  // Anonymous cannot write the marker at all: either the missing column
  // grant rejects the update or RLS hides the row. Either way the marker
  // must stay unset.
  await who(other, "anon");
  try {
    await query("update public.ifund_profiles set onboarding_seen_at = now() where id=$1", [other]);
  } catch {
    // Permission denied is a safe outcome.
  }
  await db.exec("reset role");
  assert.equal((await query("select count(*)::int n from public.ifund_profiles where id=$1 and onboarding_seen_at is not null", [other]))[0].n, 0);
});
