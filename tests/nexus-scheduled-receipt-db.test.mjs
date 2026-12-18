import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const job='33333333-3333-4333-8333-333333333333', op='44444444-4444-4444-8444-444444444444';
const sql=readFileSync(new URL('../supabase/migrations/pending/nexus_scheduled_receipt_reconciliation.sql',import.meta.url),'utf8');
const original=readFileSync(new URL('../supabase/migrations/20261217121000_ifund_scheduled_receipt_boundary.sql',import.meta.url),'utf8');
test('scheduled completion uses service-owned receipt, not supplied claims; pending stays unresolved',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function public.ifund_current_account_is_active() returns boolean language sql stable as $$select current_setting('test.active',true)='yes'$$;
  create table public.ifund_scheduled_posts(id uuid primary key,owner_id uuid,campaign_id uuid,provider text,target_id text,text text,link text,status text,operation_id text,provider_post_id text,post_url text,last_error text,updated_at timestamptz);
  create table public.ifund_publish_receipts(owner_id uuid,operation_id uuid,provider text,campaign_id uuid,target_id text,post_text text,post_link text,draft_id uuid,status text,provider_post_id text);
  alter table public.ifund_scheduled_posts enable row level security;
  alter table public.ifund_publish_receipts enable row level security;
  revoke all on public.ifund_scheduled_posts,public.ifund_publish_receipts from public,anon,authenticated;
  insert into public.ifund_scheduled_posts(id,owner_id,provider,target_id,text,status,operation_id) values ('${job}','${owner}','facebook_pages','111','approved','posting','${op}');
  `);
  await db.exec(original);
  await db.exec(sql);await db.exec(sql);
  const c=(status='posted')=>db.query('select public.ifund_complete_scheduled_post($1,$2,$3,$4,$5) ok',[job,status,'999_999','https://example.org/fake','secret-canary']);
  const who=async(id=owner,active='yes')=>{await db.exec("set role authenticated; set request.jwt.claim.sub='"+id+"'; set test.active='"+active+"'");};
  await who();assert.equal((await c()).rows[0].ok,false);
  await db.exec('reset role;');await db.exec(`insert into public.ifund_publish_receipts values ('${owner}','${op}','facebook_pages',null,'111','approved',null,null,'pending',null)`);
  await who();for(const status of ['posted','failed','queued'])assert.equal((await c(status)).rows[0].ok,false);
  await db.exec("reset role; update public.ifund_publish_receipts set status='posted',provider_post_id='222_123'");
  await who();assert.equal((await c()).rows[0].ok,false);
  await db.exec("reset role; update public.ifund_publish_receipts set provider_post_id='111_123',post_text='changed'");
  await who();assert.equal((await c()).rows[0].ok,false);
  await db.exec("reset role; update public.ifund_publish_receipts set post_text='approved'");
  await who(other);assert.equal((await c()).rows[0].ok,false);
  await who(owner,'no');await assert.rejects(c(),/Active account/);
  await who();assert.equal((await c('queued')).rows[0].ok,false);
  assert.equal((await c()).rows[0].ok,true);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select status,provider_post_id,post_url,last_error from public.ifund_scheduled_posts')).rows[0],
    {status:'posted',provider_post_id:'111_123',post_url:'https://www.facebook.com/111/posts/123',last_error:null});
  await db.exec("update public.ifund_scheduled_posts set status='posting'; update public.ifund_publish_receipts set status='failed'");
  await who();assert.equal((await c('queued')).rows[0].ok,false);assert.equal((await c('failed')).rows[0].ok,true);
  await db.exec('reset role; set role anon');await assert.rejects(c(),/permission denied/);
 } finally {await db.close();}
});
