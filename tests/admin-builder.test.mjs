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
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'publishable-test-only',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
  AI: { run: async () => ({ response: 'unused' }) },
};
const origin = 'https://api.example.org';

function makeFetcher({ superAdmin = true, existing = [], calls = [] } = {}) {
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
    if (u.includes('/rest/v1/ifund_platform_event'))
      return Response.json([{ id: 'audit-1' }]);
    if (u.includes('/rest/v1/ifund_platform_incident')) {
      if ((opts.method || 'GET') === 'POST') {
        const body = JSON.parse(opts.body);
        return Response.json([{
          ...body, created_at: '2026-12-15T00:00:00Z',
          updated_at: '2026-12-15T00:00:00Z',
        }]);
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
  assert.equal(body.audit_id, 'audit-1');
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
    }), env, makeFetcher({ existing: [{
      id: 'inc-1', source: 'admin_builder_intake', status: 'approved_queued',
      error_summary: 'Repair the checkout banner', builder_task_id: 'task-1',
      builder_execution_state: 'queued',
    }] }));
  assert.equal(dup.status, 200);
  assert.equal((await dup.json()).duplicate, true);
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
