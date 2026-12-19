import test from 'node:test';
import assert from 'node:assert/strict';
import { windowDecision } from '../workers/ifund-coordination/src/index.js';
import { checkBurstLimit, publishActivity, routeCoordinationStatus } from '../worker/coordination.js';

test('fixed window allows up to limit then blocks with reset', () => {
  const now = 1700000000000;
  let state = null;
  for (let i = 0; i < 3; i++) {
    const d = windowDecision(state, now, 3, 60000);
    assert.equal(d.allowed, true);
    state = { windowStart: d.windowStart, count: d.count };
  }
  const blocked = windowDecision(state, now, 3, 60000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  const next = windowDecision(state, now + 60000, 3, 60000);
  assert.equal(next.allowed, true);
  assert.equal(next.count, 1);
});

test('helpers fail open when bindings absent', async () => {
  assert.deepEqual(await checkBurstLimit({}, 'k'), { allowed: true, configured: false });
  assert.deepEqual(await publishActivity({}, 'r', {}), { published: false, configured: false });
});

test('helpers fail open when DO throws (free-plan exhaustion)', async () => {
  const ns = { idFromName: () => ({}), get: () => ({ fetch: async () => { throw new Error('limit'); } }) };
  const env = { IFUND_RATE_LIMITER: ns, IFUND_ACTIVITY_ROOM: ns };
  assert.equal((await checkBurstLimit(env, 'k')).allowed, true);
  assert.equal((await publishActivity(env, 'r', {})).published, false);
});

test('status reports unconfigured honestly', async () => {
  const r = await routeCoordinationStatus(new Request('https://x/api/coordination/status'), {});
  const body = await r.json();
  assert.equal(body.durableObjects.rateLimiter, false);
  assert.equal(body.canonicalStore, 'supabase');
});
