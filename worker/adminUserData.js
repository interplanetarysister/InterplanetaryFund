// Admin explicit user-data selection (owner directive 2026-12-20):
// admin sees a user's unpublished info ONLY when they specifically
// select that user, with a reason, and every selection is audit-logged
// BEFORE any data is returned. No ambient/list-all user-data route
// exists here; without an explicit user_id + reason the answer is 422
// and nothing is read. Super_admin verified server-side; executive
// tokens 403 via the shared guard + requireSuperAdmin.
import { readJsonBody, BodyError } from './bodyLimit.js';
import { response } from './reads.js';
import { requireSuperAdmin, auditAdminAction } from './adminBuilder.js';
import { executiveServiceHeaders } from './executiveCredentials.js';
import { ownerOnly } from './agents/memberContext.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateUserDataSelection(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((k) => !['user_id', 'reason', 'request_id'].includes(k)))
    return null;
  if (!UUID.test(body.user_id || '') || !UUID.test(body.request_id || ''))
    return null;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 8 || reason.length > 300) return null;
  return { userId: body.user_id.toLowerCase(), reason, requestId: body.request_id };
}

async function serviceRows(env, fetcher, path) {
  const result = await fetcher(env.SUPABASE_URL + '/rest/v1/' + path, {
    headers: executiveServiceHeaders(env, {}),
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) return null;
  const rows = await result.json().catch(() => null);
  return Array.isArray(rows) ? rows : null;
}

export async function routeAdminUserData(request, env, fetcher = fetch) {
  if (new URL(request.url).pathname !== '/api/admin/user-data')
    return response(404, { error: 'Not found.' });
  if (request.method !== 'POST')
    return response(405, { error: 'Method not allowed.' });
  const gate = await requireSuperAdmin(request, env, fetcher);
  if (gate.response) return gate.response;
  const { admin } = gate;
  let input;
  try {
    input = validateUserDataSelection(await readJsonBody(request, 4096));
  } catch (error) {
    if (error instanceof BodyError) return response(error.status, { error: error.message });
    return response(400, { error: 'Invalid user-data selection.' });
  }
  if (!input)
    return response(422, { error: 'Select a specific user_id with a reason (8–300 chars) and request_id. No user data is shown without an explicit selection.' });
  // Audit first: if the audit write fails, no data leaves.
  const auditId = await auditAdminAction(env, fetcher, {
    action: 'admin_user_data_selected',
    admin,
    resource: 'user:' + input.userId,
    category: 'admin_user_data',
    detail: 'request ' + input.requestId + ' reason: ' + input.reason,
  });
  if (!auditId)
    return response(503, { error: 'Audit recording unavailable; no user data was shown.', audit_id: null });
  const [campaigns, videoJobs, library] = await Promise.all([
    serviceRows(env, fetcher,
      `ifund_campaigns?select=id,owner_id,title,status,category,goal_amount,updated_at&owner_id=eq.${input.userId}&order=updated_at.desc&limit=20`),
    serviceRows(env, fetcher,
      `ifund_video_generations?select=id,owner_id,provider,state,prompt,media_id,created_at&owner_id=eq.${input.userId}&order=created_at.desc&limit=20`),
    serviceRows(env, fetcher,
      `ifund_member_media?select=id,owner_id,content_kind,file_name,provenance,created_at&owner_id=eq.${input.userId}&deletion_requested_at=is.null&order=created_at.desc&limit=20`),
  ]);
  const scoped = (rows) => rows === null ? { state: 'unavailable' }
    : { state: 'ready', items: ownerOnly(rows, input.userId).rows };
  return response(200, {
    ok: true, audit_id: auditId, selected_user_id: input.userId,
    scope: 'explicitly_selected_user_only',
    campaigns: scoped(campaigns), video_jobs: scoped(videoJobs), library: scoped(library),
  });
}
