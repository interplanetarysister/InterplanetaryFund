import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261201170000_ifund_sound_clips.sql",
    import.meta.url,
  ),
  "utf8",
);

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEDIA = "33333333-3333-4333-8333-333333333333";
const VIDEO = "44444444-4444-4444-8444-444444444444";

async function freshDb() {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create role service_role;",
  );
  // Minimal stubs for the tables the migration references.
  await db.exec("create schema auth; create table auth.users (id uuid primary key);");
  await db.exec("create table public.ifund_member_media (id uuid primary key);");
  await db.exec(migration);
  await db.query("insert into auth.users (id) values ($1)", [OWNER]);
  await db.query("insert into public.ifund_member_media (id) values ($1), ($2)", [MEDIA, VIDEO]);
  return db;
}

test("sound clips: table, constraints, one clip per media file", async () => {
  const db = await freshDb();
  try {
    const clip = (await db.query(
      "insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'My voice', 'upload', 'voice') returning id, shared, duration_seconds",
      [OWNER, MEDIA],
    )).rows[0];
    assert.equal(clip.shared, false);
    assert.equal(clip.duration_seconds, null);
    await assert.rejects(
      db.query("insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'Again', 'upload', 'music')", [OWNER, MEDIA]),
      /duplicate key|unique/i,
    );
    await assert.rejects(
      db.query("insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'Bad', 'stream', 'voice')", [OWNER, VIDEO]),
      /check constraint/i,
    );
    await assert.rejects(
      db.query("insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'Bad', 'upload', 'bass')", [OWNER, VIDEO]),
      /check constraint/i,
    );
    await assert.rejects(
      db.query("insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer, duration_seconds) values ($1, $2, 'Bad', 'upload', 'voice', -1)", [OWNER, VIDEO]),
      /check constraint/i,
    );
    const rls = (await db.query(
      "select relname from pg_class where relname in ('ifund_sound_clips', 'ifund_video_soundtracks') and relrowsecurity",
    )).rows;
    assert.equal(rls.length, 2);
  } finally {
    await db.close();
  }
});

test("video soundtracks: gain range, cascade on media and clip delete", async () => {
  const db = await freshDb();
  try {
    const clipId = (await db.query(
      "insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'My voice', 'generated', 'voice') returning id",
      [OWNER, MEDIA],
    )).rows[0].id;
    const track = (await db.query(
      "insert into public.ifund_video_soundtracks (video_media_id, clip_id, owner_id) values ($1, $2, $3) returning gain",
      [VIDEO, clipId, OWNER],
    )).rows[0];
    assert.equal(Number(track.gain), 0.8);
    await assert.rejects(
      db.query("insert into public.ifund_video_soundtracks (video_media_id, clip_id, owner_id, gain) values ($1, $2, $3, 1.5)", [VIDEO, clipId, OWNER]),
      /check constraint|duplicate key/i,
    );
    // Deleting the clip removes its soundtrack rows.
    await db.query("delete from public.ifund_sound_clips where id = $1", [clipId]);
    const remaining = (await db.query("select count(*)::int as n from public.ifund_video_soundtracks")).rows[0];
    assert.equal(remaining.n, 0);
    // Deleting the media file removes its clip rows.
    const clip2 = (await db.query(
      "insert into public.ifund_sound_clips (owner_id, media_id, title, source, layer) values ($1, $2, 'Again', 'upload', 'music') returning id",
      [OWNER, MEDIA],
    )).rows[0].id;
    assert.ok(clip2);
    await db.query("delete from public.ifund_member_media where id = $1", [MEDIA]);
    const clipsLeft = (await db.query("select count(*)::int as n from public.ifund_sound_clips")).rows[0];
    assert.equal(clipsLeft.n, 0);
  } finally {
    await db.close();
  }
});
