// Admin agent-training trigger (2026-12-17): super_admin-only, reuses
// the existing ifund-training-research /run route, audit-logged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  routeAdminTraining, trainingWeekKey, validateTrainingRun,
  TRAINING_RESEARCH_ORIGIN,
} from '../worker/adminTraining.js';
import { executiveScopeForRoute } from '../worker/executiveCredentials.js';

const ADMIN = '22222222-2222-4222-8222-222222222222';
const REQ = '55555555-5555-4555-8555-555555555555';
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
};

function makeFetcher({ superAdmin = true, trainingOk = true, calls = [] } = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, opts });
    if (u.includes('/auth/v1/user')) {
      const auth = opts.headers?.Authorization || opts.headers?.authorization || '';
      if (auth.includes('invalid')) return Response.json({}, { status: 401 });
      return Response.json({ id: ADMIN, app_metadata: {} });
    }
    if (u.includes('/rpc/ifund_current_user_is_verified_super_admin'))
      return Response.json(superAdmin);
    if (u === TRAINING_RESEARCH_ORIGIN + '/run') {
      if (!trainingOk) return Response.json({ error: 'unauthorized' }, { status: 401 });
      const body = JSON.parse(opts.body);
      return Response.json({
        ok: true, week_key: body.week_key, attempted: 3,
        agents: ['nexus', 'story', 'orbit'], settled: ['fulfilled'],
      });
    }
    if (u.includes('/rest/v1/ifund_platform_event'))
      return Response.json([{ id: JSON.parse(opts.body).id }]);
    return Response.json({}, { status: 404 });
  };
}

const req = ({ token = 'super-token', body = { request_id: REQ, command: '/train' } } = {}) =>
  new Request('https://api.example.org/api/admin/agents/training/run', {
    method: 'POST',
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

test('week key is the upcoming Sunday, matching the training Worker', () => {
  assert.equal(trainingWeekKey(new Date('2026-12-17T12:00:00Z')), '2026-12-20');
  assert.equal(trainingWeekKey(new Date('2026-12-20T12:00:00Z')), '2026-12-20');
  assert.equal(validateTrainingRun({ request_id: REQ }).requestId, REQ);
  assert.equal(validateTrainingRun({ request_id: 'nope' }), null);
  assert.equal(validateTrainingRun({ request_id: REQ, command: 'pay everyone' }), null);
});

test('signed-out 401, non-super-admin 403, executive tokens unscoped', async () => {
  assert.equal((await routeAdminTraining(req({ token: null }), env, makeFetcher())).status, 401);
  assert.equal((await routeAdminTraining(req({ token: 'invalid' }), env, makeFetcher())).status, 401);
  assert.equal((await routeAdminTraining(req(), env, makeFetcher({ superAdmin: false }))).status, 403);
  assert.equal(executiveScopeForRoute('/api/admin/agents/training/run', 'POST'), null);
});

test('super-admin run reuses training /run, forwards JWT, audit-logs', async () => {
  const calls = [];
  const response = await routeAdminTraining(req(), env, makeFetcher({ calls }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.attempted, 3);

  const run = calls.find((c) => c.url === TRAINING_RESEARCH_ORIGIN + '/run');
  assert.ok(run, 'existing training route called');
  assert.equal(run.opts.headers.Authorization, 'Bearer super-token');
  assert.equal(JSON.parse(run.opts.body).week_key, body.week_key);
  const audit = calls.find((c) => c.url.includes('ifund_platform_event'));
  const auditBody = JSON.parse(audit.opts.body);
  assert.equal(auditBody.action, 'agent_training_run_started');
  assert.equal(auditBody.category, 'security');
  assert.match(auditBody.details, /^\[agent_training\]/);
  assert.equal(body.audit_id, auditBody.id);
});

test('upstream failure is honest 503 and still audit-logged', async () => {
  const calls = [];
  const response = await routeAdminTraining(req(), env,
    makeFetcher({ trainingOk: false, calls }));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.actions_performed, false);
  const audit = calls.find((c) => c.url.includes('ifund_platform_event'));
  assert.equal(JSON.parse(audit.opts.body).action, 'agent_training_run_failed');
});

test('training Worker accepts verified super-admin JWT or plan token', () => {
  const worker = readFileSync(
    new URL('../worker/training/weeklyAgentResearch.js', import.meta.url), 'utf8');
  assert.match(worker, /ifund_current_user_is_verified_super_admin/);
  assert.match(worker, /verifyPlanToken\(request\)\)\|\|\(await verifySuperAdmin/);
});
