import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("service-only clip deletion preserves attached tracks and underlying media",async()=>{
  const db = new PGlite();
  const owner="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const other="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const clip="cccccccc-cccc-cccc-cccc-cccccccccccc";
  const media="dddddddd-dddd-dddd-dddd-dddddddddddd";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table ifund_member_media(id uuid primary key);
      create table ifund_sound_clips(id uuid primary key,owner_id uuid,media_id uuid
        references ifund_member_media(id) on delete cascade);
      create table ifund_video_soundtracks(video_media_id uuid primary key,
        clip_id uuid not null references ifund_sound_clips(id) on delete cascade);
      grant select,update,delete on ifund_sound_clips to service_role;
      grant select on ifund_video_soundtracks to service_role;
      insert into ifund_member_media values('${media}');
      insert into ifund_sound_clips values('${clip}','${owner}','${media}');
      insert into ifund_video_soundtracks values('${media}','${clip}');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261220070000_ifund_safe_clip_delete.sql",import.meta.url),"utf8"));
    const signature="public.ifund_delete_unattached_sound_clip(uuid,uuid)";
    for(const role of ["anon","authenticated","service_role"]) {
      const {rows}=await db.query("select has_function_privilege($1,$2,'execute') as allowed",[role,signature]);
      assert.equal(rows[0].allowed,role==="service_role");
    }
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select ifund_delete_unattached_sound_clip($1,$2)",[owner,clip]),/permission denied/);
    await db.exec("reset role; set role service_role");
    const call=async actor=>(await db.query("select ifund_delete_unattached_sound_clip($1,$2) as receipt",[actor,clip])).rows[0].receipt;
    assert.deepEqual(await call(other),{status:"not_found"});
    assert.deepEqual(await call(owner),{status:"attached"});
    await db.exec("reset role; delete from ifund_video_soundtracks; set role service_role");
    assert.deepEqual(await call(owner),{status:"deleted",owner_id:owner,clip_id:clip});
    assert.deepEqual(await call(owner),{status:"not_found"});
    await db.exec("reset role");
    assert.equal((await db.query("select count(*)::int as n from ifund_member_media")).rows[0].n,1);
  }finally{await db.close();}
});
