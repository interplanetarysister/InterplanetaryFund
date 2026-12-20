import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('follow-up migration preserves existing rows and caps active self-hosted jobs per owner',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;
    create table ifund_video_generations(id serial primary key,owner_id uuid not null,provider text not null,state text not null,
      constraint ifund_video_generations_state_check check(state in ('awaiting_self_hosted','completed')));
    create table ifund_member_media(id serial primary key, provenance text not null default 'uploaded',
      constraint ifund_member_media_provenance_check check(provenance in ('uploaded','ifund-image')));
    insert into ifund_member_media(provenance) values('ifund-image');
    insert into ifund_video_generations(owner_id,provider,state) values
     ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','self-hosted','awaiting_self_hosted');`);
  await db.exec(await readFile(new URL('../supabase/migrations/20261220060000_ifund_media_generation_hardening.sql',import.meta.url),'utf8'));
  const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const add=(id,state,provider='self-hosted')=>db.query('insert into ifund_video_generations(owner_id,provider,state) values($1,$2,$3)',[id,provider,state]);
  await add(owner,'saving');
  await assert.rejects(add(owner,'running'),/two active video jobs/);
  await add(other,'running');
  await add(owner,'awaiting_concierge','executive-concierge');
  await db.exec("update ifund_video_generations set state='completed' where id=1");
  await add(owner,'provider_pending');
  await db.exec('insert into ifund_member_media default values');
  assert.deepEqual((await db.query('select provenance from ifund_member_media order by id')).rows,[{provenance:'ifund-image'},{provenance:'legacy-unknown'}]);
 }finally{await db.close()}
});
