// Member-initiated publishing to connected platforms.
//
// This is the publish contract: one provider-agnostic router plus one adapter
// per platform. It reuses the OAuth gateway (worker/oauth.js) for member
// authentication, the encrypted token vault, and token refresh — there is no
// second vault and no second authorization model here.
//
// What this service does:
// - Manual posting: a signed-in member posts text (+ an optional link) to one
//   of their own connected Pages/accounts, right now, from the Connections
//   composer. Every post is the member's own explicit action.
// - Agent drafts: an agent may submit a post draft into the existing
//   EditorialAgentQueue, but only for providers whose share choice is
//   'draft' or 'review'. The draft RPC enforces the choice server-side.
// - Receipts: every publish attempt is recorded in ifund_publish_receipts
//   (claim a pending receipt by operation_id, then complete it), so a retry
//   with the same operation_id returns the stored receipt instead of
//   posting twice.
//
// What this service deliberately does NOT do:
// - No auto-posting and no scheduling. Agent automation is a Premium feature
//   whose owner decision is still open; until it is decided, publishing
//   happens only when the member presses Post (here, or on a queued draft).
// - No credential invention: when a provider has no bound client
//   credentials, every route fails closed with an honest 503, the same
//   readiness pattern as the OAuth start endpoint.
//
// Token handling: tokens are loaded through loadUsableProviderToken (refresh
// when expired) and are never returned to the browser, never logged, and
// never stored anywhere except the existing encrypted vault.

import { response } from './reads.js';
import {
  CANONICAL_SUPABASE_URL,
  activeOAuthAccount,
  loadUsableProviderToken,
  providerConfig,
  supabaseRequest,
} from './oauth.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_TYPE = /^application\/json(?:\s*;|\s*$)/i;
const GRAPH_API = 'https://graph.facebook.com/v26.0';
const MAX_TEXT_LENGTH = 2000;
const MAX_LINK_LENGTH = 2000;
const DRAFT_AGENTS = Object.freeze(['story', 'echo', 'polaris', 'nexus', 'orbit']);

function publishEnabled(env) {
  return env.IFUND_PUBLISH_ENABLED === 'enabled';
}

async function readJsonBody(request, maxBytes = 8192) {
  if (!JSON_TYPE.test(request.headers.get('content-type') || '')) {
    throw new Error('Publish requests must use JSON.');
  }
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error('Publish request body was too large.');
  }
  if (!request.body) throw new Error('Publish request body is empty.');
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Error('Publish request body was too large.');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  const data = JSON.parse(new TextDecoder().decode(merged));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Publish request body was invalid.');
  }
  return data;
}

// POST routes require an exact same-origin Origin on https, mirroring the
// OAuth disconnect handler. GET routes accept a same-origin fetch without an
// Origin header (the Sec-Fetch-Site fallback mirrors the OAuth readiness
// endpoint).
function postOriginAllowed(request) {
  const url = new URL(request.url);
  return url.protocol === 'https:' && request.headers.get('origin') === url.origin;
}
function getOriginAllowed(request) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (!origin) return request.headers.get('Sec-Fetch-Site') !== 'cross-site';
  return origin === url.origin;
}

function validLink(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_LINK_LENGTH) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function shapeKeys(body, allowed) {
  return body && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).every((key) => allowed.includes(key));
}

export function validatePublishInput(body) {
  if (!shapeKeys(body, ['operation_id', 'provider', 'target_id', 'text', 'link', 'campaign_id', 'draft_id'])) {
    throw new Error('Choose a connected platform, a posting target, and post text.');
  }
  if (!UUID.test(body.operation_id || '')) {
    throw new Error('A valid post reference is required.');
  }
  if (typeof body.provider !== 'string' || !Object.hasOwn(PUBLISH_ADAPTERS, body.provider)) {
    throw new Error('Choose a supported provider.');
  }
  if (typeof body.target_id !== 'string' || !body.target_id.trim() || body.target_id.length > 128) {
    throw new Error('Choose which Page or account to post to.');
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > MAX_TEXT_LENGTH) {
    throw new Error('Post text must be between 1 and 2000 characters.');
  }
  if (body.link != null && body.link !== '' && !validLink(body.link)) {
    throw new Error('A shared link must be a valid https address.');
  }
  if (body.campaign_id != null && !UUID.test(body.campaign_id)) {
    throw new Error('Choose a valid campaign for this post.');
  }
  if (body.draft_id != null && !UUID.test(body.draft_id)) {
    throw new Error('Choose a valid draft for this post.');
  }
  return {
    operation_id: body.operation_id,
    provider: body.provider,
    target_id: body.target_id.trim(),
    text,
    link: typeof body.link === 'string' && body.link ? body.link : null,
    campaign_id: body.campaign_id || null,
    draft_id: body.draft_id || null,
  };
}

export function validateDraftInput(body) {
  if (!shapeKeys(body, ['provider', 'campaign_id', 'text', 'link', 'lead_agent'])) {
    throw new Error('Choose a provider, a campaign, and draft text.');
  }
  if (typeof body.provider !== 'string' || !Object.hasOwn(PUBLISH_ADAPTERS, body.provider)) {
    throw new Error('Choose a supported provider.');
  }
  if (!UUID.test(body.campaign_id || '')) {
    throw new Error('Choose a valid campaign for this draft.');
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > MAX_TEXT_LENGTH) {
    throw new Error('Draft text must be between 1 and 2000 characters.');
  }
  if (body.link != null && body.link !== '' && !validLink(body.link)) {
    throw new Error('A shared link must be a valid https address.');
  }
  if (body.lead_agent != null && !DRAFT_AGENTS.includes(body.lead_agent)) {
    throw new Error('Choose a valid agent for this draft.');
  }
  return {
    provider: body.provider,
    campaign_id: body.campaign_id,
    text,
    link: typeof body.link === 'string' && body.link ? body.link : null,
    lead_agent: body.lead_agent || 'echo',
  };
}

// Read a provider JSON body with a size cap. Unlike the OAuth limitedJson
// helper this does not require a 2xx status, because Graph error bodies
// carry the reason a post was refused.
async function readProviderJson(res, maxBytes = 32768) {
  if (!res.body) throw new Error('Provider returned an empty response.');
  const reader = res.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Error('Provider response was too large.');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  const data = JSON.parse(new TextDecoder().decode(merged));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Provider returned an invalid response.');
  }
  return data;
}

function graphErrorMessage(data) {
  const message = data?.error?.message;
  return typeof message === 'string' && message ? message.slice(0, 200) : '';
}

async function graphFetch(path, token, fetcher, options = {}) {
  return fetcher(GRAPH_API + path, {
    ...options,
    headers: {
      authorization: 'Bearer ' + token,
      accept: 'application/json',
      ...(options.headers || {}),
    },
    redirect: 'manual',
    signal: options.signal || AbortSignal.timeout(10000),
  });
}

const PAGE_TASKS = Object.freeze(['CREATE_CONTENT', 'MANAGE']);

export async function listFacebookPageTargets(userToken, fetcher) {
  const res = await graphFetch('/me/accounts?fields=id,name,access_token,tasks&limit=100', userToken, fetcher);
  const data = await readProviderJson(res);
  if (!res.ok) {
    const message = graphErrorMessage(data);
    const error = new Error(message || 'Facebook could not list your Pages.');
    error.code = data?.error?.code === 190 ? 'reconnect' : 'provider';
    error.providerMessage = message;
    throw error;
  }
  return (Array.isArray(data.data) ? data.data : [])
    .filter((page) => page?.id && page?.name && Array.isArray(page.tasks) &&
      page.tasks.some((task) => PAGE_TASKS.includes(task)))
    .map((page) => ({ id: String(page.id), name: String(page.name), accessToken: String(page.access_token || '') }))
    .filter((page) => page.accessToken);
}

export function facebookPostUrl(providerPostId) {
  const match = /^(\d+)_(\d+)$/.exec(providerPostId || '');
  if (!match) return null;
  return 'https://www.facebook.com/' + match[1] + '/posts/' + match[2];
}

export async function publishToFacebookPage({ userToken, pageId, text, link }, fetcher) {
  const targets = await listFacebookPageTargets(userToken, fetcher);
  const target = targets.find((page) => page.id === pageId);
  if (!target) {
    const error = new Error('That Page is not available to post to. Choose a Page you manage with posting access.');
    error.code = 'target';
    throw error;
  }
  const form = new URLSearchParams({ message: text });
  if (link) form.set('link', link);
  const res = await graphFetch('/' + encodeURIComponent(pageId) + '/feed', target.accessToken, fetcher, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = await readProviderJson(res);
  if (!res.ok || typeof data.id !== 'string' || !data.id) {
    const message = graphErrorMessage(data);
    const error = new Error(message || 'Facebook did not accept this post.');
    error.code = data?.error?.code === 190 ? 'reconnect' : 'provider';
    error.providerMessage = message;
    throw error;
  }
  return { providerPostId: data.id, postUrl: facebookPostUrl(data.id) };
}

export const PUBLISH_ADAPTERS = Object.freeze({
  facebook_pages: Object.freeze({
    displayName: 'Facebook Pages',
    publishScope: 'pages_manage_posts',
    publish: publishToFacebookPage,
    listTargets: listFacebookPageTargets,
  }),
});

async function memberRpc(env, account, rpc, body, fetcher) {
  const res = await fetcher(env.SUPABASE_URL + '/rest/v1/rpc/' + rpc, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      authorization: 'Bearer ' + account.jwt,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

async function loadConnection(env, account, provider, fetcher) {
  const query = new URLSearchParams({
    select: 'provider,status,verified_at',
    owner_id: 'eq.' + account.uid,
    provider: 'eq.' + provider,
    limit: '1',
  });
  const res = await supabaseRequest(env, 'ifund_connections?' + query.toString(), {}, fetcher);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  return rows[0];
}

async function loadDraft(env, account, draftId, fetcher) {
  const query = new URLSearchParams({
    select: 'id,owner_id,finding_id,review_status',
    id: 'eq.' + draftId,
    limit: '1',
  });
  const res = await supabaseRequest(env, 'ifund_editorial_agent_reviews?' + query.toString(), {}, fetcher);
  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  return rows[0];
}

function receiptResponse(receipt) {
  return {
    provider: receipt.provider,
    operation_id: receipt.operation_id,
    status: receipt.status,
    target_id: receipt.target_id,
    campaign_id: receipt.campaign_id,
    provider_post_id: receipt.provider_post_id,
    post_url: receipt.provider_post_id ? facebookPostUrl(receipt.provider_post_id) : null,
    error: receipt.provider_error || null,
    created_at: receipt.created_at,
  };
}

async function claimReceipt(env, account, input, fetcher) {
  const res = await supabaseRequest(env, 'rpc/ifund_publish_claim', {
    method: 'POST',
    body: JSON.stringify({
      p_owner_id: account.uid,
      p_operation_id: input.operation_id,
      p_provider: input.provider,
      p_campaign_id: input.campaign_id,
      p_target_id: input.target_id,
      p_text: input.text,
      p_link: input.link,
      p_draft_id: input.draft_id,
    }),
  }, fetcher);
  // PostgREST returns a one-row array for a RETURNS TABLE function.
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] || null : rows;
}

async function completeReceipt(env, account, input, status, providerPostId, providerError, fetcher) {
  try {
    const res = await supabaseRequest(env, 'rpc/ifund_publish_complete', {
      method: 'POST',
      body: JSON.stringify({
        p_owner_id: account.uid,
        p_operation_id: input.operation_id,
        p_status: status,
        p_provider_post_id: providerPostId,
        p_provider_error: providerError,
        p_draft_id: input.draft_id,
      }),
    }, fetcher);
    return (await res.json()) === true;
  } catch {
    return false;
  }
}

export async function routePublishRequest(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/publish/readiness') {
    if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
    if (!getOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    if (env.SUPABASE_URL !== CANONICAL_SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
      return response(503, { enabled: false, providers: {}, error: 'Supabase member authentication is not configured.' });
    }
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before checking publishing readiness.' });
    const providers = Object.fromEntries(
      Object.keys(PUBLISH_ADAPTERS).map((name) => [name, publishEnabled(env) && !!providerConfig(name, env)]),
    );
    return response(200, { enabled: publishEnabled(env), providers });
  }

  const targetsMatch = /^\/api\/publish\/([a-z_]+)\/targets$/.exec(path);
  if (targetsMatch) {
    const provider = targetsMatch[1];
    if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
    if (!getOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    if (!Object.hasOwn(PUBLISH_ADAPTERS, provider)) return response(404, { error: 'Provider not supported.' });
    if (!publishEnabled(env)) return response(503, { error: 'Posting from iFund is not enabled yet.' });
    const config = providerConfig(provider, env);
    if (!config) return response(503, { error: 'This provider is not set up yet. IFund still needs to register its app and connect it here.' });
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before listing posting targets.' });
    try {
      const loaded = await loadUsableProviderToken(provider, account, config, env, fetcher);
      if (!loaded.grantedScopes.includes(PUBLISH_ADAPTERS[provider].publishScope)) {
        return response(409, { error: 'The provider did not grant IFund permission to publish. Reconnect and approve the permission.' });
      }
      const targets = await PUBLISH_ADAPTERS[provider].listTargets(loaded.accessToken, fetcher);
      return response(200, {
        provider,
        targets: targets.map(({ id, name }) => ({ id, name })),
      });
    } catch (e) {
      if (e?.code === 'not_found') return response(409, { error: 'Connect this provider first, then return here to post.' });
      if (e?.code === 'reconnect') return response(409, { error: 'The provider connection needs to be reconnected.' });
      return response(503, { error: 'Posting targets could not be loaded.' });
    }
  }

  if (path === '/api/publish/drafts') {
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    if (!postOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    if (!publishEnabled(env)) return response(503, { error: 'Posting from iFund is not enabled yet.' });
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before submitting a post draft.' });
    let input;
    try {
      input = validateDraftInput(await readJsonBody(request));
    } catch (e) {
      return response(400, { error: e.message });
    }
    if (!providerConfig(input.provider, env)) {
      return response(503, { error: 'This provider is not set up yet. IFund still needs to register its app and connect it here.' });
    }
    const result = await memberRpc(env, account, 'ifund_submit_post_draft', {
      p_campaign_id: input.campaign_id,
      p_provider: input.provider,
      p_text: input.text,
      p_link: input.link,
      p_lead_agent: input.lead_agent,
    }, fetcher);
    if (!result.ok || !Array.isArray(result.data) || result.data.length !== 1) {
      const message = typeof result.data?.message === 'string' ? result.data.message : '';
      if (message.includes('Agent drafting')) return response(409, { error: message });
      if (message.includes('Active account')) return response(401, { error: 'Sign in before submitting a post draft.' });
      return response(400, { error: message || 'This draft could not be queued for review.' });
    }
    return response(200, result.data[0]);
  }

  if (path !== '/api/publish') return response(404, { error: 'Not found.' });
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
  if (!postOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
  if (!publishEnabled(env)) return response(503, { error: 'Posting from iFund is not enabled yet.' });
  const account = await activeOAuthAccount(request, env, fetcher);
  if (!account) return response(401, { error: 'Sign in before posting.' });
  let input;
  try {
    input = validatePublishInput(await readJsonBody(request));
  } catch (e) {
    return response(400, { error: e.message });
  }
  const adapter = PUBLISH_ADAPTERS[input.provider];
  const config = providerConfig(input.provider, env);
  if (!config) {
    return response(503, { error: 'This provider is not set up yet. IFund still needs to register its app and connect it here.' });
  }

  // A queued draft is the member's approval record: it must exist, belong to
  // this member, be a post draft, and still be queued. A failed post leaves
  // the draft queued so the member can retry it.
  if (input.draft_id) {
    const draft = await loadDraft(env, account, input.draft_id, fetcher);
    if (!draft || draft.owner_id !== account.uid || !String(draft.finding_id || '').startsWith('post_draft_')) {
      return response(404, { error: 'This draft was not found.' });
    }
    if (draft.review_status !== 'queued') {
      return response(409, { error: 'This draft was already handled.' });
    }
  }

  // The persistent-link agreement is the ifund_connections row: connected
  // with a verified_at timestamp. A token row alone does not prove the
  // member agreed to keep the account linked.
  const connection = await loadConnection(env, account, input.provider, fetcher);
  if (!connection || connection.status !== 'connected' || !connection.verified_at) {
    return response(409, { error: 'Connect this provider first, then review the authorization request before posting.' });
  }

  let loaded;
  try {
    loaded = await loadUsableProviderToken(input.provider, account, config, env, fetcher);
  } catch (e) {
    if (e?.code === 'not_found') return response(409, { error: 'No saved provider connection was found.' });
    if (e?.code === 'reconnect') return response(409, { error: 'The provider connection needs to be reconnected.' });
    return response(503, { error: 'The provider connection could not be checked.' });
  }
  if (!loaded.grantedScopes.includes(adapter.publishScope)) {
    return response(409, { error: 'The provider did not grant IFund permission to publish. Reconnect and approve the permission.' });
  }

  // Claim the receipt before calling the provider: a retry with the same
  // operation_id returns the stored receipt instead of posting twice.
  let receipt;
  try {
    receipt = await claimReceipt(env, account, input, fetcher);
  } catch {
    return response(503, { error: 'Posting records are not available yet.' });
  }
  if (!receipt || typeof receipt !== 'object') {
    return response(503, { error: 'Posting records are not available yet.' });
  }
  if (receipt.status === 'posted') return response(200, receiptResponse(receipt));
  if (receipt.status === 'failed') {
    return response(502, { ...receiptResponse(receipt), error: receipt.provider_error || 'The earlier post attempt failed.' });
  }
  if (receipt.status !== 'pending') {
    return response(409, { error: 'A post with this reference is already in progress.' });
  }

  let published;
  try {
    // The claimed receipt is the canonical payload: a retry with the same
    // operation_id posts exactly what was claimed, never different content.
    published = await adapter.publish({
      userToken: loaded.accessToken,
      pageId: receipt.target_id,
      text: receipt.post_text,
      link: receipt.post_link,
    }, fetcher);
  } catch (e) {
    const providerError = e?.code === 'reconnect'
      ? 'The provider connection needs to be reconnected.'
      : e?.code === 'target'
        ? e.message
        : e?.providerMessage || e?.message || 'The provider did not accept this post.';
    await completeReceipt(env, account, input, 'failed', null, providerError.slice(0, 200), fetcher);
    if (e?.code === 'reconnect' || e?.code === 'target') return response(409, { error: providerError });
    return response(502, { error: providerError });
  }
  const recorded = await completeReceipt(env, account, input, 'posted', published.providerPostId, null, fetcher);
  return response(200, {
    ...receiptResponse({
      ...receipt,
      status: 'posted',
      provider_post_id: published.providerPostId,
    }),
    post_url: published.postUrl,
    receipt_recorded: recorded,
  });
}
