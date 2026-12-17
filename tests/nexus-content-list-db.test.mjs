import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const g = "33333333-3333-4333-8333-333333333333";
const campaign = "44444444-4444-4444-8444-444444444444";
const q1 = "55555555-5555-4555-8555-555555555555";
const q2 = "66666666-6666-4666-8666-666666666666";
const q3 = "77777777-7777-4777-8777-777777777777";
const q4 = "88888888-8888-4888-8888-888888888888";
const migrations = await Promise.all([
  "20261217120000_nexus_agent_content_list.sql",
  "20261217130000_nexus_agent_content_list_status_mapping_fix.sql",
  "20261217140000_nexus_agent_content_list_receipt_boundary.sql",
].map(name => readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8")));

test("M7 database inventory executes on PostgreSQL with synthetic isolation and receipt fixtures", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
      create function public.ifund_current_account_is_active() returns boolean language sql stable as
      $$ select nullif(current_setting('test.active',true),'')::boolean $$;
      create table public.ifund_agent_content_draft (
        id text primary key, owner_user_id text, kind text, status text, payload jsonb, result_id text,
        created_at timestamptz default now(), updated_at timestamptz default now()
      );
      create table public.ifund_editorial_agent_reviews (
        id uuid primary key, owner_id uuid, campaign_id uuid, finding_id text, task_title text,
        review_status text, updated_at timestamptz default now()
      );
      create table public.ifund_publish_receipts (
        id uuid primary key default gen_random_uuid(), owner_id uuid, draft_id uuid,
        campaign_id uuid, provider text, status text, provider_post_id text, updated_at timestamptz default now()
      );
      alter table public.ifund_agent_content_draft enable row level security;
      alter table public.ifund_editorial_agent_reviews enable row level security;
      alter table public.ifund_publish_receipts enable row level security;
      insert into public.ifund_agent_content_draft(id,owner_user_id,kind,status,payload,result_id,updated_at) values
        ('a-draft','${a}','campaign_changes','draft','{"title":"A draft","goal_case_id":"${g}","approval_status":"approved","publication_status":"posted","external_url":"https://fake.example/post","posted_at":"2026-12-16T00:00:00Z"}','fake','2026-12-16'),
        ('b-draft','${b}','campaign_changes','draft','{"title":"B secret"}',null,'2026-12-17'),
        ('a-applied','${a}','external_post','applied','{"publication_status":"posted","external_url":"https://fake.example/post","posted_at":"2026-12-17T00:00:00Z"}','internal-result','2026-12-18'),
        ('a-failed','${a}','external_post','failed','{"publication_status":"posted","external_url":"javascript:alert(1)","posted_at":"2026-12-17T00:00:00Z"}','fake','2026-12-14'),
        ('a-cancelled','${a}','social_post','cancelled','{}',null,'2026-12-13');
      insert into public.ifund_editorial_agent_reviews(id,owner_id,campaign_id,finding_id,task_title,review_status,updated_at) values
        ('${q1}','${a}','${campaign}','post_draft_facebook_pages_real','Actual social draft','acknowledged','2026-12-15'),
        ('${q2}','${a}','${campaign}','post_draft_facebook_pages_lookalike','No matching receipt','queued','2026-12-15'),
        ('${q3}','${b}','${campaign}','post_draft_facebook_pages_other','Other owner','acknowledged','2026-12-15'),
        ('${q4}','${a}','${campaign}','post_draft_facebook_pages_fake','Bad provider id','acknowledged','2026-12-15');
      insert into public.ifund_publish_receipts(owner_id,draft_id,campaign_id,provider,status,provider_post_id,updated_at) values
        ('${a}','${q1}','${campaign}','facebook_pages','posted','123_456','2026-12-17'),
        ('${a}','${q1}','${campaign}','facebook_pages','failed',null,'2026-12-18'),
        ('${b}','${q2}','${campaign}','facebook_pages','posted','999_999','2026-12-17'),
        ('${a}','${q2}','${g}','facebook_pages','posted','999_888','2026-12-17'),
        ('${b}','${q3}','${campaign}','facebook_pages','posted','111_222','2026-12-17'),
        ('${a}','${q4}','${campaign}','facebook_pages','posted','https://bad.example','2026-12-17');
    `);
    for (const migration of migrations) await db.exec(migration);
    await db.exec("set role anon");
    await assert.rejects(db.query("select public.ifund_agent_content_list()"), /permission denied/);
    await db.exec("reset role; set role authenticated");
    async function identity(uid, active = "true", anonymous = false) {
      await db.query("select set_config('request.jwt.claim.sub',$1,false), set_config('test.active',$2,false), set_config('request.jwt.claims',$3,false)", [uid, active, JSON.stringify({ is_anonymous: anonymous })]);
    }
    await identity(a);
    const list = async (goal = null, status = null, kind = null, limit = 100) =>
      (await db.query("select public.ifund_agent_content_list($1,$2,$3,$4) as items", [goal, status, kind, limit])).rows[0].items;
    const rows = await list();
    assert.equal(rows.length, 6);
    assert.ok(!rows.some(row => row.id === "a-applied" || row.id === "b-draft" || row.id === "editorial:" + q3));
    const draft = rows.find(row => row.id === "a-draft");
    assert.equal(draft.status, "draft");
    assert.equal(draft.external_url, null);
    assert.equal(draft.posted_at, null);
    assert.equal(rows.find(row => row.id === "a-failed").external_url, null);
    assert.equal(rows.find(row => row.id === "a-cancelled").status, "archived");
    const posted = await list(null, "posted");
    assert.equal(posted.length, 1);
    assert.equal(posted[0].id, "editorial:" + q1);
    assert.equal(posted[0].external_url, "https://www.facebook.com/123/posts/456");
    assert.equal(posted[0].posted_at, "2026-12-17T00:00:00+00:00");
    assert.equal(posted[0].receipt_url, null);
    assert.equal(rows.find(row => row.id === "editorial:" + q2).status, "draft");
    assert.equal(rows.find(row => row.id === "editorial:" + q4).status, "draft");
    assert.deepEqual(await list(null, "scheduled"), []);
    assert.deepEqual(await list(null, "approved"), []);
    assert.deepEqual((await list(g)).map(row => row.id), ["a-draft"]);
    assert.deepEqual((await list(null, "draft", "social_post", 1)).map(row => row.id), ["editorial:" + q2]);
    assert.equal((await list(null, null, null, 1))[0].id, "editorial:" + q1);
    await assert.rejects(list(null, null, null, 101), /Invalid content filters/);
    await assert.rejects(db.query("select * from public.ifund_publish_receipts"), /permission denied/);
    await identity(b);
    assert.deepEqual((await list()).map(row => row.id).sort(), ["b-draft", "editorial:" + q3].sort());
    await identity(a, "false");
    await assert.rejects(list(), /Active member required/);
    await identity(a, "");
    await assert.rejects(list(), /Active member required/);
    await identity(a, "true", true);
    await assert.rejects(list(), /Authentication required/);
    await identity("");
    await assert.rejects(list(), /Authentication required/);
  } finally {
    await db.close();
  }
});
