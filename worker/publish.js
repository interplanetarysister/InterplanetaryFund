// Member-initiated publishing to connected platforms.
//
// This is the publish contract: one provider-agnostic router plus one adapter
// per platform. It reuses the OAuth gateway (worker/oauth.js) for member
// authentication, the encrypted token vault, and token refresh — there is no
// second vault and no second authorization model here.
//
// What this service does:
// - Manual posting (every member, free): a signed-in member posts text
//   (+ an optional link) to one of their own connected Pages/accounts, right
//   now, from the Connections composer. Every post is the member's own
//   explicit action.
// - Agent drafts (every member, free): an agent may submit a post draft into
//   the existing EditorialAgentQueue for providers whose share choice is
//   'draft' or 'review'. The draft queues for the member's per-post approval;
//   nothing is published until the member presses Post. The draft RPC
//   enforces the choice server-side.
// - Agent auto-posting (Premium, owner decision 2026-12-13): when the share
//   choice is 'auto', the draft is published on submit — but only when the
//   campaign owner is a paid subscriber (authoritative server-side
//   entitlement, see loadSubscriptionAccess), has explicitly opted into
//   'auto' for that provider, and has a verified connected provider with the
//   publish scope. The opt-in is the member's standing authorization; it can
//   be revoked at any time by changing the share choice. A lapsed
//   subscription degrades 'auto' back to review-queue drafting, and an
//   explicit auto/schedule attempt by a non-subscriber fails closed.
// - Receipts: every publish attempt is recorded in ifund_publish_receipts
//   (claim a pending receipt by operation_id, then complete it), so a retry
//   with the same operation_id returns the stored receipt instead of
//   posting twice.
//
// What this service deliberately does NOT do:
// - Scheduling (Premium): scheduled_at queues into ifund_scheduled_posts;
//   due rows are claimed and published through executePublish/receipts by
//   the member-session dispatch route (POST /api/publish/scheduled/dispatch),
//   triggered from the composer/inbox. No fake queueing.
// - No credential invention: when a provider has no bound client
//   credentials, every route fails closed with an honest 503, the same
//   readiness pattern as the OAuth start endpoint.
//
// Token handling: tokens are loaded through loadUsableProviderToken (refresh
// when expired) and are never returned to the browser, never logged, and
// never stored anywhere except the existing encrypted vault.

import { response, executiveServiceHeaders } from './reads.js';
import { classifyMemberAccess } from './agents/goalKnowledge.js';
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
const DRAFT_AGENTS = Object.freeze(['story', 'echo', 'polaris', 'nexus', 'orbit', 'forge', 'pulse', 'link', 'discover', 'reach']);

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
  if (!shapeKeys(body, ['provider', 'campaign_id', 'text', 'link', 'lead_agent',
    'operation_id', 'target_id', 'auto', 'scheduled_at'])) {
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
  if (body.operation_id != null && !UUID.test(body.operation_id)) {
    throw new Error('A valid post reference is required.');
  }
  if (body.target_id != null &&
      (typeof body.target_id !== 'string' || !body.target_id.trim() || body.target_id.length > 128)) {
    throw new Error('Choose which Page or account to post to.');
  }
  if (body.auto != null && typeof body.auto !== 'boolean') {
    throw new Error('Choose whether this draft should auto-post.');
  }
  if (body.scheduled_at != null &&
      (typeof body.scheduled_at !== 'string' || !body.scheduled_at.trim() ||
       body.scheduled_at.length > 64 || Number.isNaN(Date.parse(body.scheduled_at)))) {
    throw new Error('Choose a valid scheduled time.');
  }
  return {
    provider: body.provider,
    campaign_id: body.campaign_id,
    text,
    link: typeof body.link === 'string' && body.link ? body.link : null,
    lead_agent: body.lead_agent || 'echo',
    operation_id: body.operation_id || null,
    target_id: typeof body.target_id === 'string' && body.target_id.trim()
      ? body.target_id.trim() : null,
    auto: body.auto === true,
    scheduled_at: typeof body.scheduled_at === 'string' && body.scheduled_at.trim()
      ? body.scheduled_at.trim() : null,
  };
}

// Share choices are saved from the Connections catalog, whose Facebook tile
// id is 'facebook', while the publish provider id is 'facebook_pages'. The
// draft RPC and this lookup both accept either key so the member's saved
// choice is the one that gates drafting/auto-posting.
export const SHARE_CHOICE_ALIASES = Object.freeze({
  facebook_pages: Object.freeze(['facebook_pages', 'facebook']),
});

// Deterministic operation_id for an auto-posted draft: an agent retry of the
// identical draft claims the same receipt instead of posting twice. A retry
// after a provider failure uses a new operation_id (the member posting the
// queued draft from the review queue already does this).
export async function deriveAutoOperationId({ ownerId, provider, campaignId, targetId, text, link }) {
  const material = ['ifund-auto-post', ownerId, provider, campaignId, targetId, text, link || ''].join('|');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material)));
  const hex = [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-5' + hex.slice(13, 16) +
    '-' + ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16) + hex.slice(17, 20) +
    '-' + hex.slice(20, 32);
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
  const code = data?.error?.code;
  if (code === 190) return 'The provider connection needs to be reconnected.';
  if (code === 200 || code === 10) return 'Facebook refused the pages_manage_posts permission.';
  return '';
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
  let targets;
  try { targets = await listFacebookPageTargets(userToken, fetcher); }
  catch (error) { throw Object.assign(error, { definiteRejection: true }); }
  const target = targets.find((page) => page.id === pageId);
  if (!target) {
    const error = new Error('That Page is not available to post to. Choose a Page you manage with posting access.');
    error.code = 'target';
    error.definiteRejection = true;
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
    // A timeout, invalid success body or server error may have accepted the
    // post. Only a structured 4xx refusal is considered safe to retry.
    error.definiteRejection = res.status >= 400 && res.status < 500 && !!data?.error;
    throw error;
  }
  if (!facebookPostUrl(data.id) || !data.id.startsWith(pageId + '_'))
    throw new Error('Provider returned an unverifiable post reference.');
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

// Authoritative paid-subscriber check through the single tier resolver:
// ifund_resolve_access() read with the member's own JWT. Auto-posting is a
// paid Premium feature (trial excluded); admin is eligible. Any read
// failure -- including the resolver not being deployed yet -- fails CLOSED
// to free, so drafts queue for review instead of posting. A
// client-supplied tier/subscriber claim is never read.
async function loadSubscriptionAccess(env, account, fetcher) {
  try {
    const result = await memberRpc(env, account, 'ifund_resolve_access', {}, fetcher);
    if (!result.ok || !result.data || typeof result.data !== 'object')
      return classifyMemberAccess(null);
    const access = result.data;
    return {
      kind: access.admin_granted === true ? 'admin'
        : access.features?.auto_post === true ? 'subscriber' : 'free',
      eligible: access.features?.auto_post === true,
      tier: typeof access.internal_tier === 'string' ? access.internal_tier : 'free',
      level: Number.isInteger(access.level) ? access.level : 0,
      verified: true,
    };
  } catch {
    return classifyMemberAccess(null);
  }
}

// The member's saved share choice for a publish provider, read through the
// member-scoped RPC (auth.uid() inside), accepting the catalog alias key.
async function loadShareChoice(env, account, provider, fetcher) {
  try {
    const result = await memberRpc(env, account, 'ifund_my_share_choices', {}, fetcher);
    if (!result.ok || !Array.isArray(result.data)) return null;
    const keys = SHARE_CHOICE_ALIASES[provider] || [provider];
    const row = result.data.find((entry) => keys.includes(entry?.provider));
    return typeof row?.choice === 'string' ? row.choice : null;
  } catch {
    return null;
  }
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
  const res = await supabaseRequest(env, 'rpc/ifund_publish_claim_v2', {
    method: 'POST',
    body: JSON.stringify({
      p_owner_id: account.uid,
      p_operation_id: input.operation_id,
      p_provider: input.provider,
      p_campaign_id: input.campaign_id,
      p_target_id: input.target_id,
      p_text: input.text,
      p_link: input.link,
      p_draft_id: input.draft_id || null,
    }),
  }, fetcher);
  // PostgREST returns a one-row array for a RETURNS TABLE function.
  const rows = await res.json();
  return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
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
        p_draft_id: input.draft_id || null,
      }),
    }, fetcher);
    return (await res.json()) === true;
  } catch {
    return false;
  }
}

// Auto-post target: the agent may name one; otherwise a single eligible
// Page is unambiguous. Zero or several Pages means the member chooses in
// the review queue — never a guessed target.
async function resolveAutoTarget(env, account, input, fetcher) {
  const config = providerConfig(input.provider, env);
  if (!config) return null;
  const connection = await loadConnection(env, account, input.provider, fetcher);
  if (!connection || connection.status !== 'connected' || !connection.verified_at) return null;
  try {
    const loaded = await loadUsableProviderToken(input.provider, account, config, env, fetcher);
    if (!loaded.grantedScopes.includes(PUBLISH_ADAPTERS[input.provider].publishScope)) return null;
    const targets = await PUBLISH_ADAPTERS[input.provider].listTargets(loaded.accessToken, fetcher);
    return targets.length === 1 ? targets[0].id : null;
  } catch {
    return null;
  }
}

// Shared publish core for manual posting and Premium auto-posting: verified
// connection, publish scope, receipt claimed BEFORE the provider call, then
// the adapter. Returns a Response; the caller decides how to present it.
async function executePublish(env, account, input, fetcher) {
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
  if (receipt.owner_id !== account.uid || receipt.provider !== input.provider ||
      receipt.campaign_id !== (input.campaign_id || null) || receipt.target_id !== input.target_id ||
      receipt.post_text !== input.text || receipt.post_link !== (input.link || null) ||
      receipt.draft_id !== (input.draft_id || null))
    return response(409, { error: 'The post reference does not match the approved payload.' });
  if (receipt.status === 'posted' && facebookPostUrl(receipt.provider_post_id) &&
      receipt.provider_post_id.startsWith(receipt.target_id + '_'))
    return response(200, { ...receiptResponse(receipt), receipt_recorded: true });
  if (receipt.status === 'failed') {
    return response(502, { ...receiptResponse(receipt), error: receipt.provider_error || 'The earlier post attempt failed.' });
  }
  if (receipt.status !== 'pending' || receipt.claimed_new !== true || receipt.operation_id !== input.operation_id) {
    return response(409, { error: 'An earlier post attempt may be in progress. Check the provider and saved receipt before trying again.', status: 'completion_unverified', receipt_recorded: false });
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
    if (e?.definiteRejection !== true)
      return response(503, {error:'The provider outcome could not be verified. Check the provider before attempting another post.',status:'completion_unverified',receipt_recorded:false});
    const providerError = e?.code === 'reconnect'
      ? 'The provider connection needs to be reconnected.'
      : e?.code === 'target'
        ? e.message
        : e?.providerMessage || 'The provider did not accept this post.';
    const failedRecorded = await completeReceipt(env, account, input, 'failed', null, providerError.slice(0, 200), fetcher);
    if (!failedRecorded) return response(503,{error:'The refusal could not be verified in saved receipts. Check before retrying.',status:'completion_unverified',receipt_recorded:false});
    if (e?.code === 'reconnect' || e?.code === 'target') return response(409, { error: providerError, status: 'failed', receipt_recorded: true });
    return response(502, { error: providerError, status: 'failed', receipt_recorded: true });
  }
  const recorded = await completeReceipt(env, account, input, 'posted', published.providerPostId, null, fetcher);
  if (!recorded) return response(503, {
    error: 'The provider accepted the post, but IFund could not verify its saved receipt. Check the provider before attempting another post.',
    status: 'completion_unverified', receipt_recorded: false,
  });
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

export async function routePublishRequest(request, env, fetcher = fetch, principal = null) {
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
    // Auto-post capability is reported truthfully per provider: it needs the
    // publish flag AND bound/approved provider credentials, and per member
    // it additionally needs a paid subscription plus the 'auto' share
    // choice opt-in. Scheduling does not exist yet and is reported as such.
    const [access, shareChoices] = await Promise.all([
      loadSubscriptionAccess(env, account, fetcher),
      Promise.all(Object.keys(PUBLISH_ADAPTERS).map(async (name) =>
        [name, await loadShareChoice(env, account, name, fetcher)])),
    ]);
    return response(200, {
      enabled: publishEnabled(env),
      providers,
      auto_post: {
        providers: { ...providers },
        premium_required: true,
        scheduling: true,
      },
      member: {
        subscription_eligible: access.eligible,
        share_choices: Object.fromEntries(shareChoices),
      },
    });
  }

  const targetsMatch = /^\/api\/publish\/([a-z_]+)\/targets$/.exec(path);
  if (targetsMatch) {
    const provider = targetsMatch[1];
    if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
    if (!getOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    if (!Object.hasOwn(PUBLISH_ADAPTERS, provider)) return response(404, { error: 'Provider not supported.' });
    if (!publishEnabled(env)) return response(503, { error: 'Posting from IFund is not enabled yet.' });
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

  if (path === '/api/publish/scheduled' || path === '/api/publish/scheduled/dispatch' || path === '/api/publish/scheduled/cancel') {
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before managing scheduled posts.' });
    if (path === '/api/publish/scheduled' && request.method === 'GET') {
      const r = await memberRpc(env, account, 'ifund_my_scheduled_posts', {}, fetcher);
      return r.ok && Array.isArray(r.data) ? response(200, { scheduled: r.data })
        : response(503, { error: 'Scheduled posts could not be loaded.' });
    }
    if (path === '/api/publish/scheduled' || request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    if (!postOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    let body = {};
    try { body = await readJsonBody(request); } catch { body = {}; }
    if (path.endsWith('/cancel')) {
      if (!UUID.test(body.id || '')) return response(400, { error: 'Choose a scheduled post.' });
      const r = await memberRpc(env, account, 'ifund_cancel_scheduled_post', { p_id: body.id }, fetcher);
      return r.ok && r.data === true ? response(200, { cancelled: true })
        : response(409, { error: 'That scheduled post could not be cancelled.' });
    }
    // Dispatch due rows for this member through the normal publish path.
    if (!publishEnabled(env)) return response(503, { error: 'Posting from IFund is not enabled yet.' });
    const access = await loadSubscriptionAccess(env, account, fetcher);
    if (!access.eligible) return response(403, { error: 'Scheduling requires an active Premium entitlement.' });
    const claimed = await memberRpc(env, account, 'ifund_claim_due_scheduled_posts', { p_limit: 5 }, fetcher);
    if (!claimed.ok || !Array.isArray(claimed.data)) return response(503, { error: 'Scheduled dispatch could not start.' });
    const results = [];
    for (const row of claimed.data) {
      const targetId = row.target_id || await resolveAutoTarget(env, account, row, fetcher);
      let payload = {}; let status = 0;
      if (targetId) {
        const published = await executePublish(env, account, {
          operation_id: row.operation_id, provider: row.provider, target_id: targetId,
          text: row.text, link: row.link, campaign_id: row.campaign_id,
        }, fetcher);
        status = published.status; payload = await published.json().catch(() => ({}));
      }
      // Never automatically retry a provider-accepted post with an uncertain receipt.
      if (payload.status === 'completion_unverified') {
        results.push({ id: row.id, status: 'completion_unverified' });
        continue;
      }
      const posted = status === 200 && payload.status === 'posted';
      const completed = await memberRpc(env, account, 'ifund_complete_scheduled_post', {
        p_id: row.id, p_status: posted ? 'posted' : (payload.status === 'failed' || row.attempts >= 3 ? 'failed' : 'queued'),
        p_provider_post_id: payload.provider_post_id || null,
        p_post_url: payload.post_url || null,
        p_error: posted ? null : (payload.error || 'No posting target resolved.'),
      }, fetcher);
      if (!completed.ok || completed.data !== true) {
        results.push({ id: row.id, status: 'completion_unverified' });
        continue;
      }
      results.push({ id: row.id, status: posted ? 'posted' : (payload.status === 'failed' || row.attempts >= 3 ? 'failed' : 'queued') });
    }
    return response(200, { dispatched: results });
  }

  if (path === '/api/publish/drafts') {
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    // Executive-agent principal (social:draft): queue a review draft for
    // the credential's subject account via the service-role twin RPC.
    // Never auto-posts and never publishes externally — the human
    // go-ahead in the review queue remains the publishing step, whatever
    // share choice or auto flag the request carries.
    if (principal?.exec) {
      if (!publishEnabled(env)) return response(503, { error: 'Posting from IFund is not enabled yet.' });
      let input;
      try {
        input = validateDraftInput(await readJsonBody(request));
      } catch (e) {
        return response(400, { error: e.message });
      }
      if (input.scheduled_at != null)
        return response(501, { error: 'Agent scheduling needs the member scheduling route. Nothing was queued or posted for a later time.' });
      const res = await fetcher(
        env.SUPABASE_URL + '/rest/v1/rpc/ifund_exec_submit_post_draft', {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: executiveServiceHeaders(env),
          body: JSON.stringify({
            p_owner_id: principal.uid,
            p_campaign_id: input.campaign_id,
            p_provider: input.provider,
            p_text: input.text,
            p_link: input.link,
            p_lead_agent: input.lead_agent,
          }),
        }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (!res?.ok || !Array.isArray(data) || data.length !== 1) {
        const message = typeof data?.message === 'string' ? data.message : '';
        if (message.includes('Agent drafting')) return response(409, { error: message });
        return response(400, { error: message || 'This draft could not be queued for review.' });
      }
      return response(200, {
        ...data[0],
        auto_post: { attempted: false, status: 'queued_for_review' },
      });
    }
    if (!postOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
    if (!publishEnabled(env)) return response(503, { error: 'Posting from IFund is not enabled yet.' });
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
    // Premium gate, checked server-side from the authoritative entitlement
    // before anything is queued or posted: an explicit auto/schedule attempt
    // by a non-subscriber fails closed. Free members keep manual posting
    // automation — composer plus agent drafts approved one post at a time.
    const wantsAutomation = input.auto || input.scheduled_at != null;
    const access = wantsAutomation
      ? await loadSubscriptionAccess(env, account, fetcher) : null;
    if (wantsAutomation && !access.eligible) {
      return response(403, {
        error: 'Agent auto-posting and scheduling are Premium features for paid subscribers. ' +
          'On a free account, agent drafts queue for your approval and you post each one yourself.',
      });
    }
    if (input.scheduled_at != null) {
      const op = input.operation_id || crypto.randomUUID();
      const queued = await memberRpc(env, account, 'ifund_schedule_post', {
        p_campaign_id: input.campaign_id, p_provider: input.provider,
        p_target_id: input.target_id, p_text: input.text, p_link: input.link,
        p_scheduled_at: new Date(input.scheduled_at).toISOString(),
        p_operation_id: op,
      }, fetcher);
      if (!queued.ok || queued.data?.ok !== true)
        return response(400, { error: queued.data?.message || 'This post could not be scheduled.' });
      return response(200, { scheduled: queued.data, auto_post: { attempted: false, status: 'scheduled' } });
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
    const draft = result.data[0];
    // Auto-post only when the member opted in ('auto' share choice) AND is
    // currently a paid subscriber. The draft row above is the record either
    // way: on provider failure it stays queued for the member to retry, and
    // a duplicate submission of an already-posted draft never posts twice.
    const choice = await loadShareChoice(env, account, input.provider, fetcher);
    if (choice !== 'auto') {
      return response(200, { ...draft, auto_post: { attempted: false, status: 'queued_for_review' } });
    }
    if (draft.review_status !== 'queued') {
      return response(200, { ...draft, auto_post: { attempted: false, status: 'already_handled' } });
    }
    const memberAccess = access || await loadSubscriptionAccess(env, account, fetcher);
    if (!memberAccess.eligible) {
      return response(200, {
        ...draft,
        auto_post: {
          attempted: false, status: 'queued_for_review',
          error: 'Auto-posting needs an active paid subscription, so this draft queued for your review instead.',
        },
      });
    }
    const targetId = input.target_id || await resolveAutoTarget(env, account, input, fetcher);
    if (!targetId) {
      return response(200, {
        ...draft,
        auto_post: {
          attempted: false, status: 'queued_for_review',
          error: 'Auto-posting needs exactly one connected Page with posting access (or a named target). This draft stays in your review queue.',
        },
      });
    }
    const operationId = input.operation_id || await deriveAutoOperationId({
      ownerId: account.uid, provider: input.provider, campaignId: input.campaign_id,
      targetId, text: input.text, link: input.link,
    });
    const published = await executePublish(env, account, {
      operation_id: operationId, provider: input.provider, target_id: targetId,
      text: input.text, link: input.link, campaign_id: input.campaign_id,
      draft_id: draft.review_id,
    }, fetcher);
    const payload = await published.json().catch(() => ({}));
    if (published.status === 200 && payload.status === 'posted') {
      return response(200, {
        ...draft, review_status: 'acknowledged',
        auto_post: {
          attempted: true, status: 'posted', operation_id: operationId,
          provider_post_id: payload.provider_post_id, post_url: payload.post_url,
          receipt_recorded: payload.receipt_recorded,
        },
      });
    }
    return response(200, {
      ...draft,
      auto_post: {
        attempted: true, status: payload.status === 'completion_unverified' ? 'completion_unverified' : 'failed', operation_id: operationId,
        error: payload.error || 'Auto-posting could not complete. The draft stays in your review queue to retry.',
      },
    });
  }

  if (path !== '/api/publish') return response(404, { error: 'Not found.' });
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
  if (!postOriginAllowed(request)) return response(403, { error: 'Origin not allowed.' });
  if (!publishEnabled(env)) return response(503, { error: 'Posting from IFund is not enabled yet.' });
  const account = await activeOAuthAccount(request, env, fetcher);
  if (!account) return response(401, { error: 'Sign in before posting.' });
  let input;
  try {
    input = validatePublishInput(await readJsonBody(request));
  } catch (e) {
    return response(400, { error: e.message });
  }
  return executePublish(env, account, input, fetcher);
}
