import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const campaign='33333333-3333-4333-8333-333333333333', draft='44444444-4444-4444-8444-444444444444';
const op='55555555-5555-4555-8555-555555555555', op2='66666666-6666-4666-8666-666666666666';
const sql=readFileSync(new URL('../supabase/migrations/pending/nexus_publish_claim_v2.sql',import.meta.url),'utf8');
test('pending v2 receipt claim runs on PostgreSQL: unique execution, exact review, grants and owner scope',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create table public.ifund_campaigns(id uuid primary key, owner_id uuid not null);
  create table public.ifund_editorial_agent_reviews(id uuid primary key,owner_id uuid not null,campaign_id uuid not null,finding_id text,review_status text,discussion jsonb);
  create table public.ifund_publish_receipts (
    id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
    provider text not null check(provider='facebook_pages'),operation_id uuid not null,campaign_id uuid references public.ifund_campaigns(id),
    target_id text not null,post_text text not null,post_link text,draft_id uuid,status text not null default 'pending',
    provider_post_id text,provider_error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(owner_id,operation_id));
  alter table public.ifund_publish_receipts enable row level security;
  revoke all on public.ifund_publish_receipts from public,anon,authenticated;
  grant all on public.ifund_publish_receipts,public.ifund_campaigns,public.ifund_editorial_agent_reviews to service_role;
  insert into auth.users values ('${owner}'),('${other}');
  insert into public.ifund_campaigns values ('${campaign}','${owner}');
  insert into public.ifund_editorial_agent_reviews values ('${draft}','${owner}','${campaign}','post_draft_facebook_pages_x','queued',
    jsonb_build_array(jsonb_build_object('kind','post_draft','provider','facebook_pages','campaign_id','${campaign}','text','Approved exact words','link',null)));
  `);
  await db.exec(sql);await db.exec(sql); // additive and repeatable
  const grants=await db.query("select has_function_privilege('authenticated','public.ifund_publish_claim_v2(uuid,uuid,text,uuid,text,text,text,uuid)','execute') as member,has_function_privilege('anon','public.ifund_publish_claim_v2(uuid,uuid,text,uuid,text,text,text,uuid)','execute') as guest,has_function_privilege('service_role','public.ifund_publish_claim_v2(uuid,uuid,text,uuid,text,text,text,uuid)','execute') as worker");
  assert.deepEqual(grants.rows[0],{member:false,guest:false,worker:true});
  await db.exec('set role service_role;');
  const claim=(operation=op,text='Approved exact words',who=owner,target='111',draftId=draft)=>db.query('select * from public.ifund_publish_claim_v2($1,$2,$3,$4,$5,$6,$7,$8)',[who,operation,'facebook_pages',campaign,target,text,null,draftId]);
  const first=(await claim()).rows[0];assert.equal(first.claimed_new,true);
  const repeated=(await claim()).rows[0];assert.equal(repeated.claimed_new,false);assert.equal(repeated.id,first.id);
  const second=(await claim(op2)).rows[0];assert.equal(second.claimed_new,false);assert.equal(second.operation_id,op);
  await assert.rejects(claim(op2,'Altered content'),/Draft payload/);
  await assert.rejects(claim(op2,'Approved exact words',other),/Campaign not found/);
  await assert.rejects(claim(op2,'Approved exact words',owner,'222'),/payload does not match/);
  await db.exec("update public.ifund_publish_receipts set status='failed' where operation_id='"+op+"'");
  const retry=(await claim(op2)).rows[0];assert.equal(retry.claimed_new,true);
  await db.exec("update public.ifund_publish_receipts set status='posted',provider_post_id='111_999' where operation_id='"+op2+"'");
  assert.equal((await claim(op2)).rows[0].claimed_new,false);
  assert.equal((await db.query('select count(*)::integer n from public.ifund_publish_receipts')).rows[0].n,2);
  await db.exec('reset role; set role authenticated');
  await assert.rejects(claim(),/permission denied/);
 } finally {await db.close();}
});
