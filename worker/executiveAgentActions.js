// Executive-agent executor endpoint (agent:executor scope).
//
// POST /api/executive-agent/executor { action, ... } performs one bounded
// action for the credential's subject account by dispatching to the same
// scoped handlers the direct endpoints use. The executor scope alone is
// not enough: each action also requires its own scope on the credential
// (campaign:create, campaign:draft, social:draft, social:post), checked
// against the authorized principal before dispatch. There is no admin,
// payout, payment, publish-live, or external-post action here.

import { readJsonBody, BodyError } from './bodyLimit.js';
import { response } from './reads.js';
import { routeCampaignWrite } from './campaignWrites.js';
import { routeCommunityWrite } from './communityWrites.js';
import { routePublishRequest } from './publish.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIONS = Object.freeze({
  'campaign.create_draft': 'campaign:create',
  'campaign.update_draft': 'campaign:draft',
  'social.draft': 'social:draft',
  'social.post': 'social:post',
});

function innerRequest(request, path, method, body) {
  return new Request(new URL(path, request.url), {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

export async function routeExecutiveExecutor(request, env, fetcher = fetch, principal = null) {
  if (request.method !== 'POST')
    return response(405, { error: 'Method not allowed.' });
  if (!principal?.exec)
    return response(401, { error: 'Executive credential required.' });
  let body;
  try {
    body = await readJsonBody(request, 32768);
  } catch (error) {
    if (error instanceof BodyError)
      return response(error.status, { error: error.message });
    return response(400, { error: 'Invalid executor request.' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.action !== 'string' || !Object.hasOwn(ACTIONS, body.action))
    return response(422, {
      error: 'Choose an executor action: campaign.create_draft, campaign.update_draft, social.draft, or social.post.' });
  const requiredScope = ACTIONS[body.action];
  if (!principal.scopes?.includes(requiredScope))
    return response(403, {
      error: 'Executive credential does not include the required scope.' });

  const { action, campaign_id: campaignId, ...payload } = body;
  switch (action) {
    case 'campaign.create_draft':
      return routeCampaignWrite(
        innerRequest(request, '/api/campaigns', 'POST', payload),
        env, fetcher, principal);
    case 'campaign.update_draft':
      if (!UUID.test(campaignId || ''))
        return response(422, { error: 'Choose a valid campaign draft.' });
      return routeCampaignWrite(
        innerRequest(request, '/api/campaigns/' + campaignId, 'PATCH', payload),
        env, fetcher, principal);
    case 'social.draft':
      return routePublishRequest(
        innerRequest(request, '/api/publish/drafts', 'POST',
          { ...payload, campaign_id: campaignId }),
        env, fetcher, principal);
    case 'social.post':
      return routeCommunityWrite(
        innerRequest(request, '/api/community/posts', 'POST', payload),
        env, fetcher, principal);
    default:
      return response(422, { error: 'Unknown executor action.' });
  }
}
