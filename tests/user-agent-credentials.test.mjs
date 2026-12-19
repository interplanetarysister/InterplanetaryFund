// User-issued agent social-post credentials (2026-12-18): restricted
// scopes, subscriber gate for social:post, author/owner forced to the
// issuing user, non-admin principal, revoke ownership, migration contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  USER_AGENT_SCOPES, PLATFORM_AGENTS, validateUserAgentScopes,
  authorizeExecutive, mintExecutiveToken, routeUserAgentCredentials,
  executiveScopeForRoute,
} from '../worker/executiveCredentials.js';

const USER = '55555555-5555-4555-8555-555555555555';
const OTHER = '66666666-6666-4666-8666-666666666666';
const CRED = '77777777-7777-4777-8777-777777777777';
const env = {
  MIGRATION_API_PREVIEW: 'enabled',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
};
const origin = 'https://api.example.org';

test('user-agent scopes are restricted; admin/payout/media never', () => {
  assert.deepEqual([...USER_AGENT_SCOPES], ['social:post', 'social:draft', 'agent:executor']);
  for (const bad of ['admin:access', 'payout:execute', 'media:generate',
    'campaign:create', 'profile:avatar', 'agent:chat', '*'])
    assert.equal(validateUserAgentScopes([bad]), null, bad);
  assert.equal(validateUserAgentScopes([]), null);
  assert.ok(PLATFORM_AGENTS.includes('nexus'));
});

// Fetcher simulating Auth + entitlement + PostgREST service calls.
function makeFetcher({ eligible = true, calls = [], listRows = [] } = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, opts });
    if (u.includes('/auth/v1/user'))
      return Response.json({ id: USER, app_metadata: {} });
    if (u.includes('/rpc/ifund_resolve_access'))
      return Response.json({ features: { auto_post: eligible } });
    if (u.includes('/rest/v1/ifund_executive_credentials')) {
      if (opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        return Response.json([{ id: CRED, ...body, token_hash: undefined }]);
      }
      if (opts.method === 'PATCH')
        return Response.json(u.includes('subject_user_id=eq.' + USER)
          ? [{ id: CRED, revoked_at: '2026-12-18T00:00:00Z' }] : []);
      return Response.json(listRows);
    }
    return Response.json([]);
  };
}
const memberReq = (path, { method = 'POST', body } = {}) => new Request(origin + path, {
  method,
  headers: { authorization: 'Bearer member-jwt', 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('subscriber issuance: subject=creator=user, role member, token once', async () => {
  const calls = [];
  const res = await routeUserAgentCredentials(
    memberReq('/api/agent-credentials', { body: {} }), env, makeFetcher({ calls }));
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.match(data.token, /^ifund_exec_/);
  const insert = calls.find((c) => c.opts.method === 'POST' &&
    c.url.includes('ifund_executive_credentials'));
  const row = JSON.parse(insert.opts.body);
  assert.equal(row.subject_user_id, USER);
  assert.equal(row.created_by, USER);
  assert.equal(row.credential_kind, 'user_agent');
  assert.equal(row.role, 'member');
  assert.equal(row.agent_handle, 'nexus');
  assert.deepEqual(row.scopes, ['social:post', 'social:draft', 'agent:executor']);
  assert.ok(row.expires_at > new Date().toISOString());
  assert.match(row.token_hash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(row).includes(data.token));
});

test('free user: default draft-only; explicit social:post fails closed 403', async () => {
  const calls = [];
  const res = await routeUserAgentCredentials(
    memberReq('/api/agent-credentials', { body: {} }), env,
    makeFetcher({ eligible: false, calls }));
  assert.equal(res.status, 201);
  const row = JSON.parse(calls.find((c) => c.opts.method === 'POST' &&
    c.url.includes('ifund_executive_credentials')).opts.body);
  assert.deepEqual(row.scopes, ['social:draft', 'agent:executor']);

  const denied = await routeUserAgentCredentials(
    memberReq('/api/agent-credentials', { body: { scopes: ['social:post'] } }),
    env, makeFetcher({ eligible: false }));
  assert.equal(denied.status, 403);
});

test('forbidden scope, bad agent, long expiry rejected before insert', async () => {
  for (const body of [{ scopes: ['admin:access'] }, { agent_handle: 'hera' },
    { expires_in_days: 365 }, { rate_limit_per_hour: 1000 },
    { subject_user_id: OTHER }]) {
    const calls = [];
    const res = await routeUserAgentCredentials(
      memberReq('/api/agent-credentials', { body }), env, makeFetcher({ calls }));
    assert.equal(res.status, 422, JSON.stringify(body));
    assert.ok(!calls.some((c) => c.opts.method === 'POST' &&
      c.url.includes('ifund_executive_credentials')));
  }
});

test('unauthenticated 401; agent token cannot manage credentials 403', async () => {
  const noAuth = await routeUserAgentCredentials(
    new Request(origin + '/api/agent-credentials'), env,
    async () => Response.json({}, { status: 401 }));
  assert.equal(noAuth.status, 401);
  const { token } = await mintExecutiveToken();
  const agentReq = new Request(origin + '/api/agent-credentials', {
    headers: { authorization: 'Bearer ' + token },
  });
  const res = await routeUserAgentCredentials(agentReq, env, makeFetcher());
  assert.equal(res.status, 403);
  // Route guard: credential management is unmapped for agent tokens.
  assert.equal(executiveScopeForRoute('GET', '/api/agent-credentials'), null);
  assert.equal(executiveScopeForRoute('POST', '/api/community/posts'), 'social:post');
});

test('list is owner-scoped; revoke is owner-scoped', async () => {
  const calls = [];
  const res = await routeUserAgentCredentials(
    memberReq('/api/agent-credentials', { method: 'GET' }), env,
    makeFetcher({ calls, listRows: [{ id: CRED }] }));
  assert.equal(res.status, 200);
  const listCall = calls.find((c) => c.url.includes('ifund_executive_credentials'));
  assert.ok(listCall.url.includes('subject_user_id=eq.' + USER));
  assert.ok(listCall.url.includes('credential_kind=eq.user_agent'));

  const revokeCalls = [];
  const revoked = await routeUserAgentCredentials(
    memberReq(`/api/agent-credentials/${CRED}/revoke`, { body: {} }), env,
    makeFetcher({ calls: revokeCalls }));
  assert.equal(revoked.status, 200);
  const patch = revokeCalls.find((c) => c.opts.method === 'PATCH');
  assert.ok(patch.url.includes('subject_user_id=eq.' + USER));
});

test('authorized user_agent principal is member, never admin', async () => {
  const { token } = await mintExecutiveToken();
  const request = new Request(origin + '/api/community/posts', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: '{}',
  });
  const verdict = await authorizeExecutive(request, env, 'social:post', async () =>
    Response.json({
      allowed: true, status: 200, credential_id: CRED,
      subject_user_id: USER, agent_handle: 'nexus',
      credential_kind: 'user_agent', role: 'member',
      scopes: ['social:post'],
    }));
  assert.equal(verdict.principal.uid, USER);
  assert.equal(verdict.principal.role, null);
  assert.equal(verdict.principal.userAgent, true);
});

test('migration enforces two-kind contract', () => {
  const sql = readFileSync(new URL(
    '../supabase/migrations/20261218123000_ifund_user_agent_social_credentials.sql',
    import.meta.url), 'utf8');
  assert.match(sql, /credential_kind = 'user_agent'/);
  assert.match(sql, /role = 'member'/);
  assert.match(sql, /created_by = subject_user_id/);
  assert.match(sql, /scopes <@ array\['social:post', 'social:draft', 'agent:executor'\]/);
  assert.ok(!/user_agent[\s\S]{0,400}admin:access/.test(sql.split('create or replace function')[0]));
});
