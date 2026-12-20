// Campaign transmissions (updates) -- POST/GET /api/campaigns/:id/updates
// (owner directive 2026-12-20).
//
// Three publish paths, all owner-bound, source recorded honestly:
// - owner: signed-in campaign owner (member JWT).
// - executive: executive credential with campaign:update whose subject
//   IS the campaign owner (e.g. Hera publishing her own campaign).
// - delegated_admin: super_admin explicitly selecting owner + campaign
//   with a reason; audit row written BEFORE the insert, fail-closed.
// No other principal can publish; other-owner attempts are denied.
// client_request_id makes retries idempotent (no duplicate transmissions).
import { readJsonBody, BodyError } from './bodyLimit.js';
import { authenticatedUser, response, executiveReady, executiveServiceHeaders } from './reads.js';
import { requireSuperAdmin, auditAdminAction } from './adminBuilder.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPDATE_SELECT =
  'id,campaign_id,author_user_id,title,body,image_url,source,delegated_by,audit_id,client_request_id,created_at';

export function validateCampaignUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const allowed = ['title', 'body', 'image_url', 'client_request_id',
    'delegated', 'owner_id', 'reason', 'request_id'];
  if (Object.keys(body).some((key) => !allowed.includes(key))) return null;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (title.length < 1 || title.length > 160) return null;
  if (text.length < 1 || text.length > 5000) return null;
  let imageUrl = null;
  if (body.image_url !== undefined && body.image_url !== null && body.image_url !== '') {
    if (typeof body.image_url !== 'string' || body.image_url.length > 2048) return null;
    try {
      const url = new URL(body.image_url);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      imageUrl = url.toString();
    } catch { return null; }
  }
  const clientRequestId = body.client_request_id ?? body.request_id ?? null;
  if (clientRequestId !== null && !UUID.test(clientRequestId)) return null;
  const delegated = body.delegated === true;
  let ownerId = null;
  let reason = null;
  if (delegated) {
    if (!UUID.test(body.owner_id || '')) return null;
    reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 8 || reason.length > 300) return null;
    if (!clientRequestId) return null;
    ownerId = body.owner_id.toLowerCase();
  } else if (body.owner_id !== undefined || body.reason !== undefined) {
    return null;
  }
  return { title, body: text, imageUrl, clientRequestId, delegated, ownerId, reason };
}

async function serviceRows(env, fetcher, path, init = {}) {
  const result = await fetcher(env.SUPABASE_URL + '/rest/v1/' + path, {
    ...init,
    headers: executiveServiceHeaders(env, init.headers || {}),
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) return null;
  const rows = await result.json().catch(() => null);
  return Array.isArray(rows) ? rows : null;
}

function shapeUpdate(row) {
  return {
    id: row.id,
    campaign_id: row.campaign_id,
    title: row.title,
    body: row.body,
    image_url: row.image_url || null,
    source: row.source,
    created_at: row.created_at,
    url: '/campaign/' + row.campaign_id + '#campaign-updates',
  };
}

export async function routeCampaignUpdates(request, env, fetcher = fetch, principal = null) {
  const match = /^\/api\/campaigns\/([^/]+)\/updates$/.exec(
    new URL(request.url).pathname);
  if (!match) return response(404, { error: 'Not found.' });
  const campaignId = match[1].toLowerCase();
  if (!UUID.test(campaignId))
    return response(400, { error: 'Invalid campaign ID.' });
  if (!executiveReady(env))
    return response(503, { error: 'Campaign updates are not configured.' });

  try {
    const campaigns = await serviceRows(env, fetcher,
      'ifund_campaigns?select=id,owner_id,status&id=eq.' + campaignId + '&limit=1');
    if (campaigns === null)
      return response(503, { error: 'Campaign updates unavailable.' });
    const campaign = campaigns[0] || null;

    if (request.method === 'GET') {
      if (!campaign || campaign.status !== 'active')
        return response(404, { error: 'Campaign not found.' });
      const rows = await serviceRows(env, fetcher,
        'ifund_campaign_updates?select=' + UPDATE_SELECT +
        '&campaign_id=eq.' + campaignId +
        '&order=created_at.desc&limit=50');
      if (rows === null)
        return response(503, { error: 'Campaign updates unavailable.' });
      return response(200, { updates: rows.map(shapeUpdate) });
    }
    if (request.method !== 'POST')
      return response(405, { error: 'Method not allowed.' });
    if (!campaign)
      return response(404, { error: 'Campaign not found.' });
    if (!['active', 'draft'].includes(campaign.status))
      return response(409, { error: 'This campaign cannot receive updates in its current state.' });

    const input = validateCampaignUpdate(await readJsonBody(request, 16384));
    if (!input)
      return response(422, {
        error: 'Enter a title (1–160 characters) and update text (1–5,000 characters), with an optional https image. Delegated publishing also needs the selected owner_id, a reason, and a request_id.' });

    let authorUserId;
    let source;
    let delegatedBy = null;
    let auditId = null;

    if (principal?.exec) {
      if (principal.credentialKind !== 'executive' || input.delegated)
        return response(403, { error: 'This credential cannot publish campaign updates.' });
      if (campaign.owner_id !== principal.uid)
        return response(403, { error: 'Executive credentials publish updates only on their own campaigns.' });
      authorUserId = principal.uid;
      source = 'executive';
    } else if (input.delegated) {
      const gate = await requireSuperAdmin(request, env, fetcher);
      if (gate.response) return gate.response;
      if (campaign.owner_id !== input.ownerId)
        return response(422, { error: 'The selected owner does not own this campaign; nothing was published.' });
      // Audit first: if the audit write fails, nothing is published.
      auditId = await auditAdminAction(env, fetcher, {
        action: 'admin_delegated_campaign_update',
        admin: gate.admin,
        resource: 'campaign:' + campaignId,
        category: 'admin_campaign_update',
        detail: 'owner ' + input.ownerId + ' request ' + input.clientRequestId +
          ' reason: ' + input.reason,
      });
      if (!auditId)
        return response(503, { error: 'Audit recording unavailable; nothing was published.', audit_id: null });
      authorUserId = input.ownerId;
      source = 'delegated_admin';
      delegatedBy = gate.admin.uid;
    } else {
      const account = await authenticatedUser(request, env, fetcher);
      if (!account) return response(401, { error: 'Sign in to publish a campaign update.' });
      if (campaign.owner_id !== account.uid)
        return response(403, { error: 'Only the campaign owner can publish updates to this campaign.' });
      authorUserId = account.uid;
      source = 'owner';
    }

    if (input.clientRequestId) {
      const existing = await serviceRows(env, fetcher,
        'ifund_campaign_updates?select=' + UPDATE_SELECT +
        '&client_request_id=eq.' + input.clientRequestId + '&limit=1');
      if (existing === null)
        return response(503, { error: 'Campaign update could not be verified; nothing new was published.' });
      if (existing.length === 1) {
        if (existing[0].campaign_id !== campaignId ||
            existing[0].author_user_id !== authorUserId)
          return response(409, { error: 'That request_id was already used for a different update.' });
        return response(200, { update: shapeUpdate(existing[0]), deduplicated: true });
      }
    }

    const rows = await serviceRows(env, fetcher,
      'ifund_campaign_updates?select=' + UPDATE_SELECT, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          campaign_id: campaignId,
          author_user_id: authorUserId,
          title: input.title,
          body: input.body,
          image_url: input.imageUrl,
          source,
          delegated_by: delegatedBy,
          audit_id: auditId,
          client_request_id: input.clientRequestId,
        }),
      });
    if (!rows || rows.length !== 1 || rows[0].campaign_id !== campaignId ||
        rows[0].author_user_id !== authorUserId || rows[0].source !== source)
      return response(503, { error: 'Campaign update could not be verified as published.' });
    return response(201, {
      update: shapeUpdate(rows[0]),
      ...(auditId ? { audit_id: auditId } : {}),
    });
  } catch (error) {
    if (error instanceof BodyError)
      return response(error.status, { error: error.message });
    return response(503, { error: 'Campaign updates unavailable.' });
  }
}
