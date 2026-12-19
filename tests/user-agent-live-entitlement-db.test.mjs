// Real credential migrations in an isolated local PostgreSQL-compatible DB.
// The entitlement resolver is a controlled fixture, not a live account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

test('member credential rechecks scope and account; preserves draft and executive access', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, is_anonymous boolean, banned_until timestamptz, raw_app_meta_data jsonb);
      create table public.ifund_profiles(id uuid primary key, account_status text, account_deletion_pending boolean, eligible boolean);
      create function public.ifund_resolve_access() returns jsonb language plpgsql stable as $$
      begin
        if current_setting('request.jwt.claims')::jsonb <> current_setting('request.jwt.claim')::jsonb
           or current_setting('request.jwt.claim.sub') <> current_setting('request.jwt.claims')::jsonb->>'sub' then
          raise exception 'claim mismatch';
        end if;
        return (select jsonb_build_object('features', jsonb_build_object('auto_post', eligible or coalesce(current_setting('request.jwt.claims')::jsonb->'app_metadata'->>'role'='admin',false)))
          from public.ifund_profiles where id=current_setting('request.jwt.claim.sub')::uuid);
      end $$;
    `);
    for (const name of [
      '20261215010000_ifund_executive_agent_credentials.sql',
      '20261215210000_ifund_executive_agent_admin_no_expiry.sql',
      '20261218123000_ifund_user_agent_social_credentials.sql',
      '20261218190000_ifund_user_agent_live_entitlement.sql',
    ]) {
      const sql=readFileSync(new URL('../supabase/migrations/'+name, import.meta.url), 'utf8');
      // The first migration also defines an unrelated editorial draft RPC.
      await db.exec(sql.split('-- Executive-agent social draft:')[0]);
    }
    const uid='11111111-1111-4111-8111-111111111111';
    const hash='a'.repeat(64);
    await db.query("insert into auth.users values ($1,false,null,'{}')",[uid]);
    await db.query("insert into public.ifund_profiles values ($1,'active',false,true)",[uid]);
    await db.query(`insert into public.ifund_executive_credentials
      (agent_handle, subject_user_id, token_prefix, token_hash, scopes, expires_at, created_by, credential_kind, role)
      values ('nexus',$1,'MemberToken1',$2,array['social:post','social:draft','agent:executor'],now()+interval '1 day',$1,'user_agent','member'),
      ('hera',$1,'ExecToken001',$2,array['admin:access'],null,$1,'executive','admin')`,[uid,hash]);
    const authorize = async (scope,prefix='MemberToken1') => (await db.query(
      "select public.ifund_exec_credential_authorize($1,$2,$3,'/api/test','POST') as result",
      [prefix,hash,scope])).rows[0].result;
    const originalClaims='{"role":"service_role"}';
    await db.query("select set_config('request.jwt.claims',$1,false),set_config('request.jwt.claim',$1,false),set_config('request.jwt.claim.sub','',false)",[originalClaims]);
    assert.equal((await authorize('social:post')).allowed,true);
    const restored=(await db.query("select current_setting('request.jwt.claims') as claims,current_setting('request.jwt.claim') as legacy,current_setting('request.jwt.claim.sub') as sub")).rows[0];
    assert.deepEqual(restored,{claims:originalClaims,legacy:originalClaims,sub:''});
    await db.exec('update public.ifund_profiles set eligible=false');
    assert.equal((await authorize('social:post')).status,403);
    assert.deepEqual((await authorize('agent:executor')).scopes,['social:draft','agent:executor']);
    assert.equal((await authorize('social:draft')).allowed,true);
    await db.exec(`update auth.users set raw_app_meta_data='{"role":"admin"}'`);
    assert.equal((await authorize('social:post')).allowed,true);
    await db.exec(`update auth.users set raw_app_meta_data='{}'`);
    await db.exec("update public.ifund_profiles set account_status='suspended'");
    assert.equal((await authorize('social:draft')).status,403);
    assert.equal((await authorize('admin:access','ExecToken001')).allowed,true);
    await db.exec("update public.ifund_profiles set account_status='active'; update auth.users set banned_until=now()+interval '1 day'");
    assert.equal((await authorize('agent:executor')).status,403);
    assert.equal((await db.query("select count(*)::int as n from public.ifund_executive_credential_audit where status=403")).rows[0].n,3);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.ifund_exec_credential_authorize(text,text,text,text,text)','EXECUTE') as ok")).rows[0].ok,false);
  } finally { await db.close(); }
});
