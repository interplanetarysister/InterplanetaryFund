// Admin Builder Coordinator connection (2026-12-15): super_admin-only
// chat/intake, audited task queue, and status under /api/admin/builder/*.
// The builder stays out of every member roster; queueing never executes,
// approves, releases or deploys anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import {
  routeAdminBuilder, validateBuilderChat, validateBuilderTask,
  guardBuilderAnswer, builderChatMessages,
} from '../worker/adminBuilder.js';
import { executiveScopeForRoute } from '../worker/executiveCredentials.js';

const ADMIN = '22222222-2222-4222-8222-222222222222';
const REQ = '55555555-5555-4555-8555-555555555555';
const INC = '66666666-6666-4666-8666-666666666666';
const TASK = '77777777-7777-4777-8777-777777777777';
const AUDIT = '88888888-8888-4888-8888-888888888888';
const OTHER = '99999999-9999-4999-8999-999999999999';
const storedTask = (overrides = {}) => ({
  id: INC, source: 'admin_builder_intake', status: 'approved_queued',
  error_summary: 'Repair the checkout banner', repair_plan: '[other/normal] Repair the checkout banner',
  builder_task_id: TASK, builder_request_ref: REQ, approved_by_user_id: ADMIN,
  builder_execution_state: 'queued', builder_provider_phase: 'awaiting_handoff', ...overrides,
});
const originalAudit = (overrides = {}) => ({
  id: AUDIT, action: 'admin_builder_task_queued',
  affected_resource: 'ifund_platform_incident:' + INC, created_by_id: ADMIN, ...overrides,
});
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
  AI: { run: async () => ({ response: 'unused' }) },
};
const origin = 'https://api.example.org';

function makeFetcher({ superAdmin = true, existing = [], calls = [], audits = [originalAudit()], transitionRow = storedTask(), corruptPatch = {}, rejectAudit = false, corruptAudit = false, rejectInsert = false, raceWinner = null } = {}) {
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
    if (u.includes('/rpc/ifund_super_admin_operational_snapshot'))
      return Response.json([{
        unresolved_platform_incidents: 2,
        failed_workflow_jobs: 1, overdue_workflow_jobs: 0,
      }]);
    if (u.includes('/rest/v1/ifund_platform_event')) {
      if (opts.method === 'POST') return rejectAudit
        ? Response.json({}, { status: 503 }) : Response.json([{ id: corruptAudit ? OTHER : JSON.parse(opts.body).id }]);
      return Response.json(audits);
    }
    if (u.includes('/rest/v1/ifund_platform_incident')) {
      if ((opts.method || 'GET') === 'POST') {
        if (rejectInsert) { if (raceWinner) existing = [raceWinner]; return Response.json({}, { status: 409 }); }
        const body = JSON.parse(opts.body);
        return Response.json([{
          ...body, created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }]);
      }
      if (opts.method === 'PATCH') {
        const body = JSON.parse(opts.body);
        // Reflect the production CHECK constraint and conditional update.
        if (!['queued', 'review_required', 'failed'].includes(body.builder_execution_state))
          return Response.json({}, { status: 400 });
        const query = new URL(u).searchParams;
        if (query.get('id') !== 'eq.' + transitionRow.id ||
            query.get('source') !== 'eq.' + transitionRow.source ||
            query.get('approved_by_user_id') !== 'eq.' + transitionRow.approved_by_user_id ||
            query.get('builder_execution_state') !== 'eq.' + transitionRow.builder_execution_state ||
            !query.get('builder_provider_phase')?.slice(4, -1).split(',').includes(transitionRow.builder_provider_phase))
          return Response.json([]);
        transitionRow = { ...transitionRow, ...body };
        return Response.json([{ ...transitionRow, ...corruptPatch }]);
      }
      if (u.includes('builder_request_ref=eq.')) return Response.json(existing);
      return Response.json([{
        id: 'inc-1', source: 'admin_builder_intake',
        status: 'approved_queued', error_summary: 'Fix the thing',
        builder_task_id: 'task-1', builder_execution_state: 'queued',
        created_at: '2026-12-15T00:00:00Z',
        updated_at: '2026-12-15T00:00:00Z',
      }]);
    }
    return Response.json({}, { status: 404 });
  };
}

const req = (path, { method = 'GET', token = 'super-token', body } = {}) =>
  new Request(origin + path, {
    method,
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

test('signed-out is 401 and non-super-admin is 403 on every builder endpoint', async () => {
  for (const [path, method, body] of [
    ['/api/admin/builder/status', 'GET', undefined],
    ['/api/admin/builder/chat', 'POST', { message: 'hi', request_id: REQ }],
    ['/api/admin/builder/tasks', 'POST', { task: 'do it', request_id: REQ }],
    ['/api/admin/builder/tasks/transition', 'POST', { task_id: INC, transition: 'claim', request_id: REQ }],
  ]) {
    assert.equal((await routeAdminBuilder(
      req(path, { method, body, token: null }), env, makeFetcher())).status, 401, path);
    assert.equal((await routeAdminBuilder(
      req(path, { method, body, token: 'invalid' }), env, makeFetcher())).status, 401, path);
    assert.equal((await routeAdminBuilder(
      req(path, { method, body }), env,
      makeFetcher({ superAdmin: false }))).status, 403, path);
  }
  // Through the real router, signed out.
  assert.equal((await worker.fetch(
    req('/api/admin/builder/status', { token: null }), env)).status, 401);
  // Executive tokens have no scope for builder routes.
  for (const [method, path] of [
    ['GET', '/api/admin/builder/status'],
    ['POST', '/api/admin/builder/chat'],
    ['POST', '/api/admin/builder/tasks'],
    ['POST', '/api/admin/builder/tasks/transition'],
  ]) assert.equal(executiveScopeForRoute(method, path), null, path);
});

test('status returns live state, counts, tasks and incidents for super_admin', async () => {
  const res = await routeAdminBuilder(
    req('/api/admin/builder/status'), env, makeFetcher());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.agent, 'admin_builder_agent');
  assert.equal(body.agent_name, 'Admin Builder Coordinator');
  assert.equal(body.live, true);
  assert.equal(body.counts.unresolved_platform_incidents, 2);
  assert.equal(body.tasks.length, 1);
  assert.equal(body.write_capabilities.request_review, true);
  assert.equal(body.write_capabilities.complete_task, undefined);
  assert.equal(body.tasks[0].builder_execution_state, 'queued');
  assert.equal(body.actions_performed, false);
});

test('chat answers as the Builder Coordinator, ≤2 paragraphs, audited, no action claims', async () => {
  const calls = [];
  let seenMessages = null;
  const res = await routeAdminBuilder(
    req('/api/admin/builder/chat', {
      method: 'POST',
      body: { message: 'What is queued?', request_id: REQ },
    }), env, makeFetcher({ calls }), {
      runModel: async (_env, _model, input) => {
        seenMessages = input.messages;
        return { response:
          'One task is queued for handoff.\n\nI have deployed the fix already.\n\nQueue the next task when ready.' };
      },
    });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.agent_name, 'Admin Builder Coordinator');
  assert.ok(body.answer.split(/\n\s*\n/).length <= 2, body.answer);
  assert.doesNotMatch(body.answer, /deployed/i);
  assert.equal(body.actions_performed, false);
  assert.equal(body.audit_id, JSON.parse(calls.find(c => c.url.includes('ifund_platform_event')).opts.body).id);
  assert.match(seenMessages[0].content, /You are the Admin Builder Coordinator/);
  assert.match(seenMessages[0].content, /disclosed AI agent/);
  assert.ok(calls.some((c) => c.url.includes('ifund_platform_event')));
  const auditBody = JSON.parse(calls.find(
    (c) => c.url.includes('ifund_platform_event')).opts.body);
  assert.equal(auditBody.action, 'admin_builder_chat_intake');
  assert.equal(auditBody.created_by_id, ADMIN);
  // Live CHECK enums: category/outcome must be allowed values or every
  // audit-first route fails closed (2026-12-20 delegated update defect).
  assert.equal(auditBody.category, 'security');
  assert.equal(auditBody.outcome, 'success');
  assert.match(auditBody.details, /^\[admin_builder\]/);
});

test('queue writes one audited queued task record; retry is idempotent', async () => {
  const calls = [];
  const res = await routeAdminBuilder(
    req('/api/admin/builder/tasks', {
      method: 'POST',
      body: { task: 'Repair the checkout banner', request_id: REQ },
    }), env, makeFetcher({ calls }));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.queued, true);
  assert.equal(body.task.builder_execution_state, 'queued');
  assert.ok(body.task.builder_task_id);
  assert.equal(body.actions_performed, false);
  const insert = JSON.parse(calls.find((c) =>
    c.url.includes('ifund_platform_incident') && c.opts.method === 'POST').opts.body);
  assert.equal(insert.source, 'admin_builder_intake');
  assert.equal(insert.status, 'approved_queued');
  assert.equal(insert.builder_execution_state, 'queued');
  assert.equal(insert.builder_request_ref, REQ);
  assert.equal(insert.approved_by_user_id, ADMIN);
  assert.match(insert.approval_note, /not implementation/);
  assert.equal(insert.builder_release_approval_by, undefined);
  const auditBody = JSON.parse(calls.find(
    (c) => c.url.includes('ifund_platform_event')).opts.body);
  assert.equal(auditBody.action, 'admin_builder_task_queued');

  const dup = await routeAdminBuilder(
    req('/api/admin/builder/tasks', {
      method: 'POST',
      body: { task: 'Repair the checkout banner', request_id: REQ },
    }), env, makeFetcher({ existing: [storedTask()] }));
  assert.equal(dup.status, 200);
  const duplicate = await dup.json();
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.audit_id, AUDIT);
  assert.equal(duplicate.task.id, INC);
});

test('validation rejects oversized, malformed and extra-field input', () => {
  assert.equal(validateBuilderChat({ message: '', request_id: REQ }), null);
  assert.equal(validateBuilderChat({ message: 'x'.repeat(2001), request_id: REQ }), null);
  assert.equal(validateBuilderChat({ message: 'hi', request_id: 'nope' }), null);
  assert.equal(validateBuilderChat(
    { message: 'hi', request_id: REQ, deploy: true }), null);
  assert.equal(validateBuilderTask(
    { task: 'hi', request_id: REQ, approve: true }), null);
  assert.ok(validateBuilderTask({ task: 'hi', request_id: REQ }));
  assert.equal(guardBuilderAnswer({ response: '  ' }), null);
  assert.match(builderChatMessages({ message: 'hi', context: {} })[0].content,
    /maximum of 2 paragraphs/);
});

const queueRequest = (overrides = {}) => req('/api/admin/builder/tasks', {
  method: 'POST', body: { task: 'Repair the checkout banner', request_id: REQ, ...overrides },
});
const transitionRequest = (verb) => req('/api/admin/builder/tasks/transition', {
  method: 'POST', body: { task_id: INC, transition: verb, request_id: REQ },
});

test('claim, review request and fail match live DB enum and recorded handoff phase', async () => {
  const calls = [];
  const fetcher = makeFetcher({ calls });
  assert.equal((await routeAdminBuilder(transitionRequest('complete'), env, fetcher)).status, 409);
  const claimed = await routeAdminBuilder(transitionRequest('claim'), env, fetcher);
  assert.equal(claimed.status, 200);
  assert.equal((await claimed.json()).task.handoff_state, 'claimed');
  assert.equal((await routeAdminBuilder(transitionRequest('claim'), env, fetcher)).status, 409);
  const completed = await routeAdminBuilder(transitionRequest('complete'), env, fetcher);
  assert.equal(completed.status, 200);
  const receipt = await completed.json();
  assert.equal(receipt.task.builder_execution_state, 'review_required');
  assert.equal(receipt.task.handoff_state, 'review_requested');
  assert.equal((await routeAdminBuilder(transitionRequest('fail'), env, fetcher)).status, 409);
  const failed = await routeAdminBuilder(transitionRequest('fail'), env, makeFetcher());
  assert.equal(failed.status, 200);
  assert.equal((await failed.json()).task.builder_execution_state, 'failed');
  assert.ok(calls.filter(c => c.url.includes('ifund_platform_event') && c.opts.method === 'POST')
    .every(c => JSON.parse(c.opts.body).action.endsWith('_requested') &&
      JSON.parse(c.opts.body).details.includes('not proof of application')));
  assert.ok(calls.filter(c => c.opts.method === 'PATCH').every(c => {
    const state = JSON.parse(c.opts.body).builder_execution_state;
    return ['queued', 'review_required', 'failed'].includes(state);
  }));
});

test('transition rejects another admin, wrong source, malformed receipt and unavailable audit', async () => {
  for (const row of [storedTask({ approved_by_user_id: OTHER }), storedTask({ source: 'other' })]) {
    assert.equal((await routeAdminBuilder(transitionRequest('claim'), env,
      makeFetcher({ transitionRow: row }))).status, 409);
  }
  for (const corruptPatch of [{ id: OTHER }, { builder_provider_phase: 'awaiting_handoff' }, { builder_execution_state: 'review_required' }]) {
    assert.equal((await routeAdminBuilder(transitionRequest('claim'), env,
      makeFetcher({ corruptPatch }))).status, 503);
  }
  for (const condition of [{ rejectAudit: true }, { corruptAudit: true }]) {
    const calls = [];
    assert.equal((await routeAdminBuilder(transitionRequest('claim'), env,
      makeFetcher({ ...condition, calls }))).status, 503);
    assert.equal(calls.some(c => c.opts.method === 'PATCH'), false);
  }
});

test('queue replay validates original task and audit, does not insert again', async () => {
  const calls = [];
  const result = await routeAdminBuilder(queueRequest(), env,
    makeFetcher({ existing: [storedTask()], calls }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).audit_id, AUDIT);
  assert.equal(calls.some(c => c.url.includes('ifund_platform_incident') && c.opts.method === 'POST'), false);
  for (const overrides of [{ task: 'Different task' }, { priority: 'urgent' }]) {
    assert.equal((await routeAdminBuilder(queueRequest(overrides), env,
      makeFetcher({ existing: [storedTask()] }))).status, 409);
  }
  assert.equal((await routeAdminBuilder(queueRequest(), env,
    makeFetcher({ existing: [storedTask({ approved_by_user_id: OTHER })] }))).status, 409);
  for (const audits of [[], [originalAudit({ affected_resource: 'other' })], [originalAudit(), originalAudit()]]) {
    assert.equal((await routeAdminBuilder(queueRequest(), env,
      makeFetcher({ existing: [storedTask()], audits }))).status, 503);
  }
});

test('concurrent insert winner returns its own original audit receipt', async () => {
  const result = await routeAdminBuilder(queueRequest(), env,
    makeFetcher({ rejectInsert: true, raceWinner: storedTask() }));
  assert.equal(result.status, 200);
  const receipt = await result.json();
  assert.equal(receipt.audit_id, AUDIT);
  assert.equal(receipt.task.id, INC);
  assert.equal(receipt.duplicate, true);
});
