import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../supabase/migrations/20261202000000_ifund_social_post_tags.sql", import.meta.url), "utf8");
const owner = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";

test("social post tags are derived server-side and filter the public feed", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
    create table auth.users(
      id uuid primary key, email_confirmed_at timestamptz,
      is_anonymous boolean default false);
    create table public.ifund_profiles(
      id uuid primary key, display_name text,
      public_profile_enabled boolean default true,
      account_status text default 'active',
      account_deletion_pending boolean default false,
      show_posts boolean default true);
    create table public.ifund_posts(
      id uuid primary key default gen_random_uuid(), author_id uuid references auth.users(id),
      body text, created_at timestamptz default now(), media_id uuid);
    create table public.ifund_member_media(
      id uuid primary key, content_type text,
      deletion_requested_at timestamptz, content_kind text);
    create table public.ifund_social_reports(post_id uuid, status text);
    create table public.ifund_social_post(
      id text primary key, content text, created_date timestamptz,
      created_at timestamptz default now(),
      author_name text, source_platform text, external_url text,
      media_url text, source_system text);
    create table public.ifund_social_archive_reports(archive_id text, status text);
    alter table public.ifund_posts enable row level security;
    create policy ifund_posts_public_read on public.ifund_posts
      for select to anon,authenticated using (true);
    create policy ifund_posts_insert on public.ifund_posts
      for insert to authenticated with check(author_id=auth.uid());
    grant usage on schema public to anon,authenticated;
    grant select on public.ifund_posts to anon,authenticated;
    grant insert(author_id,body) on public.ifund_posts to authenticated;
    grant insert(media_id) on public.ifund_posts to authenticated;
    insert into auth.users(id,email_confirmed_at) values
      ('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',now());
    insert into public.ifund_profiles(id,display_name)
      values ('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','Creator');
    insert into public.ifund_social_post(id,content,source_system)
      values ('arc1','Archived public update','base44_public_social_archive');
  `);
  await db.exec(migration);
  const query = async (sql, params = []) => (await db.query(sql, params)).rows;
  const who = async (id, role = "authenticated") => {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role " + role);
  };

  // Only one feed overload survives: the 4-arg replacement.
  assert.equal(Number((await query(
    "select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace " +
    "where n.nspname='public' and p.proname='ifund_public_social_feed'"))[0].n), 1);

  // Extraction: lowercased, deduped, sorted.
  const tagged = await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'Hello #IFund and #fundraiser, again #ifund!') returning tags",
    [owner]);
  assert.deepEqual(tagged[0].tags, ["fundraiser", "ifund"]);

  // Cap: the alphabetically-first 10 of 12 distinct tags.
  const capped = await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'#zebra #yak #xenon #wolf #viper #umbra #tiger #snake #robin #quail #puma #otter') returning tags",
    [owner]);
  assert.deepEqual(capped[0].tags,
    ["otter", "puma", "quail", "robin", "snake", "tiger", "umbra", "viper", "wolf", "xenon"]);

  // A 60-character tag is truncated to the 50-character rule.
  const longTag = await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,$2) returning tags",
    [owner, "#" + "a".repeat(60)]);
  assert.deepEqual(longTag[0].tags, ["a".repeat(50)]);

  // No hashtags means an empty tag list.
  const plain = await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'Just words') returning tags",
    [owner]);
  assert.deepEqual(plain[0].tags, []);

  // Editing the body recomputes the tags.
  const edited = await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'First #one') returning id",
    [owner]);
  const retagged = await query(
    "update public.ifund_posts set body='Now #two' where id=$1 returning tags", [edited[0].id]);
  assert.deepEqual(retagged[0].tags, ["two"]);

  // Backfill: a row whose tags were wiped is restored by the same statement
  // the migration runs for pre-existing posts.
  const helloId = (await query("select id from public.ifund_posts where body like '%Hello #IFund%'"))[0].id;
  await query("update public.ifund_posts set tags='{}' where id=$1", [helloId]);
  await query("update public.ifund_posts set tags = public.ifund_extract_post_tags(body) where tags = '{}'");
  assert.deepEqual((await query("select tags from public.ifund_posts where id=$1", [helloId]))[0].tags,
    ["fundraiser", "ifund"]);

  // Feed filtering: one #ifund post, one #other post, one untagged post,
  // plus the archive row from setup.
  const ifundPost = (await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'Loving #ifund') returning id",
    [owner]))[0].id;
  await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'About #other')",
    [owner]);
  await query(
    "insert into public.ifund_posts(id,author_id,body) values (gen_random_uuid(),$1,'Plain update')",
    [owner]);

  const filtered = await query("select id from public.ifund_public_social_feed(null,null,null,'ifund')");
  assert.deepEqual(filtered.map(row => row.id).sort(), ["post-" + helloId, "post-" + ifundPost].sort());

  // The filter input is lowercased, like stored tags.
  const filteredUpper = await query("select id from public.ifund_public_social_feed(null,null,null,'IFUND')");
  assert.deepEqual(filteredUpper.map(row => row.id).sort(), ["post-" + helloId, "post-" + ifundPost].sort());

  // No tag means the whole feed, archive row included; an unknown tag means none.
  const unfiltered = await query("select id from public.ifund_public_social_feed()");
  assert.equal(unfiltered.length, 9);
  assert.equal(unfiltered.filter(row => row.id.startsWith("archive-")).length, 1);
  assert.equal((await query("select id from public.ifund_public_social_feed(null,null,null,'missing')")).length, 0);

  // The browser insert grant is unchanged: author_id/body insert works and
  // derives tags, but a client may not supply tags directly. (Clients never
  // insert an id either — it is generated — so the insert omits it, as the
  // browser does.)
  await who(owner);
  const granted = await query(
    "insert into public.ifund_posts(author_id,body) values ($1,'Grant check #ifund') returning tags",
    [owner]);
  assert.deepEqual(granted[0].tags, ["ifund"]);
  await assert.rejects(
    query("insert into public.ifund_posts(author_id,body,tags) values ($1,'Sneaky','{forged}')", [owner]),
    /permission denied/);
});
