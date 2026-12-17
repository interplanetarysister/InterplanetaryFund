// Admin agent-training trigger (owner directive 2026-12-17): the super
// administrator can start the existing weekly agent training research
// from the admin agent chat (button or /train command) instead of
// waiting for the Sunday cron.
//
// Boundaries:
// - Verified super_admin only, server-side on every request (same gate
//   as Admin Builder). Signed-out 401, non-super-admin 403, executive
//   tokens 403 (the shared router guard leaves /api/admin/* unmapped).
// - Reuses the existing training route: POST /run on the deployed
//   ifund-training-research Worker, which re-verifies the forwarded
//   super-admin JWT itself before running. No new training pipeline,
//   no plan token in the browser, no payments, no payout changes.
// - Every attempt is audit-logged in public.ifund_platform_event
//   (category agent_training) with the week key and outcome.
// - Honest result: the training Worker attempts up to 3 pending agents
//   per run and skips completed/running ones, so attempted may be 0
//   when this week's cycle is already done. That is reported as-is.
import { readJsonBody, BodyError } from './bodyLimit.js';
import { response } from './reads.js';
import { requireSuperAdmin, auditAdminAction } from './adminBuilder.js';

export const TRAINING_RESEARCH_ORIGIN =
  'https://ifund-training-research.interplanetary-fund.workers.dev';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Upcoming Sunday (UTC) week key — same rule the training Worker enforces. */
export function trainingWeekKey(now = new Date()) {
  const sunday = new Date(now);
  sunday.setUTCDate(sunday.getUTCDate() + (7 - sunday.getUTCDay()) % 7);
  return sunday.toISOString().slice(0, 10);
}

export function validateTrainingRun(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((k) => !['request_id', 'command'].includes(k)))
    return null;
  if (!UUID.test(body.request_id || '')) return null;
  if (body.command !== undefined &&
      !['run_training', '/train', 'run training'].includes(body.command))
    return null;
  return { requestId: body.request_id };
}

export async function routeAdminTraining(request, env, fetcher = fetch) {
  if (new URL(request.url).pathname !== '/api/admin/agents/training/run')
    return response(404, { error: 'Not found.' });
  if (request.method !== 'POST')
    return response(405, { error: 'Method not allowed.' });

  const gate = await requireSuperAdmin(request, env, fetcher);
  if (gate.response) return gate.response;
  const { admin } = gate;

  let input;
  try {
    input = validateTrainingRun(await readJsonBody(request, 4096));
  } catch (error) {
    if (error instanceof BodyError)
      return response(error.status, { error: error.message });
    return response(400, { error: 'Invalid training request.' });
  }
  if (!input)
    return response(422, { error: 'Send a request_id to run agent training.' });

  const weekKey = trainingWeekKey();
  let upstream = null;
  let upstreamStatus = 0;
  try {
    const result = await fetcher(TRAINING_RESEARCH_ORIGIN + '/run', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // The training Worker re-verifies this JWT as super_admin itself;
        // the browser never holds the training plan token.
        Authorization: 'Bearer ' + admin.jwt,
      },
      body: JSON.stringify({ week_key: weekKey }),
      signal: AbortSignal.timeout(30000),
    });
    upstreamStatus = result.status;
    upstream = await result.json().catch(() => null);
  } catch {
    upstream = null;
  }

  const started = upstreamStatus === 200 && upstream?.ok === true &&
    upstream.week_key === weekKey && Number.isInteger(upstream.attempted);
  const auditId = await auditAdminAction(env, fetcher, {
    action: started ? 'agent_training_run_started' : 'agent_training_run_failed',
    admin,
    resource: 'ifund-training-research:' + weekKey,
    category: 'agent_training',
    detail: 'request ' + input.requestId + ' week ' + weekKey +
      (started
        ? ' attempted ' + upstream.attempted +
          ' agents ' + (Array.isArray(upstream.agents) ? upstream.agents.join(',') : '')
        : ' upstream_status ' + upstreamStatus),
  });

  if (!auditId)
    return response(503, {
      error: started
        ? 'Training started but audit recording failed; verify before retrying.'
        : 'Agent training audit unavailable; nothing was started by this response.',
      week_key: weekKey, audit_id: null, actions_performed: started,
    });
  if (!started)
    return response(503, {
      error: 'Agent training could not be started. Nothing was changed; try again shortly.',
      week_key: weekKey,
      audit_id: auditId,
      actions_performed: false,
    });
  return response(200, {
    ok: true,
    week_key: weekKey,
    attempted: upstream.attempted,
    agents: Array.isArray(upstream.agents) ? upstream.agents.slice(0, 9) : [],
    settled: Array.isArray(upstream.settled) ? upstream.settled.slice(0, 9) : [],
    audit_id: auditId,
    request_id: input.requestId,
    actions_performed: true,
  });
}
