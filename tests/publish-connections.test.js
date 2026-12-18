import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encryptOAuthValue } from '../worker/oauth.js';
import {
  routePublishRequest,
  validatePublishInput,
  validateDraftInput,
  PUBLISH_ADAPTERS,
  facebookPostUrl,
  deriveAutoOperationId,
} from '../worker/publish.js';

// Member-initiated publishing to connected platforms. Every provider call is
// mocked — no live Graph or Supabase traffic. Test-only values only.
const uid = 'a09c3b82-1758-454d-912c-e69ea4136daa';
const campaignId = 'b09c3b82-1758-454d-912c-e69ea4136daa';
const draftId = 'c09c3b82-1758-454d-912c-e69ea4136daa';
const operationId = 'd09c3b82-1758-454d-912c-e69ea4136daa';
const base = 'https://interplanetaryfund.com';
const key = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const opaqueSecretKey = 'sb_secret_test_key_for_publish_vault_123456';
const env = {
  IFUND_PUBLISH_ENABLED: 'enabled',
  OAUTH_API_ENABLED: 'true',
  SUPABASE_URL: 'https://ssibsfmtodgximseeqsv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  SUPABASE_SECRET_KEY: opaqueSecretKey,
  OAUTH_ENCRYPTION_KEY: key,
  OAUTH_FRONTEND_ORIGINS: 'https://interplanetaryfund.com,https://www.interplanetaryfund.com',
  META_OAUTH_CLIENT_ID: 'meta-test-client-id',
  META_OAUTH_CLIENT_SECRET: 'meta-test-client-secret',
  META_PAGES_APPROVED: 'true',
};
const tokenEnvelope = await encryptOAuthValue(
  { access_token: 'user-token', refresh_token: null, token_type: 'Bearer', expires_at: null },
  env,
);
const expiredEnvelope = await encryptOAuthValue(
  {
    access_token: 'old-user-token', refresh_token: null, token_type: 'Bearer',
    expires_at: new Date(Date.now() - 60000).toISOString(),
  },
  env,
);

function makeFetcher(scenario = {}) {
  const calls = { graph: [], rpc: {}, order: [] };
  async function fetcher(url, options = {}) {
    const s = String(url);
    if (s.includes('/auth/v1/user')) {
      if (scenario.unauthenticated) {
        return new Response(JSON.stringify({ error: 'no user' }), {
          status: 401, headers: { 'content-type': 'application/json' },
        });
      }
      return Response.json({ id: uid });
    }
    if (s.includes('/rpc/ifund_current_account_is_active')) {
      return Response.json(scenario.inactive ? false : true);
    }
    if (s.includes('ifund_connections?')) {
      return Response.json(scenario.connection === undefined
        ? [{ provider: 'facebook_pages', status: 'connected', verified_at: '2026-11-28T00:00:00.000Z' }]
        : scenario.connection);
    }
    if (s.includes('ifund_provider_tokens?')) {
      return Response.json(scenario.tokens === undefined ? [{
        provider_subject: 'fb-user-1',
        token_ciphertext: scenario.tokenEnvelope || tokenEnvelope,
        granted_scopes: scenario.scopes === undefined
          ? ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts']
          : scenario.scopes,
        updated_at: '2026-11-28T00:00:00.000Z',
      }] : scenario.tokens);
    }
    if (s.includes('ifund_editorial_agent_reviews?')) {
      return Response.json(scenario.draftRow === undefined ? [{
        id: draftId, owner_id: uid,
        finding_id: 'post_draft_facebook_pages_abc', review_status: 'queued',
      }] : scenario.draftRow);
    }
    if (s.includes('/rpc/ifund_resolve_access')) {
      calls.rpc.subscription = (calls.rpc.subscription || 0) + 1;
      if (scenario.subscriptionError) {
        return new Response(JSON.stringify({ message: 'Member access required' }), {
          status: 400, headers: { 'content-type': 'application/json' },
        });
      }
      return Response.json(scenario.subscription === undefined
        ? { tier: 'free', internal_tier: 'free', level: 0, status: 'inactive',
            paid_premium: false, admin_granted: false, features: { auto_post: false } }
        : scenario.subscription);
    }
    if (s.includes('/rpc/ifund_my_share_choices')) {
      return Response.json(scenario.shareChoices === undefined
        ? [{ provider: 'facebook', choice: 'review' }]
        : scenario.shareChoices);
    }
    if (s.includes('/rpc/ifund_publish_claim')) {
      calls.order.push('claim');
      calls.rpc.claim = JSON.parse(options.body);
      if (scenario.claimError) return new Response('boom', { status: 500 });
      // The real claim RPC stores the requested payload and returns it, so
      // the receipt is the canonical post content.
      const claimed = calls.rpc.claim;
      return Response.json([scenario.claimReceipt || {
        id: 'c1', owner_id: uid, provider: 'facebook_pages', operation_id: claimed.p_operation_id,
        campaign_id: claimed.p_campaign_id || null, target_id: claimed.p_target_id,
        post_text: claimed.p_text, post_link: claimed.p_link || null,
        draft_id: claimed.p_draft_id || null, status: 'pending', claimed_new: true, provider_post_id: null,
        provider_error: null, created_at: '2026-11-28T00:00:00.000Z',
      }]);
    }
    if (s.includes('/rpc/ifund_publish_complete')) {
      calls.rpc.complete = JSON.parse(options.body);
      return Response.json(scenario.receiptCompletion !== false);
    }
    if (s.includes('/rpc/ifund_claim_due_scheduled_posts')) {
      return Response.json(scenario.dueRows || []);
    }
    if (s.includes('/rpc/ifund_complete_scheduled_post')) {
      calls.rpc.scheduledComplete = JSON.parse(options.body);
      return Response.json(scenario.scheduledComplete !== false);
    }
    if (s.includes('/rpc/ifund_schedule_post')) {
      calls.rpc.schedule = JSON.parse(options.body);
      return Response.json({ ok: true, id: '55555555-5555-4555-8555-555555555555', status: 'queued', scheduled_at: calls.rpc.schedule.p_scheduled_at, provider: 'facebook_pages' });
    }
    if (s.includes('/rpc/ifund_submit_post_draft')) {
      calls.rpc.draft = JSON.parse(options.body);
      calls.order.push('draft');
      if (scenario.draftError) {
        return new Response(JSON.stringify({ message: scenario.draftError }), {
          status: 400, headers: { 'content-type': 'application/json' },
        });
      }
      return Response.json([{
        review_id: 'e09c3b82-1758-454d-912c-e69ea4136daa',
        finding_id: 'post_draft_facebook_pages_abc', lead_agent: 'echo',
        review_status: scenario.draftReviewStatus || 'queued',
      }]);
    }
    if (s.includes('/rpc/ifund_store_provider_connection_v3')) {
      calls.rpc.store = JSON.parse(options.body);
      return Response.json(true);
    }
    if (s.startsWith('https://graph.facebook.com/v26.0/me/accounts')) {
      calls.graph.push({ url: s, method: options.method || 'GET' });
      if (scenario.accountsError) {
        return new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token.', code: 190 } }), {
          status: 400, headers: { 'content-type': 'application/json' },
        });
      }
      return Response.json({ data: [
        { id: '111', name: 'Test Page', access_token: 'page-token-111', tasks: ['MANAGE'] },
        { id: '222', name: 'View Only', access_token: 'page-token-222', tasks: ['VIEW'] },
      ] });
    }
    if (s.startsWith('https://graph.facebook.com/v26.0/111/feed')) {
      calls.order.push('feed');
      calls.graph.push({ url: s, method: options.method, body: options.body });
      if (scenario.feedTimeout) throw Error('network timeout');
      if (scenario.feedError) {
        return new Response(JSON.stringify({ error: { message: '(#200) Requires pages_manage_posts permission.', code: 200 } }), {
          status: 400, headers: { 'content-type': 'application/json' },
        });
      }
      return Response.json({ id: '111_999' });
    }
    if (s.includes('/oauth/access_token')) {
      calls.graph.push({ url: s, method: 'GET' });
      return Response.json({ access_token: 'new-user-token', token_type: 'Bearer', expires_in: 5184000 });
    }
    if (s.includes('/me?fields=id,name,email')) {
      return Response.json({ id: 'fb-user-1', name: 'Test User' });
    }
    if (s.includes('/me/permissions')) {
      return Response.json({ data: [
        { permission: 'pages_show_list', status: 'granted' },
        { permission: 'pages_read_engagement', status: 'granted' },
        { permission: 'pages_manage_posts', status: 'granted' },
      ] });
    }
    assert.fail('Unexpected fetch: ' + s);
  }
  return { fetcher, calls };
}

function publishRequest(body, path = '/api/publish') {
  return new Request(base + path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-jwt', origin: base,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}
function getRequest(path) {
  return new Request(base + path, {
    headers: { authorization: 'Bearer test-jwt', origin: base },
  });
}
function validBody(overrides = {}) {
  return {
    operation_id: operationId, provider: 'facebook_pages', target_id: '111',
    text: 'hello', link: 'https://interplanetaryfund.com/campaign/abc',
    ...overrides,
  };
}
async function json(result) {
  return result.json();
}

test('publish rejects unauthenticated members', async () => {
  const { fetcher } = makeFetcher({ unauthenticated: true });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 401);
});

test('publish fails closed when posting is disabled', async () => {
  const { IFUND_PUBLISH_ENABLED, ...disabledEnv } = env;
  const { fetcher, calls } = makeFetcher();
  const result = await routePublishRequest(publishRequest(validBody()), disabledEnv, fetcher);
  assert.equal(result.status, 503);
  assert.equal(calls.graph.length, 0);
});

test('publish validates input before touching any provider', async () => {
  const { fetcher, calls } = makeFetcher();
  const bad = [
    [{ ...validBody(), text: '' }, 'empty text'],
    [{ ...validBody(), text: 'x'.repeat(2001) }, 'oversized text'],
    [{ ...validBody(), link: 'http://example.com/x' }, 'non-https link'],
    [{ ...validBody(), operation_id: 'not-a-uuid' }, 'bad operation id'],
    [{ ...validBody(), provider: 'instagram' }, 'unsupported provider'],
    [{ ...validBody(), unexpected: true }, 'unknown key'],
    [{ ...validBody(), campaign_id: 'nope' }, 'bad campaign id'],
  ];
  for (const [body, label] of bad) {
    const result = await routePublishRequest(publishRequest(body), env, fetcher);
    assert.equal(result.status, 400, label);
  }
  assert.equal(calls.graph.length, 0);
  assert.equal(validatePublishInput(validBody()).text, 'hello');
  assert.throws(() => validateDraftInput({ provider: 'facebook_pages', campaign_id: 'nope', text: 'hi' }), /valid campaign/);
});

test('publish fails closed when the provider is not configured', async () => {
  const { META_OAUTH_CLIENT_ID, META_OAUTH_CLIENT_SECRET, ...unconfiguredEnv } = env;
  const { fetcher, calls } = makeFetcher();
  const result = await routePublishRequest(publishRequest(validBody()), unconfiguredEnv, fetcher);
  assert.equal(result.status, 503);
  assert.match((await json(result)).error, /not set up yet/);
  assert.equal(calls.graph.length, 0);
});

test('publish requires a connected account with the persistent-link agreement', async () => {
  for (const connection of [[], [{ provider: 'facebook_pages', status: 'pending', verified_at: null }]]) {
    const { fetcher } = makeFetcher({ connection });
    const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
    assert.equal(result.status, 409);
    assert.match((await json(result)).error, /Connect this provider first/);
  }
});

test('publish requires the granted publish scope', async () => {
  const { fetcher } = makeFetcher({ scopes: ['pages_show_list', 'pages_read_engagement'] });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 409);
  assert.match((await json(result)).error, /did not grant IFund permission to publish/);
});

test('publish posts to a Facebook Page and records the receipt', async () => {
  const { fetcher, calls } = makeFetcher();
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.provider_post_id, '111_999');
  assert.equal(payload.post_url, 'https://www.facebook.com/111/posts/999');
  assert.equal(payload.status, 'posted');
  assert.equal(payload.receipt_recorded, true);
  assert.equal(calls.rpc.claim.p_operation_id, operationId);
  assert.equal(calls.rpc.claim.p_target_id, '111');
  assert.equal(calls.rpc.complete.p_status, 'posted');
  assert.equal(calls.rpc.complete.p_provider_post_id, '111_999');
  const feedCall = calls.graph.find((call) => call.url.includes('/111/feed'));
  assert.ok(feedCall, 'the Graph feed endpoint is called once');
  assert.match(feedCall.body, /message=hello/);
  assert.match(feedCall.body, /link=https%3A%2F%2Finterplanetaryfund.com%2Fcampaign%2Fabc/);
});

test('publish returns the stored receipt instead of posting twice', async () => {
  const { fetcher, calls } = makeFetcher({
    claimReceipt: {
      id: 'c1', owner_id: uid, provider: 'facebook_pages', operation_id: operationId,
      campaign_id: null, target_id: '111', post_text: 'hello', post_link: 'https://interplanetaryfund.com/campaign/abc',
      draft_id: null, status: 'posted', provider_post_id: '111_777', provider_error: null,
      created_at: '2026-11-28T00:00:00.000Z',
    },
  });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 200);
  assert.equal((await json(result)).provider_post_id, '111_777');
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 0);
  assert.equal(calls.rpc.complete, undefined);
});

test('publish fails closed when the receipt ledger is unavailable', async () => {
  const { fetcher, calls } = makeFetcher({ claimError: true });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 503);
  assert.match((await json(result)).error, /Posting records are not available/);
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 0);
});

test('publish records a failed receipt when the provider refuses', async () => {
  const { fetcher, calls } = makeFetcher({ feedError: true });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 502);
  assert.match((await json(result)).error, /pages_manage_posts/);
  assert.equal(calls.rpc.complete.p_status, 'failed');
  assert.match(calls.rpc.complete.p_provider_error, /pages_manage_posts/);
});

test('publish refreshes an expired token before posting', async () => {
  const { fetcher, calls } = makeFetcher({ tokenEnvelope: expiredEnvelope });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 200);
  assert.equal((await json(result)).provider_post_id, '111_999');
  assert.equal(calls.rpc.store.p_provider, 'facebook_pages');
  assert.equal(calls.rpc.store.p_provider_subject, 'fb-user-1');
  const exchange = calls.graph.find((call) => call.url.includes('fb_exchange_token'));
  assert.ok(exchange, 'the long-lived token exchange runs before posting');
});

test('publish of a queued draft marks the draft handled only after success', async () => {
  const draftRow = [{
    id: draftId, owner_id: uid,
    finding_id: 'post_draft_facebook_pages_abc', review_status: 'queued',
  }];
  const { fetcher, calls } = makeFetcher({ draftRow });
  const result = await routePublishRequest(
    publishRequest(validBody({ draft_id: draftId })), env, fetcher);
  assert.equal(result.status, 200);
  assert.equal(calls.rpc.complete.p_draft_id, draftId);
  assert.equal(calls.rpc.complete.p_status, 'posted');
});

test('publish of a missing or handled draft is refused', async () => {
  const missing = makeFetcher({ draftRow: [] });
  const missingResult = await routePublishRequest(
    publishRequest(validBody({ draft_id: draftId })), env, missing.fetcher);
  assert.equal(missingResult.status, 404);
  const handled = makeFetcher({
    draftRow: [{
      id: draftId, owner_id: uid,
      finding_id: 'post_draft_facebook_pages_abc', review_status: 'acknowledged',
    }],
  });
  const handledResult = await routePublishRequest(
    publishRequest(validBody({ draft_id: draftId })), env, handled.fetcher);
  assert.equal(handledResult.status, 409);
  const wrongKind = makeFetcher({
    draftRow: [{ id: draftId, owner_id: uid, finding_id: 'story_depth', review_status: 'queued' }],
  });
  const wrongKindResult = await routePublishRequest(
    publishRequest(validBody({ draft_id: draftId })), env, wrongKind.fetcher);
  assert.equal(wrongKindResult.status, 404);
});

test('targets list only Pages the member can post to', async () => {
  const { fetcher } = makeFetcher();
  const result = await routePublishRequest(getRequest('/api/publish/facebook_pages/targets'), env, fetcher);
  assert.equal(result.status, 200);
  assert.deepEqual((await json(result)).targets, [{ id: '111', name: 'Test Page' }]);
});

test('targets fail closed when the provider token is rejected', async () => {
  const { fetcher } = makeFetcher({ accountsError: true });
  const result = await routePublishRequest(getRequest('/api/publish/facebook_pages/targets'), env, fetcher);
  assert.equal(result.status, 409);
  assert.match((await json(result)).error, /reconnected/);
});

test('drafts queue into the editorial review flow', async () => {
  const { fetcher, calls } = makeFetcher();
  const result = await routePublishRequest(publishRequest({
    provider: 'facebook_pages', campaign_id: campaignId,
    text: 'Support our campaign', link: null, lead_agent: 'echo',
  }, '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.review_status, 'queued');
  assert.deepEqual(payload.auto_post, { attempted: false, status: 'queued_for_review' });
  assert.match(payload.finding_id, /^post_draft_facebook_pages_/);
  assert.equal(calls.rpc.draft.p_campaign_id, campaignId);
  assert.equal(calls.rpc.draft.p_text, 'Support our campaign');
});

test('drafts surface the share-choice gate', async () => {
  const { fetcher } = makeFetcher({
    draftError: 'Agent drafting is off for this provider. Change the sharing preference to let an agent prepare drafts.',
  });
  const result = await routePublishRequest(publishRequest({
    provider: 'facebook_pages', campaign_id: campaignId, text: 'hi', lead_agent: 'echo',
  }, '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 409);
  assert.match((await json(result)).error, /Agent drafting is off/);
});

test('readiness reports only configured publishable providers', async () => {
  const { fetcher } = makeFetcher();
  const result = await routePublishRequest(getRequest('/api/publish/readiness'), env, fetcher);
  assert.equal(result.status, 200);
  assert.deepEqual(await json(result), {
    enabled: true,
    providers: { facebook_pages: true },
    auto_post: { providers: { facebook_pages: true }, premium_required: true, scheduling: true },
    member: { subscription_eligible: false, share_choices: { facebook_pages: 'review' } },
  });
  const { META_OAUTH_CLIENT_ID, META_OAUTH_CLIENT_SECRET, ...unconfiguredEnv } = env;
  const unconfigured = await routePublishRequest(
    getRequest('/api/publish/readiness'), unconfiguredEnv, fetcher);
  const payload = await json(unconfigured);
  assert.deepEqual(payload.providers, { facebook_pages: false });
  assert.deepEqual(payload.auto_post.providers, { facebook_pages: false });
});

test('facebook post URLs are built only from valid provider post ids', () => {
  assert.equal(facebookPostUrl('111_999'), 'https://www.facebook.com/111/posts/999');
  assert.equal(facebookPostUrl('garbage'), null);
  assert.equal(facebookPostUrl(''), null);
  assert.equal(facebookPostUrl(null), null);
});

test('the publish registry has exactly one adapter', () => {
  assert.deepEqual(Object.keys(PUBLISH_ADAPTERS), ['facebook_pages']);
  assert.equal(PUBLISH_ADAPTERS.facebook_pages.publishScope, 'pages_manage_posts');
  assert.equal(PUBLISH_ADAPTERS.facebook_pages.displayName, 'Facebook Pages');
});


const subscriber = { tier: 'premium', internal_tier: 'basic', level: 1, status: 'active',
  paid_premium: true, admin_granted: false, features: { auto_post: true } };
const trialMember = { tier: 'premium', internal_tier: 'basic', level: 1, status: 'trialing',
  paid_premium: false, admin_granted: false, features: { auto_post: false } };
const autoChoice = [{ provider: 'facebook', choice: 'auto' }];
function draftBody(overrides = {}) {
  return {
    provider: 'facebook_pages', campaign_id: campaignId,
    text: 'Support our campaign', link: null, lead_agent: 'echo', ...overrides,
  };
}

test('subscriber with auto opt-in auto-posts once, receipt claimed before provider call', async () => {
  const { fetcher, calls } = makeFetcher({ subscription: subscriber, shareChoices: autoChoice });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.auto_post.status, 'posted');
  assert.equal(payload.auto_post.provider_post_id, '111_999');
  assert.equal(payload.review_status, 'acknowledged');
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 1);
  assert.ok(calls.order.indexOf('claim') < calls.order.indexOf('feed'),
    'receipt is claimed before the provider call');
  assert.equal(calls.rpc.claim.p_draft_id, 'e09c3b82-1758-454d-912c-e69ea4136daa');
  assert.equal(calls.rpc.complete.p_status, 'posted');
  // Deterministic operation_id: identical resubmission claims the same receipt.
  assert.equal(payload.auto_post.operation_id, await deriveAutoOperationId({
    ownerId: uid, provider: 'facebook_pages', campaignId, targetId: '111',
    text: 'Support our campaign', link: null,
  }));
});

test('duplicate auto-post submission returns stored receipt without posting twice', async () => {
  const { fetcher, calls } = makeFetcher({
    subscription: subscriber, shareChoices: autoChoice,
    claimReceipt: {
      id: 'c1', owner_id: uid, provider: 'facebook_pages', operation_id: operationId,
      campaign_id: campaignId, target_id: '111', post_text: 'Support our campaign',
      post_link: null, draft_id: 'e09c3b82-1758-454d-912c-e69ea4136daa',
      status: 'posted', provider_post_id: '111_777', provider_error: null,
      created_at: '2026-12-13T00:00:00.000Z',
    },
  });
  const result = await routePublishRequest(
    publishRequest(draftBody({ operation_id: operationId }), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.auto_post.status, 'posted');
  assert.equal(payload.auto_post.provider_post_id, '111_777');
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 0);
});

test('free user explicit auto or schedule attempt fails closed server-side', async () => {
  for (const overrides of [{ auto: true }, { scheduled_at: '2026-12-14T15:00:00Z' }]) {
    const { fetcher, calls } = makeFetcher({ shareChoices: autoChoice });
    const result = await routePublishRequest(
      publishRequest(draftBody(overrides), '/api/publish/drafts'), env, fetcher);
    assert.equal(result.status, 403);
    assert.match((await json(result)).error, /Premium features for paid subscribers/);
    assert.equal(calls.rpc.draft, undefined, 'nothing is queued');
    assert.equal(calls.graph.length, 0, 'provider is never called');
  }
});

test('subscriber scheduling queues a real scheduled post', async () => {
  const { fetcher, calls } = makeFetcher({ subscription: subscriber, shareChoices: autoChoice });
  const result = await routePublishRequest(
    publishRequest(draftBody({ scheduled_at: '2027-12-14T15:00:00Z' }), '/api/publish/drafts'),
    env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.scheduled.status, 'queued');
  assert.equal(calls.rpc.schedule.p_scheduled_at, '2027-12-14T15:00:00.000Z');
  assert.equal(calls.graph.length, 0);
});

test('subscriber without auto opt-in queues for per-post review', async () => {
  const { fetcher, calls } = makeFetcher({
    subscription: subscriber,
    shareChoices: [{ provider: 'facebook', choice: 'review' }],
  });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.review_status, 'queued');
  assert.deepEqual(payload.auto_post, { attempted: false, status: 'queued_for_review' });
  assert.equal(calls.graph.length, 0);
});

test('lapsed subscription degrades auto opt-in to review queue', async () => {
  const { fetcher, calls } = makeFetcher({ shareChoices: autoChoice });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.review_status, 'queued');
  assert.equal(payload.auto_post.attempted, false);
  assert.match(payload.auto_post.error, /active paid subscription/);
  assert.equal(calls.graph.length, 0);
});

test('entitlement read failure fails closed to free', async () => {
  const { fetcher, calls } = makeFetcher({
    subscriptionError: true, shareChoices: autoChoice,
  });
  const result = await routePublishRequest(
    publishRequest(draftBody({ auto: true }), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 403);
  assert.equal(calls.graph.length, 0);
});

test('client-supplied subscriber claims are rejected, never trusted', async () => {
  const { fetcher, calls } = makeFetcher({ shareChoices: autoChoice });
  const result = await routePublishRequest(
    publishRequest(draftBody({ auto: true, subscriber: true, tier: 'enterprise' }),
      '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 400);
  assert.equal(calls.graph.length, 0);
});

test('auto-post provider failure leaves draft queued and receipt failed', async () => {
  const { fetcher, calls } = makeFetcher({
    subscription: subscriber, shareChoices: autoChoice, feedError: true,
  });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.review_status, 'queued', 'draft stays queued for retry');
  assert.equal(payload.auto_post.status, 'failed');
  assert.match(payload.auto_post.error, /pages_manage_posts/);
  assert.equal(calls.rpc.complete.p_status, 'failed');
  assert.match(calls.rpc.complete.p_provider_error, /pages_manage_posts/);
});

test('auto-post without a verified connection does not post', async () => {
  const { fetcher, calls } = makeFetcher({
    subscription: subscriber, shareChoices: autoChoice, connection: [],
  });
  const result = await routePublishRequest(
    publishRequest(draftBody({ target_id: '111' }), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.review_status, 'queued');
  assert.equal(payload.auto_post.status, 'failed');
  assert.match(payload.auto_post.error, /Connect this provider first/);
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 0);
});

test('already-handled draft never auto-posts again', async () => {
  const { fetcher, calls } = makeFetcher({
    subscription: subscriber, shareChoices: autoChoice,
    draftReviewStatus: 'acknowledged',
  });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  assert.equal((await json(result)).auto_post.status, 'already_handled');
  assert.equal(calls.graph.length, 0);
});

test('the publish migration records receipts and gates agent drafts on share choice', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/20261128180300_ifund_publish_receipts.sql', import.meta.url), 'utf8');
  assert.match(migration, /create table if not exists public\.ifund_publish_receipts/);
  assert.match(migration, /unique\(owner_id, operation_id\)/);
  assert.match(migration, /status text not null default 'pending' check \(status in \('pending', 'posted', 'failed'\)\)/);
  assert.match(migration, /create or replace function public\.ifund_publish_claim/);
  assert.match(migration, /create or replace function public\.ifund_publish_complete/);
  assert.match(migration, /create or replace function public\.ifund_my_publish_receipts/);
  assert.match(migration, /create or replace function public\.ifund_submit_post_draft/);
  assert.match(migration, /Agent drafting is off for this provider/);
  assert.match(migration, /post_draft_/);
  assert.match(migration, /grant execute on function public\.ifund_publish_claim.*to service_role/);
  assert.match(migration, /grant execute on function public\.ifund_my_publish_receipts\(\) to authenticated/);
  assert.match(migration, /grant execute on function public\.ifund_submit_post_draft\(uuid, text, text, text, text\) to authenticated/);
  assert.match(migration, /revoke all privileges on table public\.ifund_publish_receipts from public, anon, authenticated/);
  assert.match(migration, /No auto-post/);
});

test('trial Premium does not auto-post; drafts queue for review', async () => {
  const { fetcher, calls } = makeFetcher({ subscription: trialMember, shareChoices: autoChoice });
  const result = await routePublishRequest(
    publishRequest(draftBody(), '/api/publish/drafts'), env, fetcher);
  assert.equal(result.status, 200);
  const payload = await json(result);
  assert.equal(payload.auto_post.status, 'queued_for_review');
  assert.equal(calls.graph.filter((call) => call.url.includes('/feed')).length, 0);
});

test('the auto-post migration gates opt-in on premium entitlement', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/20261214230000_ifund_tier_access_14day_trial.sql', import.meta.url), 'utf8');
  assert.match(migration, /ifund_resolve_access\(\)/);
  assert.match(migration, /Auto-posting is a Premium feature for paid subscribers/);
  assert.match(migration, /p_provider not in \('facebook','facebook_pages'\)/);
  assert.match(migration, /p_choice not in \('manual','draft','review','off','auto'\)/);
  assert.match(migration, /grant execute on function public\.ifund_set_share_choice\(text,text\) to authenticated/);
});


test('provider acceptance without persisted receipt is not reported as success', async () => {
  const { fetcher, calls } = makeFetcher({ receiptCompletion: false });
  const result = await routePublishRequest(publishRequest(validBody()), env, fetcher);
  assert.equal(result.status, 503);
  const payload = await json(result);
  assert.equal(payload.status, 'completion_unverified');
  assert.equal(payload.receipt_recorded, false);
  assert.equal(calls.graph.filter(call => call.url.includes('/111/feed')).length, 1);
});

test('scheduled dispatch refuses disabled publishing before claiming rows', async () => {
  const { IFUND_PUBLISH_ENABLED, ...disabledEnv } = env;
  const { fetcher } = makeFetcher({ subscription: subscriber });
  const result = await routePublishRequest(publishRequest({}, '/api/publish/scheduled/dispatch'), disabledEnv, fetcher);
  assert.equal(result.status, 503);
});

test('scheduled dispatch refuses lapsed or trial entitlement before claiming rows', async () => {
  const { fetcher } = makeFetcher({ subscription: trialMember });
  const result = await routePublishRequest(publishRequest({}, '/api/publish/scheduled/dispatch'), env, fetcher);
  assert.equal(result.status, 403);
});

test('existing pending receipt never reaches provider; incompatible receipt denied', async () => {
  const baseReceipt={id:'c1',owner_id:uid,provider:'facebook_pages',operation_id:operationId,
    campaign_id:null,target_id:'111',post_text:'hello',post_link:'https://interplanetaryfund.com/campaign/abc',
    draft_id:null,status:'pending',claimed_new:false};
  for(const receipt of [baseReceipt,{...baseReceipt,claimed_new:undefined},{...baseReceipt,claimed_new:true,owner_id:'other'},{...baseReceipt,claimed_new:true,post_text:'changed'}]){
    const {fetcher,calls}=makeFetcher({claimReceipt:receipt});
    const result=await routePublishRequest(publishRequest(validBody()),env,fetcher);
    assert.equal(result.status,409);
    assert.equal(calls.graph.filter(x=>x.url.includes('/feed')).length,0);
    assert.equal(calls.rpc.complete,undefined);
  }
});
test('unknown provider outcome never becomes failed or eligible for blind retry',async()=>{
  const {fetcher,calls}=makeFetcher({feedTimeout:true});
  const result=await routePublishRequest(publishRequest(validBody()),env,fetcher);
  assert.equal(result.status,503);
  assert.equal((await json(result)).status,'completion_unverified');
  assert.equal(calls.rpc.complete,undefined);
  assert.equal(calls.graph.filter(x=>x.url.includes('/feed')).length,1);
});

test('a saved provider reference for another page is not publication evidence', async () => {
  const {fetcher,calls}=makeFetcher({claimReceipt:{
    id:'c1',owner_id:uid,provider:'facebook_pages',operation_id:operationId,
    campaign_id:null,target_id:'111',post_text:'hello',post_link:'https://interplanetaryfund.com/campaign/abc',
    draft_id:null,status:'posted',provider_post_id:'222_777',
  }});
  const result=await routePublishRequest(publishRequest(validBody()),env,fetcher);
  assert.equal(result.status,409);
  assert.equal((await json(result)).status,'completion_unverified');
  assert.equal(calls.graph.filter(x=>x.url.includes('/feed')).length,0);
});

test('raw provider error messages are not returned or persisted',async()=>{
  const fixture=makeFetcher();
  const fetcher=async(url,options)=>{
    if(String(url).includes('/111/feed')) return Response.json({error:{code:200,message:'credential-canary'}},{status:400});
    return fixture.fetcher(url,options);
  };
  const result=await routePublishRequest(publishRequest(validBody()),env,fetcher);
  assert.equal(result.status,502);
  assert.doesNotMatch(await result.text(),/credential-canary/);
  assert.doesNotMatch(JSON.stringify(fixture.calls.rpc.complete),/credential-canary/);
});

test('scheduled dispatch does not queue a terminal failed operation for retry',async()=>{
  const row={id:draftId,operation_id:operationId,provider:'facebook_pages',target_id:'111',
    text:'hello',link:null,campaign_id:campaignId,attempts:1};
  const {fetcher,calls}=makeFetcher({subscription:subscriber,dueRows:[row],feedError:true});
  const response=await routePublishRequest(publishRequest({},'/api/publish/scheduled/dispatch'),env,fetcher);
  assert.equal(response.status,200);
  assert.equal((await json(response)).dispatched[0].status,'failed');
  assert.equal(calls.rpc.scheduledComplete.p_status,'failed');
});

test('scheduled dispatch does not complete or requeue unknown provider outcome',async()=>{
  const row={id:draftId,operation_id:operationId,provider:'facebook_pages',target_id:'111',
    text:'hello',link:null,campaign_id:campaignId,attempts:1};
  const {fetcher,calls}=makeFetcher({subscription:subscriber,dueRows:[row],feedTimeout:true});
  const response=await routePublishRequest(publishRequest({},'/api/publish/scheduled/dispatch'),env,fetcher);
  assert.equal(response.status,200);
  assert.equal((await json(response)).dispatched[0].status,'completion_unverified');
  assert.equal(calls.rpc.scheduledComplete,undefined);
});
