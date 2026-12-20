// Executive-agent credential regression suite (2026-12-15).
// Covers: scope 403, expired/revoked/invalid 401, hash-only storage,
// forbidden-scope issuance rejection, rate limit 429, audit RPC contract,
// admin/payout unreachability, draft-only campaign writes, executor
// scope stacking, and the migration's allowlist/RLS constraints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import {
  EXECUTIVE_SCOPES,
  authorizeExecutive,
  executiveScopeForRoute,
  guardExecutiveToken,
  hashExecutiveToken,
  mintExecutiveToken,
  routeExecutiveCredentialAdmin,
  validateExecutiveScopes,
} from '../worker/executiveCredentials.js';
import { routeCampaignWrite } from '../worker/campaignWrites.js';
import { routeExecutiveExecutor } from '../worker/executiveAgentActions.js';

const HERA = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const CRED = '33333333-3333-4333-8333-333333333333';
const CAMPAIGN = '44444444-4444-4444-8444-444444444444';
const env = {
  MIGRATION_API_PREVIEW: 'enabled',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
};
const origin = 'https://api.example.org';

async function execRequest(path, { method = 'POST', body, token } = {}) {
  const minted = token || (await mintExecutiveToken()).token;
  return {
    token: minted,
    request: new Request(origin + path, {
      method,
      headers: {
        authorization: 'Bearer ' + minted,
        'content-type': 'application/json',
      },
      ...(body === undefined || method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
    }),
  };
}

// Simulated authorize RPC: mirrors the migration's verdict contract.
function authorizeFetcher(verdict, calls = []) {
  return async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('/rpc/ifund_exec_credential_authorize'))
      return Response.json(verdict);
    return Response.json([]);
  };
}
const allowed = (scopes) => ({
  allowed: true, status: 200, credential_id: CRED,
  subject_user_id: HERA, agent_handle: 'hera', scopes,
});

test('scope allowlist: admin:access yes, payout/financial/super_admin never', () => {
  assert.deepEqual([...EXECUTIVE_SCOPES].sort(), [
    'admin:access', 'agent:chat', 'agent:executor', 'campaign:create', 'campaign:draft', 'campaign:update',
    'media:generate', 'profile:avatar', 'social:draft', 'social:post',
    'story:generate',
  ]);
  for (const forbidden of ['admin', 'super_admin', 'payout:execute',
    'payments:charge', 'financial:withdraw', 'campaign:publish', '*', ''])
    assert.equal(validateExecutiveScopes([forbidden]), null, forbidden);
  assert.equal(validateExecutiveScopes([]), null);
  assert.equal(validateExecutiveScopes(['campaign:draft', 'campaign:draft']), null);
  assert.deepEqual(validateExecutiveScopes(['campaign:draft']), ['campaign:draft']);
});

test('tokens are hash-only: stored hash never equals or contains the plaintext', async () => {
  // Loop: the 43-char base64url secret may itself contain '_', so parsing
  // must use the anchored regex, never split('_') — split[3] is only the
  // fragment before the secret's first '_', which a hex hash can contain
  // by chance (~2% of mints), flaking this assertion.
  for (let i = 0; i < 25; i++) {
    const { token, prefix, tokenHash } = await mintExecutiveToken();
    const parsed = token.match(/^ifund_exec_([A-Za-z0-9]{12})_([A-Za-z0-9_-]{43})$/);
    assert.ok(parsed, token.slice(0, 11));
    assert.equal(parsed[1], prefix);
    assert.equal(parsed[2].length, 43);
    assert.match(tokenHash, /^[a-f0-9]{64}$/);
    assert.notEqual(tokenHash, token);
    assert.ok(!tokenHash.includes(parsed[2]));
    assert.equal(await hashExecutiveToken(token), tokenHash);
  }
});

test('missing scope is 403, expired/revoked/invalid is 401, rate limit is 429', async () => {
  for (const [status, expected] of [[403, 403], [401, 401], [429, 429]]) {
    const { request } = await execRequest('/api/campaigns', { body: {} });
    const verdict = await authorizeExecutive(request, env, 'campaign:create',
      authorizeFetcher({ allowed: false, status }));
    assert.equal(verdict.response.status, expected);
    assert.equal(verdict.principal, undefined);
  }
  const malformed = new Request(origin + '/api/campaigns', {
    method: 'POST', headers: { authorization: 'Bearer ifund_exec_short' },
  });
  const verdict = await authorizeExecutive(malformed, env, 'campaign:create',
    authorizeFetcher(allowed(['campaign:create'])));
  assert.equal(verdict.response.status, 401);
});

test('authorize sends only the hash and writes through the audit RPC', async () => {
  const { request, token } = await execRequest('/api/campaigns', { body: {} });
  const calls = [];
  const verdict = await authorizeExecutive(request, env, 'campaign:create',
    authorizeFetcher(allowed(['campaign:create']), calls));
  assert.equal(verdict.principal.uid, HERA);
  assert.equal(verdict.principal.exec, true);
  assert.equal(calls.length, 1);
  const sent = JSON.parse(calls[0].opts.body);
  assert.equal(sent.p_token_hash, await hashExecutiveToken(token));
  assert.ok(!JSON.stringify(sent).includes(token));
  assert.equal(sent.p_scope, 'campaign:create');
  assert.equal(sent.p_route, '/api/campaigns');
  assert.equal(sent.p_method, 'POST');
});

test('credential-issuance, payout, payment, and account routes are unreachable with an exec token', async () => {
  for (const [method, path] of [
    ['POST', '/api/admin/executive-credentials'],
    ['GET', '/api/admin/executive-credentials'],
    ['POST', '/api/payments/email-addon/start'],
    ['POST', '/api/publish'],
    ['GET', '/api/account/me'],
    ['POST', '/api/oauth/facebook/start'],
    ['DELETE', '/api/campaigns/' + CAMPAIGN],
    ['POST', '/api/ai/images/improve'],
    ['GET', '/api/agents/team/status'],
  ]) {
    assert.equal(executiveScopeForRoute(method, path), null, path);
    const { request } = await execRequest(path, { method, body: {} });
    const verdict = await guardExecutiveToken(request, env,
      authorizeFetcher(allowed([...EXECUTIVE_SCOPES])));
    assert.equal(verdict.response.status, 403, path);
  }
  // And through the real router, before any dispatch.
  const { request } = await execRequest('/api/publish', { body: {} });
  assert.equal((await worker.fetch(request, env)).status, 403);
});

test('route map covers exactly the Hera endpoint set', () => {
  assert.equal(executiveScopeForRoute('POST', '/api/campaigns'), 'campaign:create');
  assert.equal(executiveScopeForRoute('PATCH', '/api/campaigns/' + CAMPAIGN), 'campaign:draft');
  assert.equal(executiveScopeForRoute('GET', '/api/campaigns/mine'), 'campaign:draft');
  assert.equal(executiveScopeForRoute('POST', '/api/agents/story/drafts'), 'story:generate');
  assert.equal(executiveScopeForRoute('POST', '/api/ai/images/generate'), 'media:generate');
  assert.equal(executiveScopeForRoute('POST', '/api/publish/drafts'), 'social:draft');
  assert.equal(executiveScopeForRoute('POST', '/api/community/posts'), 'social:post');
  assert.equal(executiveScopeForRoute('PUT', '/api/profile/avatar'), 'profile:avatar');
  assert.equal(executiveScopeForRoute('POST', '/api/agents/team/question'), 'agent:chat');
  assert.equal(executiveScopeForRoute('POST', '/api/executive-agent/executor'), 'agent:executor');
});

test('issuance rejects forbidden scopes and non-super_admin callers', async () => {
  const fetcher = async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return Response.json({ id: ADMIN, app_metadata: { role: 'super_admin' } });
    if (target.includes('ifund_current_user_is_verified_super_admin'))
      return Response.json(true);
    return Response.json([]);
  };
  const issue = (body) => routeExecutiveCredentialAdmin(new Request(
    origin + '/api/admin/executive-credentials', {
      method: 'POST',
      headers: { authorization: 'Bearer member-jwt', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }), env, fetcher);
  assert.equal((await issue({
    agent_handle: 'hera', scopes: ['payout:execute'],
  })).status, 422);
  assert.equal((await issue({
    agent_handle: 'hera', scopes: ['campaign:draft', 'admin'],
  })).status, 422);
  assert.equal((await issue({
    agent_handle: 'hera', scopes: ['campaign:draft'], expires_in_days: 99999,
  })).status, 422);

  const notAdmin = async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: HERA });
    if (target.includes('ifund_current_user_is_verified_super_admin'))
      return Response.json(false);
    return Response.json([]);
  };
  const denied = await routeExecutiveCredentialAdmin(new Request(
    origin + '/api/admin/executive-credentials', {
      method: 'POST',
      headers: { authorization: 'Bearer member-jwt', 'content-type': 'application/json' },
      body: JSON.stringify({ agent_handle: 'hera', scopes: ['campaign:draft'] }),
    }), env, notAdmin);
  assert.equal(denied.status, 403);
});

test('issuance stores hash + prefix only and returns the token once', async () => {
  const inserts = [];
  const fetcher = async (url, opts) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return Response.json({ id: ADMIN, app_metadata: { role: 'super_admin' } });
    if (target.includes('ifund_current_user_is_verified_super_admin'))
      return Response.json(true);
    if (target.includes('ifund_profiles'))
      return Response.json([{ id: HERA, handle: 'hera' }]);
    if (target.includes('ifund_executive_credentials')) {
      const row = JSON.parse(opts.body);
      inserts.push(row);
      return Response.json([{ id: CRED, ...row, token_hash: undefined }]);
    }
    return Response.json([]);
  };
  const res = await routeExecutiveCredentialAdmin(new Request(
    origin + '/api/admin/executive-credentials', {
      method: 'POST',
      headers: { authorization: 'Bearer member-jwt', 'content-type': 'application/json' },
      body: JSON.stringify({
        agent_handle: 'hera',
        scopes: ['campaign:draft', 'campaign:create'],
        expires_in_days: 30,
        rate_limit_per_hour: 60,
      }),
    }), env, fetcher);
  assert.equal(res.status, 201);
  const payload = await res.json();
  assert.match(payload.token, /^ifund_exec_/);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].subject_user_id, HERA);
  assert.equal(inserts[0].created_by, ADMIN);
  assert.match(inserts[0].token_hash, /^[a-f0-9]{64}$/);
  assert.equal(inserts[0].token_hash, await hashExecutiveToken(payload.token));
  assert.ok(!JSON.stringify(inserts[0]).includes(payload.token));
});

test('exec campaign writes are draft-only and owner-forced', async () => {
  const principal = {
    uid: HERA, jwt: null, exec: true, credentialId: CRED,
    agentHandle: 'hera', scopes: ['campaign:create', 'campaign:draft'],
  };
  const calls = [];
  const fetcher = async (url, opts) => {
    calls.push({ url: String(url), opts });
    const body = JSON.parse(opts.body);
    return Response.json([{
      id: CAMPAIGN, owner_id: body.owner_id || HERA,
      status: body.status || 'draft', updated_at: '2026-12-15T00:00:00Z',
    }]);
  };
  const create = (body) => routeCampaignWrite(new Request(origin + '/api/campaigns', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), env, fetcher, principal);

  const draft = await create({ title: 'TEST draft', status: 'draft' });
  assert.equal(draft.status, 201);
  assert.equal(JSON.parse(calls[0].opts.body).owner_id, HERA);

  const publish = await create({
    title: 'TEST', summary: 'x', story: 'y'.repeat(50),
    goal_amount: 10, status: 'active',
  });
  assert.equal(publish.status, 403);

  const remove = await routeCampaignWrite(new Request(
    origin + '/api/campaigns/' + CAMPAIGN, { method: 'DELETE' }),
  env, fetcher, principal);
  assert.equal(remove.status, 403);
});

test('executor requires agent:executor plus the action scope', async () => {
  const base = {
    uid: HERA, jwt: null, exec: true, credentialId: CRED, agentHandle: 'hera',
  };
  const run = (principal, body) => routeExecutiveExecutor(new Request(
    origin + '/api/executive-agent/executor', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }), env, async () => Response.json([]), principal);
  // Executor scope alone cannot create campaigns.
  assert.equal((await run(
    { ...base, scopes: ['agent:executor'] },
    { action: 'campaign.create_draft', title: 'TEST' })).status, 403);
  // No financial/admin action exists.
  assert.equal((await run(
    { ...base, scopes: ['agent:executor', ...EXECUTIVE_SCOPES] },
    { action: 'payout.execute' })).status, 422);
});

test('migration enforces allowlist, forced RLS, and service-role-only access', () => {
  const sql = readFileSync(new URL(
    '../supabase/migrations/20261215010000_ifund_executive_agent_credentials.sql',
    import.meta.url), 'utf8');
  for (const scope of EXECUTIVE_SCOPES.filter(x => x !== 'admin:access' && x !== 'campaign:update'))
    assert.ok(sql.includes(`'${scope}'`), scope);
  assert.ok(!/'(admin|super_admin|payout:[a-z]+|payments:[a-z]+)'/.test(
    sql.split('create table if not exists public.ifund_executive_credentials')[1]
      .split(');')[0]));
  assert.match(sql, /force row level security/g);
  assert.equal((sql.match(/force row level security/g) || []).length, 2);
  assert.match(sql, /revoke all privileges on table public\.ifund_executive_credentials\s+from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.ifund_exec_credential_authorize\(text, text, text, text, text\)\s+from public, anon, authenticated/);
  assert.match(sql, /token_hash text not null check \(token_hash ~ '\^\[a-f0-9\]\{64\}\$'\)/);
  assert.ok(!/token_plaintext|plaintext_token/.test(sql));
  // Audit + rate limit live in the authorize RPC.
  assert.match(sql, /insert into public\.ifund_executive_credential_audit/);
  assert.match(sql, /rate_limit_per_hour/);
  assert.match(sql, /revoked_at is not null or v_cred\.expires_at <= now\(\)/);
});

test('admin directive: role admin, no expiration by default, executive routes mapped', async () => {
  assert.equal(executiveScopeForRoute('GET', '/api/executive/status'), 'admin:access');
  assert.equal(executiveScopeForRoute('POST', '/api/admin/executive-credentials'), null);
  const sql = readFileSync(new URL(
    '../supabase/migrations/20261215210000_ifund_executive_agent_admin_no_expiry.sql',
    import.meta.url), 'utf8');
  assert.match(sql, /role text not null default 'admin'/);
  assert.match(sql, /alter column expires_at drop not null/);
  assert.match(sql, /'admin:access'/);
  assert.ok(!/payout:[a-z]+|super_admin'/.test(sql.split('scopes <@')[1].split(']')[0]));
  assert.match(sql, /expires_at is not null and v_cred\.expires_at <= now\(\)/);
});
