// Campaign transmissions regression suite (2026-12-20): owner publish,
// executive campaign:update bound to owner, audited delegated admin,
// other-owner denial, audit-fail-closed, idempotent retry, public read,
// migration RLS/scope contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routeCampaignUpdates, validateCampaignUpdate } from '../worker/campaignUpdates.js';
import { executiveScopeForRoute, validateExecutiveScopes, validateUserAgentScopes } from '../worker/executiveCredentials.js';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const CAMPAIGN = '44444444-4444-4444-8444-444444444444';
const REQUEST = '55555555-5555-4555-8555-555555555555';
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
};
const origin = 'https://api.example.org';
const body = { title: 'Update', body: 'Hello supporters', client_request_id: REQUEST };

function fetcher({ campaignOwner = OWNER, auditOk = true, existing = [], authUser = OWNER, superAdmin = false } = {}) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, opts });
    if (u.includes('/auth/v1/user'))
      return authUser ? Response.json({ id: authUser }) : Response.json({}, { status: 401 });
    if (u.includes('ifund_current_user_is_verified_super_admin'))
      return Response.json(superAdmin);
    if (u.includes('ifund_campaigns?'))
      return Response.json([{ id: CAMPAIGN, owner_id: campaignOwner, status: 'active' }]);
    if (u.includes('ifund_platform_event'))
      return auditOk ? Response.json([{ id: JSON.parse(opts.body).id }]) : Response.json({}, { status: 500 });
    if (u.includes('ifund_campaign_updates?select') && (opts.method || 'GET') === 'GET')
      return Response.json(existing);
    if (u.includes('ifund_campaign_updates?select') && opts.method === 'POST') {
      const row = JSON.parse(opts.body);
      return Response.json([{ id: '66666666-6666-4666-8666-666666666666', created_at: '2026-12-20T00:00:00Z', ...row }]);
    }
    if (u.includes('ifund_campaign_updates'))
      return Response.json(existing);
    return Response.json([]);
  };
  fn.calls = calls;
  return fn;
}
const req = (payload, token = 'member-jwt') => new Request(
  origin + '/api/campaigns/' + CAMPAIGN + '/updates', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });

test('validation rejects bad fields and incomplete delegation', () => {
  assert.equal(validateCampaignUpdate({ title: '', body: 'x' }), null);
  assert.equal(validateCampaignUpdate({ title: 't', body: 'x', image_url: 'http://a.b/c.png' }), null);
  assert.equal(validateCampaignUpdate({ title: 't', body: 'x', delegated: true }), null);
  assert.equal(validateCampaignUpdate({ title: 't', body: 'x', owner_id: OWNER }), null);
  assert.ok(validateCampaignUpdate(body));
});

test('campaign:update scope: executive yes, user_agent never', () => {
  assert.deepEqual(validateExecutiveScopes(['campaign:update']), ['campaign:update']);
  assert.equal(validateUserAgentScopes(['campaign:update']), null);
  assert.equal(executiveScopeForRoute('POST', '/api/campaigns/' + CAMPAIGN + '/updates'), 'campaign:update');
  assert.equal(executiveScopeForRoute('GET', '/api/campaigns/' + CAMPAIGN + '/updates'), null);
});

test('owner publishes; other owner denied', async () => {
  const ok = await routeCampaignUpdates(req(body), env, fetcher());
  assert.equal(ok.status, 201);
  assert.equal((await ok.json()).update.source, 'owner');
  const denied = await routeCampaignUpdates(req(body), env, fetcher({ authUser: OTHER }));
  assert.equal(denied.status, 403);
});

test('executive publishes only own campaign', async () => {
  const principal = { uid: OWNER, exec: true, credentialKind: 'executive' };
  const ok = await routeCampaignUpdates(req(body, 'ifund_exec_x'), env, fetcher(), principal);
  assert.equal(ok.status, 201);
  assert.equal((await ok.json()).update.source, 'executive');
  const denied = await routeCampaignUpdates(req(body, 'ifund_exec_x'), env,
    fetcher({ campaignOwner: OTHER }), principal);
  assert.equal(denied.status, 403);
});

test('delegated admin: audit before insert, honest source; audit failure publishes nothing', async () => {
  const payload = { ...body, delegated: true, owner_id: OWNER, reason: 'Owner agent cannot sign in', request_id: REQUEST };
  const f = fetcher({ authUser: ADMIN, superAdmin: true });
  const ok = await routeCampaignUpdates(req(payload), env, f);
  assert.equal(ok.status, 201);
  const data = await ok.json();
  assert.equal(data.update.source, 'delegated_admin');
  assert.equal(data.audit_id, JSON.parse(f.calls.find(c => c.url.includes('ifund_platform_event')).opts.body).id);
  const auditAt = f.calls.findIndex((c) => c.url.includes('ifund_platform_event'));
  const insertAt = f.calls.findIndex((c) => c.url.includes('ifund_campaign_updates') && c.opts.method === 'POST');
  assert.ok(auditAt >= 0 && insertAt > auditAt, 'audit must precede insert');

  const f2 = fetcher({ authUser: ADMIN, superAdmin: true, auditOk: false });
  const failed = await routeCampaignUpdates(req(payload), env, f2);
  assert.equal(failed.status, 503);
  assert.equal(f2.calls.some((c) => c.url.includes('ifund_campaign_updates') && c.opts.method === 'POST'), false);

  const wrongOwner = await routeCampaignUpdates(
    req({ ...payload, owner_id: OTHER }), env, fetcher({ authUser: ADMIN, superAdmin: true }));
  assert.equal(wrongOwner.status, 422);
  const notAdmin = await routeCampaignUpdates(req(payload), env, fetcher({ authUser: OTHER }));
  assert.equal(notAdmin.status, 403);
});

test('idempotent retry returns existing update, no duplicate insert', async () => {
  const existing = [{
    id: '66666666-6666-4666-8666-666666666666', campaign_id: CAMPAIGN,
    author_user_id: OWNER, title: 'Update', body: 'Hello supporters',
    image_url: null, source: 'owner', created_at: '2026-12-20T00:00:00Z',
  }];
  const f = fetcher({ existing });
  const res = await routeCampaignUpdates(req(body), env, f);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).deduplicated, true);
  assert.equal(f.calls.some((c) => c.opts.method === 'POST' && c.url.includes('ifund_campaign_updates')), false);
});

test('public read lists updates for active campaign only', async () => {
  const existing = [{
    id: '66666666-6666-4666-8666-666666666666', campaign_id: CAMPAIGN,
    author_user_id: OWNER, title: 'Update', body: 'Hi', image_url: null,
    source: 'executive', created_at: '2026-12-20T00:00:00Z',
  }];
  const res = await routeCampaignUpdates(
    new Request(origin + '/api/campaigns/' + CAMPAIGN + '/updates'), env, fetcher({ existing }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.updates.length, 1);
  assert.equal(data.updates[0].author_user_id, undefined);
});

test('migration contract: RLS public-active read, no client writes, scope 11', () => {
  const sql = readFileSync(new URL(
    '../supabase/migrations/20261220060000_ifund_campaign_updates.sql', import.meta.url), 'utf8');
  assert.match(sql, /create table if not exists public\.ifund_campaign_updates/);
  assert.match(sql, /force row level security/);
  assert.match(sql, /grant select on table public\.ifund_campaign_updates to anon, authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)[^;]*to (anon|authenticated)/i);
  assert.match(sql, /c\.status = 'active'/);
  assert.match(sql, /cardinality\(scopes\) between 1 and 11/);
  assert.match(sql, /'campaign:update'/);
  assert.match(sql, /source in \('owner', 'executive', 'delegated_admin'\)/);
});
