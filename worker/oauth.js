import { authenticatedAdminUser, authenticatedUser, response } from './reads.js';

const PROVIDERS = Object.freeze({
  google: {
    clientId: 'GOOGLE_OAUTH_CLIENT_ID', clientSecret: 'GOOGLE_OAUTH_CLIENT_SECRET',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scopes: ['openid', 'email', 'profile'], tokenAuth: 'body', pkce: true,
    subject: (data) => data.sub,
  },
  youtube: {
    clientId: 'GOOGLE_OAUTH_CLIENT_ID', clientSecret: 'GOOGLE_OAUTH_CLIENT_SECRET',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true',
    scopes: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.upload'],
    tokenAuth: 'body', pkce: true,
    subject: (data) => data.items?.[0]?.id,
  },
  linkedin: {
    clientId: 'LINKEDIN_OAUTH_CLIENT_ID', clientSecret: 'LINKEDIN_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.linkedin.com/oauth/v2/authorization',
    token: 'https://www.linkedin.com/oauth/v2/accessToken',
    profile: 'https://api.linkedin.com/v2/userinfo',
    scopes: ['openid', 'profile', 'email', 'w_member_social'], tokenAuth: 'body', pkce: false,
    subject: (data) => data.sub,
  },

  // Identity grants are not publishing authorization. Separate review is required.
  discord: {
    clientId: 'DISCORD_OAUTH_CLIENT_ID', clientSecret: 'DISCORD_OAUTH_CLIENT_SECRET',
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/v10/oauth2/token',
    profile: 'https://discord.com/api/v10/users/@me',
    scopes: ['identify'], tokenAuth: 'body', pkce: false,
    subject: (data) => data.id,
  },
  github: {
    clientId: 'GITHUB_OAUTH_CLIENT_ID', clientSecret: 'GITHUB_OAUTH_CLIENT_SECRET',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    profile: 'https://api.github.com/user',
    scopes: ['read:user'], tokenAuth: 'body', pkce: false,
    subject: (data) => data.id,
  },
  twitch: {
    clientId: 'TWITCH_OAUTH_CLIENT_ID', clientSecret: 'TWITCH_OAUTH_CLIENT_SECRET',
    authorize: 'https://id.twitch.tv/oauth2/authorize',
    token: 'https://id.twitch.tv/oauth2/token',
    profile: 'https://api.twitch.tv/helix/users',
    scopes: ['user:read:email'], tokenAuth: 'body', pkce: false, profileClientId: true,
    subject: (data) => data.data?.[0]?.id,
  },
  slack: {
    clientId: 'SLACK_OAUTH_CLIENT_ID', clientSecret: 'SLACK_OAUTH_CLIENT_SECRET',
    authorize: 'https://slack.com/openid/connect/authorize',
    token: 'https://slack.com/api/openid.connect.token',
    profile: 'https://slack.com/api/openid.connect.userInfo',
    scopes: ['openid', 'profile'], tokenAuth: 'body', pkce: false, requireOk: true,
    subject: (data) => data.sub,
  },
  patreon: {
    clientId: 'PATREON_OAUTH_CLIENT_ID', clientSecret: 'PATREON_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.patreon.com/oauth2/authorize',
    token: 'https://www.patreon.com/api/oauth2/token',
    profile: 'https://www.patreon.com/api/oauth2/v2/identity',
    scopes: ['identity'], tokenAuth: 'body', pkce: false,
    subject: (data) => data.data?.id,
  },
  eventbrite: {
    clientId: 'EVENTBRITE_OAUTH_CLIENT_ID', clientSecret: 'EVENTBRITE_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.eventbrite.com/oauth/authorize',
    token: 'https://www.eventbrite.com/oauth/token',
    profile: 'https://www.eventbriteapi.com/v3/users/me/',
    scopes: [], tokenAuth: 'body', pkce: false, allowMissingTokenType: true,
    subject: (data) => data.id,
  },
  pinterest: {
    clientId: 'PINTEREST_OAUTH_CLIENT_ID', clientSecret: 'PINTEREST_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.pinterest.com/oauth/',
    token: 'https://api.pinterest.com/v5/oauth/token',
    profile: 'https://api.pinterest.com/v5/user_account',
    scopes: ['user_accounts:read'], tokenAuth: 'basic', pkce: false, scopeDelimiter: ',',
    subject: (data) => data.id,
  },
  reddit: {
    clientId: 'REDDIT_OAUTH_CLIENT_ID', clientSecret: 'REDDIT_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.reddit.com/api/v1/authorize',
    token: 'https://www.reddit.com/api/v1/access_token',
    profile: 'https://oauth.reddit.com/api/v1/me',
    scopes: ['identity'], tokenAuth: 'basic', pkce: false,
    authorizeParams: { duration: 'permanent' }, useRedditUserAgent: true,
    subject: (data) => data.id,
  },
  x: {
    clientId: 'X_OAUTH_CLIENT_ID', clientSecret: 'X_OAUTH_CLIENT_SECRET',
    authorize: 'https://x.com/i/oauth2/authorize',
    token: 'https://api.x.com/2/oauth2/token',
    profile: 'https://api.x.com/2/users/me?user.fields=id,name,username',
    scopes: ['users.read', 'tweet.read', 'offline.access'], tokenAuth: 'basic', pkce: true,
    subject: (data) => data.data?.id,
  },
  tiktok: {
    clientId: 'TIKTOK_CLIENT_KEY', clientSecret: 'TIKTOK_CLIENT_SECRET',
    authorize: 'https://www.tiktok.com/v2/auth/authorize/',
    token: 'https://open.tiktokapis.com/v2/oauth/token/',
    profile: 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name',
    scopes: ['user.info.basic', 'video.list', 'video.upload'], tokenAuth: 'tiktok',
    scopeDelimiter: ',', pkce: false,
    subject: (data) => data.data?.user?.open_id,
  },
  facebook_pages: {
    clientId: 'META_OAUTH_CLIENT_ID', clientSecret: 'META_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.facebook.com/v26.0/dialog/oauth',
    token: 'https://graph.facebook.com/v26.0/oauth/access_token',
    tokenMethod: 'GET', tokenAuth: 'query', noGrantType: true,
    profile: 'https://graph.facebook.com/v26.0/me?fields=id,name,email',
    permissions: 'https://graph.facebook.com/v26.0/me/permissions',
    capability: 'https://graph.facebook.com/v26.0/me/accounts?fields=id,name,tasks&limit=100',
    requiredScopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
    scopeDelimiter: ',', pkce: false, allowMissingTokenType: true,
    subject: (data) => data.id,
    verifyCapability: (data) => Array.isArray(data.data) && data.data.some((page) =>
      !!page?.id && Array.isArray(page.tasks) &&
      page.tasks.some((task) => ['CREATE_CONTENT', 'MANAGE'].includes(task))),
  },
  instagram: {
    clientId: 'INSTAGRAM_OAUTH_CLIENT_ID', clientSecret: 'INSTAGRAM_OAUTH_CLIENT_SECRET',
    authorize: 'https://www.instagram.com/oauth/authorize',
    token: 'https://api.instagram.com/oauth/access_token',
    tokenAuth: 'body', tokenMethod: 'POST',
    profile: 'https://graph.instagram.com/me?fields=user_id,username',
    scopes: ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_comments', 'instagram_business_manage_messages', 'instagram_business_manage_insights'],
    scopeDelimiter: ',', pkce: false, allowMissingTokenType: true,
    subject: (data) => data.user_id || data.id,
  },
  // Notion MCP OAuth (verified developers.notion.com/guides/mcp, 2026-12-18):
  // a separate issuer from the Developer-portal REST integration. MCP tokens
  // work only with https://mcp.notion.com/mcp and vice versa. PKCE S256 is
  // mandatory, scope is the single "default", and the RFC 8707 resource
  // parameter must bind the token at authorize AND token exchange. Client
  // credentials come from dynamic client registration (confidential client)
  // or a Client ID Metadata Document; they are bound as Cloudflare secrets
  // and this provider stays fail-closed until Mikki binds them. Identity
  // (user_id/workspace_id) arrives in the code-exchange token response;
  // there is no REST profile call for an MCP token.
  notion: {
    clientId: 'NOTION_OAUTH_CLIENT_ID', clientSecret: 'NOTION_OAUTH_CLIENT_SECRET',
    authorize: 'https://mcp.notion.com/authorize',
    token: 'https://mcp.notion.com/token',
    profile: null,
    scopes: ['default'], tokenAuth: 'basic', pkce: true,
    authorizeParams: { resource: 'https://mcp.notion.com/mcp' },
    tokenParams: { resource: 'https://mcp.notion.com/mcp' },
    subjectFromToken: (token) => token.user_id || token.subject || token.workspace_id,
    subject: (data) => data.id,
  },
  // Todoist OAuth (verified developer.todoist.com + MCP protected-resource
  // metadata, 2026-12-18): one authorization server for REST and
  // https://ai.todoist.net/mcp, tokens audience-bound via the resource
  // parameter. data:read_write is the only scope the MCP resource
  // advertises; delete scopes are deliberately not requested for MCP.
  todoist: {
    clientId: 'TODOIST_OAUTH_CLIENT_ID', clientSecret: 'TODOIST_OAUTH_CLIENT_SECRET',
    authorize: 'https://todoist.com/oauth/authorize',
    token: 'https://todoist.com/oauth/access_token',
    profile: 'https://api.todoist.com/api/v1/user',
    scopes: ['data:read_write'], tokenAuth: 'body', pkce: true,
    authorizeParams: { resource: 'https://ai.todoist.net/mcp' },
    tokenParams: { resource: 'https://ai.todoist.net/mcp' },
    allowMissingTokenType: true,
    subject: (data) => data.id,
  },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const JSON_TYPE = /^application\/json(?:\s*;|\s*$)/i;
// Some provider APIs (GitHub's api.github.com in particular) reject requests
// without a User-Agent. Send an honest app identifier on every provider call.
export const IFUND_OAUTH_USER_AGENT = 'InterplanetaryFund-Connections/1.0 (+https://interplanetaryfund.com)';
const REDDIT_USER_AGENT = 'web:interplanetaryfund.connections:1.0 (contact: support@interplanetaryfund.com)';
function providerUserAgent(config) {
  return config?.useRedditUserAgent ? REDDIT_USER_AGENT : IFUND_OAUTH_USER_AGENT;
}

// Coded callback failure stages. The stage (plus a sanitized provider error
// code / HTTP status) is safe to return to the member and to log; secret,
// token, and authorization-code values must never ride along.
export class OAuthStageError extends Error {
  constructor(stage, options = {}) {
    super(options.message || 'Provider authorization could not be verified.');
    this.name = 'OAuthStageError';
    this.stage = stage;
    this.providerError = sanitizeProviderErrorCode(options.providerError);
    this.providerStatus = Number.isInteger(options.providerStatus) ? options.providerStatus : null;
    this.httpStatus = Number.isInteger(options.httpStatus) ? options.httpStatus : 400;
  }
}
export function sanitizeProviderErrorCode(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_.\-]{1,64}$/.test(trimmed) ? trimmed : null;
}
const CALLBACK_STAGE_MESSAGES = Object.freeze({
  invalid_request: 'The provider response was incomplete. Return to Connections and start again.',
  tx_not_found: 'This connection attempt could not be found. Return to Connections and start again.',
  tx_expired: 'This connection attempt expired. Return to Connections and start again.',
  exchange_rejected: 'The provider rejected the connection exchange. Return to Connections and start again.',
  identity_rejected: 'The provider account identity could not be verified. Return to Connections and start again.',
  store_failed: 'The connection was verified but could not be saved. Return to Connections and start again.',
  callback_failed: 'Provider authorization could not be verified. Return to Connections and start again.',
});
function callbackStageResponse(error) {
  const stage = error instanceof OAuthStageError ? error.stage : 'callback_failed';
  const body = {
    error: CALLBACK_STAGE_MESSAGES[stage] || CALLBACK_STAGE_MESSAGES.callback_failed,
    stage,
  };
  if (error instanceof OAuthStageError) {
    if (error.providerError) body.provider_error = error.providerError;
    if (error.providerStatus) body.provider_status = error.providerStatus;
    return response(error.httpStatus, body);
  }
  return response(400, body);
}

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function fromBase64(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
}
async function digest(value) {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}
async function constantTimeEqual(leftValue, rightValue) {
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(leftValue)),
    crypto.subtle.digest('SHA-256', encoder.encode(rightValue)),
  ]);
  const left = new Uint8Array(leftHash);
  const right = new Uint8Array(rightHash);
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}
function randomSecret(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return base64url(bytes);
}
async function encryptionKey(env) {
  const raw = fromBase64(env.OAUTH_ENCRYPTION_KEY || '');
  if (raw.length !== 32) throw new Error('OAuth encryption is not configured.');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptOAuthValue(value, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(env);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(value)));
  return { version: 1, iv: base64url(iv), ciphertext: base64url(new Uint8Array(ciphertext)) };
}
export async function decryptOAuthValue(envelope, env) {
  if (!envelope || envelope.version !== 1 || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') {
    throw new Error('Invalid encrypted OAuth value.');
  }
  const key = await encryptionKey(env);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.ciphertext));
  return JSON.parse(decoder.decode(plaintext));
}
function cookieValue(request, name) {
  const cookie = request.headers.get('cookie') || '';
  for (const part of cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return '';
}
function cookieHeader(provider, value, maxAge) {
  return `ifund_oauth_${provider}=${value}; Path=/api/oauth/${provider}/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function serviceHeaders(env) {
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  // New sb_secret_* keys are opaque API keys, not JWTs. Legacy service_role
  // keys are JWTs and must also be supplied as Authorization: Bearer.
  if (typeof key === 'string' && !key.startsWith('sb_secret_')) {
    headers.Authorization = 'Bearer ' + key;
  }
  return headers;
}
function serviceConfigured(env) {
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (typeof key !== 'string' || key.length <= 20 ||
      typeof env.OAUTH_ENCRYPTION_KEY !== 'string' || env.OAUTH_ENCRYPTION_KEY.length <= 20) {
    return false;
  }
  try {
    return fromBase64(env.OAUTH_ENCRYPTION_KEY).length === 32;
  } catch {
    return false;
  }
}

function validFrontendOrigins(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const origins = value.split(',').map((origin) => origin.trim()).filter(Boolean);
  if (!origins.length) return false;
  const configured = new Set(origins);
  // Both active public Pages hostnames serve the member app; neither redirects
  // to the other, so both must be allowed before the gateway can be ready.
  if (!configured.has('https://interplanetaryfund.com') ||
      !configured.has('https://www.interplanetaryfund.com')) return false;
  return origins.every((origin) => {
    try {
      const parsed = new URL(origin);
      return parsed.protocol === 'https:' && parsed.origin === origin &&
        !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  });
}

/**
 * Safe, value-free diagnostics for the admin readiness screen. Never return
 * binding values, provider secrets, token material, or database credentials.
 */
export const CANONICAL_SUPABASE_URL = 'https://ssibsfmtodgximseeqsv.supabase.co';

export function oauthRuntimeRequirements(env = {}) {
  const secretKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  let encryptionKeyReady = false;
  try {
    encryptionKeyReady = fromBase64(env.OAUTH_ENCRYPTION_KEY || '').length === 32;
  } catch {
    encryptionKeyReady = false;
  }
  return [
    { name: 'OAUTH_API_ENABLED', configured: env.OAUTH_API_ENABLED === 'true' },
    { name: 'OAUTH_FRONTEND_ORIGINS', configured: validFrontendOrigins(env.OAUTH_FRONTEND_ORIGINS) },
    { name: 'SUPABASE_URL', configured: env.SUPABASE_URL === CANONICAL_SUPABASE_URL },
    { name: 'SUPABASE_PUBLISHABLE_KEY', configured: typeof env.SUPABASE_PUBLISHABLE_KEY === 'string' && env.SUPABASE_PUBLISHABLE_KEY.trim().length > 0 },
    { name: 'SUPABASE_SECRET_KEY', configured: typeof secretKey === 'string' && secretKey.length > 20 },
    { name: 'OAUTH_ENCRYPTION_KEY', configured: encryptionKeyReady },
  ];
}

function oauthRuntimeReady(env) {
  return oauthRuntimeRequirements(env).every((item) => item.configured);
}
export function oauthCorsOrigin(request, env) {
  // Same-origin GET requests do not normally carry an Origin header.
  const origin = request.headers.get('origin') ||
    (request.method === 'GET' && request.headers.get('Sec-Fetch-Site') === 'same-origin'
      ? new URL(request.url).origin : '');
  if (!origin || origin.length > 512) return '';
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) return '';
    const allowed = String(env.OAUTH_FRONTEND_ORIGINS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    return allowed.includes(origin) ? origin : '';
  } catch {
    return '';
  }
}
function callbackUri(origin, provider) {
  return new URL('/oauth/callback/' + provider, origin).toString();
}
async function limitedRequestJson(request, maxBytes = 8192) {
  if (!JSON_TYPE.test(request.headers.get('content-type') || '')) {
    throw new Error('OAuth callback must use JSON.');
  }
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error('OAuth callback body was too large.');
  }
  if (!request.body) throw new Error('OAuth callback body is empty.');
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new Error('OAuth callback body was too large.');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  const data = JSON.parse(decoder.decode(merged));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('OAuth callback body was invalid.');
  }
  return data;
}
export function providerConfig(provider, env) {
  const config = PROVIDERS[provider];
  if (!config) return null;
  const approvalFlags = {
    youtube: 'YOUTUBE_OAUTH_ENABLED',
    linkedin: 'LINKEDIN_OIDC_ENABLED',
    x: 'X_OAUTH_USER_ENABLED',
    tiktok: 'TIKTOK_LOGIN_ENABLED',
    facebook_pages: 'META_PAGES_APPROVED',
    instagram: 'INSTAGRAM_BUSINESS_APPROVED',
    discord: 'DISCORD_OAUTH_ENABLED',
    github: 'GITHUB_OAUTH_ENABLED',
    twitch: 'TWITCH_OAUTH_ENABLED',
    slack: 'SLACK_OAUTH_ENABLED',
    patreon: 'PATREON_OAUTH_ENABLED',
    eventbrite: 'EVENTBRITE_OAUTH_ENABLED',
    pinterest: 'PINTEREST_TRIAL_APPROVED',
    reddit: 'REDDIT_COMMERCIAL_APPROVED',
    notion: 'NOTION_OAUTH_ENABLED',
    todoist: 'TODOIST_OAUTH_ENABLED',
  };
  const approvalFlag = approvalFlags[provider];
  if (approvalFlag && env[approvalFlag] !== 'true') return null;
  // Trim before use, not just for the emptiness check: a pasted secret with
  // stray whitespace must not be sent to the provider verbatim.
  const clientId = typeof env[config.clientId] === 'string' ? env[config.clientId].trim() : '';
  const clientSecret = typeof env[config.clientSecret] === 'string' ? env[config.clientSecret].trim() : '';
  if (!clientId || !clientSecret) {
    return null;
  }
  const scopes = [...config.scopes];
  if (provider === 'linkedin' && env.LINKEDIN_POSTING_APPROVED !== 'true') {
    return { ...config, scopes: scopes.filter((scope) => scope !== 'w_member_social'), clientId, clientSecret };
  }
  if (provider === 'x' && env.X_PUBLISHING_APPROVED === 'true') {
    scopes.push('tweet.write');
  }
  if (provider === 'tiktok' && env.TIKTOK_VIDEO_UPLOAD_APPROVED !== 'true') {
    return { ...config, scopes: scopes.filter((scope) => scope !== 'video.upload'), clientId, clientSecret };
  }
  if (provider === 'youtube' && env.YOUTUBE_UPLOAD_APPROVED !== 'true') {
    return { ...config, scopes: scopes.filter((scope) => !scope.endsWith('/youtube.upload')), clientId, clientSecret };
  }
  return { ...config, scopes, clientId, clientSecret };
}
function providerResponseError(res, data) {
  // Only a sanitized provider error CODE and the HTTP status are carried —
  // never provider messages, which can echo request material.
  const raw = typeof data?.error === 'string' ? data.error
    : typeof data?.error?.code === 'string' ? data.error.code
    : typeof data?.code === 'string' ? data.code : null;
  return Object.assign(new Error('OAuth provider request failed.'), {
    providerError: sanitizeProviderErrorCode(raw),
    providerStatus: res.status,
  });
}
export async function limitedJson(res) {
  const type = res.headers.get('content-type') || '';
  if (!JSON_TYPE.test(type)) {
    throw Object.assign(new Error('OAuth provider returned an invalid response.'), { providerStatus: res.status });
  }
  const declaredLength = Number(res.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 32768) throw new Error('OAuth provider response was too large.');
  if (!res.body) {
    throw Object.assign(new Error('OAuth provider returned an empty response.'), { providerStatus: res.status });
  }
  const reader = res.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 32768) {
      await reader.cancel();
      throw new Error('OAuth provider response was too large.');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  const body = decoder.decode(merged);
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw Object.assign(new Error('OAuth provider returned an invalid response.'), { providerStatus: res.status });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw Object.assign(new Error('OAuth provider returned an invalid response.'), { providerStatus: res.status });
  }
  if (!res.ok) throw providerResponseError(res, data);
  return data;
}
// Workers supports manual redirects. The non-2xx checks below reject redirects
// without forwarding provider secrets or member authorization to a new URL.
export async function supabaseRequest(env, path, options = {}, fetcher = fetch) {
  const res = await fetcher(env.SUPABASE_URL + '/rest/v1/' + path, {
    ...options,
    signal: options.signal || AbortSignal.timeout(10000),
    headers: { ...serviceHeaders(env), ...(options.headers || {}) },
    redirect: 'manual',
  });
  if (!res.ok) throw new Error('OAuth credential storage failed.');
  return res;
}
export async function exchangeCode(provider, config, code, verifier, redirectUri, fetcher) {
  const form = new URLSearchParams();
  if (!config.noGrantType) form.set('grant_type', 'authorization_code');
  form.set('code', code);
  form.set('redirect_uri', redirectUri);

  if (config.tokenAuth === 'tiktok') {
    form.set('client_key', config.clientId);
    form.set('client_secret', config.clientSecret);
  } else if (config.tokenAuth !== 'basic') {
    form.set('client_id', config.clientId);
    if (config.tokenAuth === 'body' || config.tokenAuth === 'query') {
      form.set('client_secret', config.clientSecret);
    }
  }
  if (config.pkce) form.set('code_verifier', verifier);
  for (const [key, value] of Object.entries(config.tokenParams || {})) form.set(key, value);

  const headers = { accept: 'application/json', 'user-agent': providerUserAgent(config) };
  let endpoint = config.token;
  let options;
  if (config.tokenMethod === 'GET') {
    const target = new URL(endpoint);
    for (const [key, value] of form) target.searchParams.set(key, value);
    endpoint = target.toString();
    options = { method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(10000) };
  } else {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    if (config.tokenAuth === 'basic') {
      headers.authorization = 'Basic ' + btoa(config.clientId + ':' + config.clientSecret);
    }
    options = {
      method: 'POST', headers, body: form.toString(), redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    };
  }

  let res;
  let token;
  try {
    res = await fetcher(endpoint, options);
    token = await limitedJson(res);
  } catch (e) {
    throw new OAuthStageError('exchange_rejected', {
      providerError: e?.providerError, providerStatus: e?.providerStatus,
    });
  }
  // GitHub (and Slack) report exchange failure in a 200 JSON body:
  // { error: 'incorrect_client_credentials' } / { ok: false, error: '...' }.
  // Parse that explicitly instead of falling through to a generic failure.
  if (token.error || (config.requireOk && token.ok !== true)) {
    throw new OAuthStageError('exchange_rejected', {
      providerError: typeof token.error === 'string' ? token.error : null,
      providerStatus: res.status,
    });
  }
  if (typeof token.access_token !== 'string' || !token.access_token ||
      (!config.allowMissingTokenType && token.token_type?.toLowerCase() !== 'bearer') ||
      (token.token_type && token.token_type.toLowerCase() !== 'bearer')) {
    throw new OAuthStageError('exchange_rejected', { providerStatus: res.status });
  }

  // Instagram Login issues a short-lived token first. Exchange it server-side
  // for the long-lived token before persisting it.
  if (provider === 'instagram') {
    const longLived = new URL('https://graph.instagram.com/access_token');
    longLived.searchParams.set('grant_type', 'ig_exchange_token');
    longLived.searchParams.set('client_secret', config.clientSecret);
    longLived.searchParams.set('access_token', token.access_token);
    const longResponse = await fetcher(longLived.toString(), {
      method: 'GET', headers: { accept: 'application/json', 'user-agent': providerUserAgent(config) },
      redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    let longToken;
    try {
      longToken = await limitedJson(longResponse);
    } catch (e) {
      throw new OAuthStageError('exchange_rejected', {
        providerError: e?.providerError, providerStatus: e?.providerStatus,
      });
    }
    if (longToken.error || typeof longToken.access_token !== 'string' || !longToken.access_token) {
      throw new OAuthStageError('exchange_rejected', {
        providerError: typeof longToken.error === 'string' ? longToken.error : null,
        providerStatus: longResponse.status,
      });
    }
    return { ...token, ...longToken, permissions: token.permissions, scope: token.scope };
  }
  return token;
}
export async function fetchIdentity(config, token, fetcher) {
  // Providers whose identity arrives in the token response itself (Notion
  // MCP OAuth: user_id/workspace_id on code exchange, preserved in the
  // encrypted vault payload as `subject` for refresh rechecks). No profile
  // call is made; an MCP token must never be sent to the REST API.
  if (typeof config.subjectFromToken === 'function') {
    const subject = config.subjectFromToken(token);
    if ((typeof subject !== 'string' && typeof subject !== 'number') ||
        !String(subject) || String(subject).length > 255) {
      throw new OAuthStageError('identity_rejected');
    }
    const scopeValue = token.scope || token.scopes;
    const grantedScopes = Array.isArray(scopeValue)
      ? scopeValue.map(String)
      : typeof scopeValue === 'string'
        ? scopeValue.split(/[ ,]+/).filter(Boolean)
        : [...(config.scopes || [])];
    return { subject: String(subject), profile: {}, grantedScopes };
  }
  const res = await fetcher(config.profile, {
    headers: {
      authorization: 'Bearer ' + token.access_token, accept: 'application/json',
      'user-agent': providerUserAgent(config),
      ...(config.profileClientId ? { 'Client-Id': config.clientId } : {}),
    },
    redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  let data;
  try {
    data = await limitedJson(res);
  } catch (e) {
    throw new OAuthStageError('identity_rejected', {
      providerError: e?.providerError, providerStatus: e?.providerStatus,
    });
  }
  if (data.error || (config.requireOk && data.ok !== true)) {
    throw new OAuthStageError('identity_rejected', {
      providerError: typeof data.error === 'string' ? data.error : null,
      providerStatus: res.status,
    });
  }
  const subject = config.subject(data);
  if ((typeof subject !== 'string' && typeof subject !== 'number') ||
      !String(subject) || String(subject).length > 255) {
    throw new OAuthStageError('identity_rejected', { providerStatus: res.status });
  }

  let grantedScopes = [];
  if (config.permissions) {
    const permissionResponse = await fetcher(config.permissions, {
      headers: { authorization: 'Bearer ' + token.access_token, accept: 'application/json', 'user-agent': providerUserAgent(config) },
      redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    let permissionData;
    try {
      permissionData = await limitedJson(permissionResponse);
    } catch (e) {
      throw new OAuthStageError('identity_rejected', {
        providerError: e?.providerError, providerStatus: e?.providerStatus,
      });
    }
    grantedScopes = (Array.isArray(permissionData.data) ? permissionData.data : [])
      .filter((item) => item?.status === 'granted')
      .map((item) => String(item.permission || ''))
      .filter(Boolean);
    if (config.requiredScopes?.some((scope) => !grantedScopes.includes(scope))) {
      throw new OAuthStageError('identity_rejected', { providerStatus: permissionResponse.status });
    }
  }

  if (config.capability) {
    const capabilityResponse = await fetcher(config.capability, {
      headers: { authorization: 'Bearer ' + token.access_token, accept: 'application/json', 'user-agent': providerUserAgent(config) },
      redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    let capabilityData;
    try {
      capabilityData = await limitedJson(capabilityResponse);
    } catch (e) {
      throw new OAuthStageError('identity_rejected', {
        providerError: e?.providerError, providerStatus: e?.providerStatus,
      });
    }
    if (typeof config.verifyCapability === 'function' && !config.verifyCapability(capabilityData)) {
      throw new OAuthStageError('identity_rejected', { providerStatus: capabilityResponse.status });
    }
  }

  if (!grantedScopes.length) {
    const scopeValue = token.scope || token.scopes || token.permissions;
    if (Array.isArray(scopeValue)) grantedScopes = scopeValue.map(String);
    else if (typeof scopeValue === 'string') grantedScopes = scopeValue.split(/[ ,]+/).filter(Boolean);
  }
  return { subject: String(subject), profile: data, grantedScopes };
}

async function refreshProviderToken(provider, config, previous, fetcher) {
  if (provider === 'instagram') {
    const endpoint = new URL('https://graph.instagram.com/refresh_access_token');
    endpoint.searchParams.set('grant_type', 'ig_refresh_token');
    endpoint.searchParams.set('access_token', previous.access_token);
    const res = await fetcher(endpoint.toString(), {
      method: 'GET', headers: { accept: 'application/json' },
      redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    const refreshed = await limitedJson(res);
    if (typeof refreshed.access_token !== 'string' || !refreshed.access_token) {
      throw new Error('Instagram token refresh failed.');
    }
    return {
      ...previous, ...refreshed, token_type: 'Bearer',
      refresh_token: previous.refresh_token || null,
      permissions: previous.permissions,
    };
  }

  const form = new URLSearchParams();
  if (provider === 'facebook_pages') {
    form.set('grant_type', 'fb_exchange_token');
    form.set('client_id', config.clientId);
    form.set('client_secret', config.clientSecret);
    form.set('fb_exchange_token', previous.access_token);
  } else {
    form.set('grant_type', 'refresh_token');
    form.set('refresh_token', previous.refresh_token);
    if (config.tokenAuth === 'tiktok') {
      form.set('client_key', config.clientId);
      form.set('client_secret', config.clientSecret);
    } else if (config.tokenAuth !== 'basic') {
      form.set('client_id', config.clientId);
      if (config.tokenAuth === 'body' || config.tokenAuth === 'query') {
        form.set('client_secret', config.clientSecret);
      }
    }
  }

  for (const [key, value] of Object.entries(config.tokenParams || {})) {
    if (provider !== 'facebook_pages') form.set(key, value);
  }
  const headers = { accept: 'application/json', 'user-agent': providerUserAgent(config) };
  let endpoint = config.token;
  let options;
  if (provider === 'facebook_pages' || config.tokenMethod === 'GET') {
    const target = new URL(endpoint);
    for (const [key, value] of form) target.searchParams.set(key, value);
    endpoint = target.toString();
    options = {
      method: 'GET', headers, redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    };
  } else {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    if (config.tokenAuth === 'basic') {
      headers.authorization = 'Basic ' + btoa(config.clientId + ':' + config.clientSecret);
    }
    options = {
      method: 'POST', headers, body: form.toString(), redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    };
  }

  const res = await fetcher(endpoint, options);
  const refreshed = await limitedJson(res);
  if (config.requireOk && refreshed.ok !== true) throw new Error('OAuth provider rejected the token refresh.');
  if (typeof refreshed.access_token !== 'string' || !refreshed.access_token ||
      (!config.allowMissingTokenType && refreshed.token_type?.toLowerCase() !== 'bearer') ||
      (refreshed.token_type && refreshed.token_type.toLowerCase() !== 'bearer')) {
    throw new Error('OAuth provider token refresh failed.');
  }
  return {
    ...previous,
    ...refreshed,
    token_type: 'Bearer',
    refresh_token: typeof refreshed.refresh_token === 'string' && refreshed.refresh_token
      ? refreshed.refresh_token : previous.refresh_token || null,
    scope: typeof refreshed.scope === 'string' ? refreshed.scope : previous.scope,
  };
}

// Load a usable access token for a connected provider, refreshing it when it
// has expired (or when forceRefresh asks for a fresh token). Shared by the
// OAuth refresh endpoint and the publish service so there is exactly one
// token-loading path and no second vault. Coded failures: 'not_found' (no
// saved connection) and 'reconnect' (the member must reconnect); anything
// else is rethrown as an unexpected failure.
export async function loadUsableProviderToken(provider, account, config, env, fetcher, options = {}) {
  const query = new URLSearchParams({
    select: 'provider_subject,token_ciphertext,granted_scopes,updated_at',
    status: 'eq.active',
    owner_id: 'eq.' + account.uid,
    provider: 'eq.' + provider,
    limit: '1',
  });
  const storedResponse = await supabaseRequest(env, 'ifund_provider_tokens?' + query.toString(), {}, fetcher);
  const rows = await storedResponse.json();
  if (!Array.isArray(rows) || rows.length !== 1) {
    throw Object.assign(new Error('No saved provider connection was found.'), { code: 'not_found' });
  }
  const storedScopes = Array.isArray(rows[0].granted_scopes) ? rows[0].granted_scopes : [];
  const previous = await decryptOAuthValue(rows[0].token_ciphertext, env);
  if (!previous || typeof previous.access_token !== 'string') {
    throw Object.assign(new Error('The provider connection needs to be reconnected.'), { code: 'reconnect' });
  }
  // Identity-check-only fallback for OAuth grants without refresh tokens.
  if (provider !== 'facebook_pages' && provider !== 'instagram' &&
      typeof previous.refresh_token !== 'string') {
    // Preserve the legacy seven-provider reconnect requirement. Only the
    // new identity-only integrations may reverify a non-refreshable token.
    if (!['discord','github','twitch','slack','patreon','eventbrite','pinterest','reddit','notion','todoist'].includes(provider)) {
      throw Object.assign(new Error('The provider connection needs to be reconnected.'), { code: 'reconnect' });
    }
    if (previous.expires_at && Date.parse(previous.expires_at) <= Date.now()) {
      throw Object.assign(new Error('The provider connection needs to be reconnected.'), { code: 'reconnect' });
    }
    const identity = await fetchIdentity(config, previous, fetcher);
    if (identity.subject !== rows[0].provider_subject) {
      throw new Error('The refreshed provider identity did not match the saved account.');
    }
    return { accessToken: previous.access_token, grantedScopes: storedScopes, refreshed: false };
  }
  const expired = previous.expires_at && Date.parse(previous.expires_at) <= Date.now() + 60000;
  if (!expired && !options.forceRefresh) {
    return { accessToken: previous.access_token, grantedScopes: storedScopes, refreshed: false };
  }
  const refreshed = await refreshProviderToken(provider, config, previous, fetcher);
  const identity = await fetchIdentity(config, refreshed, fetcher);
  if (identity.subject !== rows[0].provider_subject) {
    throw new Error('The refreshed provider identity did not match the saved account.');
  }
  const scopes = identity.grantedScopes.length ? identity.grantedScopes : storedScopes;
  const expiresIn = Number(refreshed.expires_in);
  const refreshExpiresIn = Number(refreshed.refresh_token_expires_in || refreshed.refresh_expires_in);
  const tokenPayload = {
    subject: identity.subject,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || null,
    token_type: 'Bearer',
    scope: typeof refreshed.scope === 'string' ? refreshed.scope : scopes.join(' '),
    expires_at: Number.isFinite(expiresIn) ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
    refresh_expires_at: Number.isFinite(refreshExpiresIn)
      ? new Date(Date.now() + refreshExpiresIn * 1000).toISOString()
      : previous.refresh_expires_at || null,
  };
  const encryptedTokens = await encryptOAuthValue(tokenPayload, env);
  const saved = await supabaseRequest(env, 'rpc/ifund_store_provider_connection_v3', {
    method: 'POST',
    body: JSON.stringify({
      p_owner_id: account.uid, p_provider: provider,
      p_provider_subject: identity.subject, p_token_ciphertext: encryptedTokens,
      p_granted_scopes: scopes,
      p_expires_at: tokenPayload.expires_at,
      p_refresh_expires_at: tokenPayload.refresh_expires_at,
      p_key_version: 1, p_event_type: 'refreshed', p_authorized_at: rows[0].updated_at,
    }),
  }, fetcher);
  if (await saved.json() !== true) {
    throw Object.assign(new Error('The connection changed. Reload and try again.'), { code: 'reconnect' });
  }
  return {
    accessToken: refreshed.access_token, grantedScopes: scopes,
    refreshed: true, expiresAt: tokenPayload.expires_at,
  };
}

async function refreshConnection(provider, account, config, env, fetcher) {
  try {
    const loaded = await loadUsableProviderToken(provider, account, config, env, fetcher, { forceRefresh: true });
    return response(200, {
      provider, status: 'connected', refreshed: loaded.refreshed,
      ...(loaded.refreshed ? { expires_at: loaded.expiresAt } : { verified: true }),
    });
  } catch (e) {
    if (e?.code === 'not_found') return response(404, { error: 'No saved provider connection was found.' });
    if (e?.code === 'reconnect') return response(409, { error: e.message });
    throw e;
  }
}

export async function activeOAuthAccount(request, env, fetcher) {
  try {
    const account = await authenticatedUser(request, env, (url, options) =>
      fetcher(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(10000) }));
    if (!account) return null;
    const active = await fetcher(env.SUPABASE_URL + '/rest/v1/rpc/ifund_current_account_is_active', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        authorization: 'Bearer ' + account.jwt,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    return active.ok && (await active.json()) === true ? account : null;
  } catch { return null; }
}

export async function routeOAuthRequest(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/oauth/readiness') {
    if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
    const sameOriginDiagnostic = request.method === 'GET' &&
      !request.headers.get('origin') &&
      request.headers.get('Sec-Fetch-Site') === 'same-origin' &&
      url.protocol === 'https:';
    const origin = oauthCorsOrigin(request, env) || (sameOriginDiagnostic ? url.origin : '');
    if (!origin) return response(403, { error: 'Origin not allowed.' });
    const canValidateMember = env.SUPABASE_URL === CANONICAL_SUPABASE_URL &&
      typeof env.SUPABASE_PUBLISHABLE_KEY === 'string' && env.SUPABASE_PUBLISHABLE_KEY.length > 0;
    if (!canValidateMember) {
      return response(503, {
        enabled: false, providers: {},
        error: 'Supabase member authentication is not configured.',
      });
    }
    // Member-safe readiness: per-provider configured booleans only. No admin
    // diagnostics (runtime/storage), no credential values. Requires a verified
    // active member so unauthenticated callers cannot probe provider config.
    // The admin status endpoint below stays admin-only.
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before checking provider readiness.' });
    // providers answers only "are this provider's client credentials
    // bound" — it deliberately does NOT fold in the runtime gate, so an
    // administrator can still tell credentials apart from service config
    // (the admin status endpoint keeps the same separation). The start /
    // refresh / callback actions additionally require the full OAuth
    // runtime (service key + encryption key + valid frontend origins),
    // so this endpoint also reports runtime_ready (boolean only,
    // value-free). The frontend must check BOTH before offering Connect:
    // live 2026-11-28, readiness said Google was ready while every start
    // failed 503 on the runtime gate, because nothing checked it.
    const runtimeReady = oauthRuntimeReady(env);
    const providers = Object.fromEntries(Object.keys(PROVIDERS).map((name) => [name, !!providerConfig(name, env)]));
    return response(200, { enabled: env.OAUTH_API_ENABLED === 'true', providers, runtime_ready: runtimeReady });
  }
  if (url.pathname === '/api/oauth/status') {
    if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
    const sameOriginDiagnostic = request.method === 'GET' &&
      !request.headers.get('origin') &&
      request.headers.get('Sec-Fetch-Site') === 'same-origin' &&
      url.protocol === 'https:';
    const origin = oauthCorsOrigin(request, env) || (sameOriginDiagnostic ? url.origin : '');
    if (!origin) return response(403, { error: 'Origin not allowed.' });
    const runtime = oauthRuntimeRequirements(env);
    const providers = Object.fromEntries(Object.keys(PROVIDERS).map((name) => [name, !!providerConfig(name, env)]));
    const storageReady = serviceConfigured(env);
    const canValidateMember = env.SUPABASE_URL === CANONICAL_SUPABASE_URL &&
      typeof env.SUPABASE_PUBLISHABLE_KEY === 'string' && env.SUPABASE_PUBLISHABLE_KEY.length > 0;

    // When the Supabase public auth endpoint itself is not configured, return
    // only value-free binding diagnostics. Once it is configured, require a
    // verified active member before returning the full provider readiness view.
    if (!canValidateMember) {
      return response(503, {
        enabled: false, storage_ready: storageReady, providers: {}, runtime,
        error: 'Supabase member authentication is not configured.',
      });
    }
    let administrator;
    try {
      administrator = await authenticatedAdminUser(request, env, fetcher);
    } catch {
      return response(503, { error: 'Administrator verification unavailable.' });
    }
    if (administrator?.role !== 'admin') {
      return response(403, { error: 'Verified administrator access required.' });
    }
    return response(200, {
      enabled: env.OAUTH_API_ENABLED === 'true',
      storage_ready: storageReady,
      runtime,
      providers,
    });
  }
  const match = /^\/api\/oauth\/([a-z_]+)\/(start|callback|refresh|disconnect)$/.exec(url.pathname);
  if (!match) return response(404, { error: 'Not found.' });
  const [, provider, action] = match;
  if (!Object.hasOwn(PROVIDERS, provider)) return response(404, { error: 'Provider not supported.' });
  if (action === 'disconnect') {
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    if (url.protocol !== 'https:' || request.headers.get('origin') !== url.origin) {
      return response(403, { error: 'Origin not allowed.' });
    }
    if (env.SUPABASE_URL !== CANONICAL_SUPABASE_URL ||
        !env.SUPABASE_PUBLISHABLE_KEY) {
      return response(503, { error: 'Connection management is unavailable.' });
    }
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before disconnecting a provider.' });
    try {
      const result = await fetcher(env.SUPABASE_URL + '/rest/v1/rpc/ifund_disconnect_provider', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: {
          apikey: env.SUPABASE_PUBLISHABLE_KEY,
          authorization: 'Bearer ' + account.jwt,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ p_provider: provider }),
      });
      if (!result.ok || await result.json() !== true) throw new Error();
      return response(200, { provider, status: 'disconnected' });
    } catch {
      return response(503, { error: 'The connection could not be disconnected.' });
    }
  }
  if (!oauthRuntimeReady(env)) return response(503, { error: 'Provider connections are not configured.' });

  const origin = oauthCorsOrigin(request, env);
  if (!origin) return response(403, { error: 'Origin not allowed.' });
  const redirectUri = callbackUri(origin, provider);
  const config = providerConfig(provider, env);
  if (!config) return response(503, { error: 'This provider is not configured yet.' });

  if (action === 'refresh') {
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before refreshing a provider connection.' });
    try {
      return await refreshConnection(provider, account, config, env, fetcher);
    } catch {
      return response(503, { error: 'Provider token refresh could not be completed.' });
    }
  }

  if (action === 'start') {
    if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
    const account = await activeOAuthAccount(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in before connecting a provider.' });
    const state = randomSecret(32);
    const verifier = randomSecret(48);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
    try {
      const expiryQuery = new URLSearchParams({ expires_at: 'lt.' + new Date().toISOString() });
      await supabaseRequest(env, 'ifund_oauth_transactions?' + expiryQuery.toString(), {
        method: 'DELETE', headers: { Prefer: 'return=minimal' },
      }, fetcher);
      const encryptedVerifier = await encryptOAuthValue({ verifier }, env);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const row = {
        state_hash: await digest(state), owner_id: account.uid, provider,
        verifier_ciphertext: encryptedVerifier, redirect_uri: redirectUri, expires_at: expiresAt,
      };
      await supabaseRequest(env, 'ifund_oauth_transactions', {
        method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row),
      }, fetcher);
      const authorize = new URL(config.authorize);
      authorize.search = new URLSearchParams({
        response_type: 'code', client_id: config.clientId, redirect_uri: redirectUri,
        scope: config.scopes.join(config.scopeDelimiter || ' '), state,
      }).toString();
      if (!config.scopes.length) authorize.searchParams.delete('scope');
      for (const [key, value] of Object.entries(config.authorizeParams || {})) authorize.searchParams.set(key, value);
      if (config.pkce) {
        authorize.searchParams.set('code_challenge', challenge);
        authorize.searchParams.set('code_challenge_method', 'S256');
      }
      if (provider === 'google' || provider === 'youtube') {
        authorize.searchParams.set('access_type', 'offline');
        authorize.searchParams.set('prompt', 'consent');
      }
      if (provider === 'tiktok') {
        authorize.searchParams.delete('client_id');
        authorize.searchParams.set('client_key', config.clientId);
      }
      return response(200, { authorization_url: authorize.toString() });
    } catch {
      return response(503, { error: 'Could not start provider authorization.' });
    }
  }

  if (action !== 'callback' || request.method !== 'POST') {
    return response(405, { error: 'Method not allowed.' });
  }
  const account = await activeOAuthAccount(request, env, fetcher);
  if (!account) return response(401, { error: 'Sign in to finish provider authorization.' });

  try {
    let body;
    try {
      body = await limitedRequestJson(request);
    } catch {
      throw new OAuthStageError('invalid_request');
    }
    const code = typeof body.code === 'string' ? body.code : '';
    const state = typeof body.state === 'string' ? body.state : '';
    if (!code || code.length > 4096 || !state || state.length > 256 ||
        body.redirect_uri !== redirectUri) {
      throw new OAuthStageError('invalid_request');
    }

    // Look the transaction up WITHOUT deleting it. The row is consumed only
    // after the connection is stored, so an exchange/identity/store failure
    // leaves a diagnosable trace and does not burn the state up front. A
    // completed transaction is deleted below and can never be replayed;
    // the provider authorization code is single-use at the provider, and
    // the 10-minute TTL plus owner/provider/redirect binding still apply.
    const hash = await digest(state);
    const params = new URLSearchParams({
      select: 'state_hash,owner_id,provider,verifier_ciphertext,redirect_uri,expires_at,created_at',
      state_hash: 'eq.' + hash, provider: 'eq.' + provider,
      owner_id: 'eq.' + account.uid,
    });
    let rows;
    try {
      const txResponse = await supabaseRequest(env, 'ifund_oauth_transactions?' + params.toString(), {}, fetcher);
      rows = await txResponse.json();
    } catch {
      throw new OAuthStageError('callback_failed', { httpStatus: 503 });
    }
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].provider !== provider ||
        rows[0].owner_id !== account.uid || rows[0].redirect_uri !== redirectUri ||
        !(await constantTimeEqual(rows[0].state_hash, hash))) {
      throw new OAuthStageError('tx_not_found');
    }
    if (!(Date.parse(rows[0].expires_at) > Date.now())) {
      throw new OAuthStageError('tx_expired');
    }

    let verifierRecord;
    try {
      verifierRecord = await decryptOAuthValue(rows[0].verifier_ciphertext, env);
    } catch {
      throw new OAuthStageError('callback_failed', { httpStatus: 503 });
    }
    if (typeof verifierRecord.verifier !== 'string') {
      throw new OAuthStageError('callback_failed', { httpStatus: 503 });
    }
    const token = await exchangeCode(provider, config, code, verifierRecord.verifier, redirectUri, fetcher);
    const identity = await fetchIdentity(config, token, fetcher);

    let savedValue;
    try {
      const existingQuery = new URLSearchParams({
        select: 'provider_subject,token_ciphertext', owner_id: 'eq.' + rows[0].owner_id,
        status: 'eq.active',
        provider: 'eq.' + provider, limit: '1',
      });
      const existingResponse = await supabaseRequest(env, 'ifund_provider_tokens?' + existingQuery.toString(), {}, fetcher);
      const existingRows = await existingResponse.json();
      let previousTokens = null;
      if (Array.isArray(existingRows) && existingRows.length === 1 && existingRows[0].provider_subject === identity.subject) {
        previousTokens = await decryptOAuthValue(existingRows[0].token_ciphertext, env);
      }
      const refreshToken = typeof token.refresh_token === 'string' && token.refresh_token
        ? token.refresh_token : previousTokens?.refresh_token || null;
      const tokenPayload = {
        subject: identity.subject,
        access_token: token.access_token,
        refresh_token: refreshToken,
        token_type: 'Bearer',
        scope: typeof token.scope === 'string' ? token.scope : identity.grantedScopes.join(' '),
        expires_at: Number.isFinite(Number(token.expires_in)) ? new Date(Date.now() + Number(token.expires_in) * 1000).toISOString() : null,
        refresh_expires_at: Number.isFinite(Number(token.refresh_token_expires_in || token.refresh_expires_in))
          ? new Date(Date.now() + Number(token.refresh_token_expires_in || token.refresh_expires_in) * 1000).toISOString()
          : previousTokens?.refresh_expires_at || null,
      };
      const encryptedTokens = await encryptOAuthValue(tokenPayload, env);
      // Granted scopes must come from the provider token/permission response,
      // never from a browser-supplied callback query parameter.
      const scopes = identity.grantedScopes;
      const saved = await supabaseRequest(env, 'rpc/ifund_store_provider_connection_v3', {
        method: 'POST', body: JSON.stringify({
          p_owner_id: rows[0].owner_id, p_provider: provider,
          p_provider_subject: identity.subject, p_token_ciphertext: encryptedTokens,
          p_granted_scopes: scopes,
          p_expires_at: tokenPayload.expires_at,
          p_refresh_expires_at: tokenPayload.refresh_expires_at,
          p_key_version: 1, p_event_type: 'connected', p_authorized_at: rows[0].created_at,
        }),
      }, fetcher);
      savedValue = await saved.json();
    } catch {
      throw new OAuthStageError('store_failed', { httpStatus: 503 });
    }
    if (savedValue !== true) {
      throw new OAuthStageError('store_failed', { httpStatus: 409 });
    }

    // Consume the transaction only now that the connection is stored. If
    // this delete fails, the row still expires within its TTL and the
    // provider code is already spent, so the callback cannot be replayed
    // into a second connection.
    try {
      const consumeParams = new URLSearchParams({
        state_hash: 'eq.' + hash, provider: 'eq.' + provider,
        owner_id: 'eq.' + account.uid,
      });
      await supabaseRequest(env, 'ifund_oauth_transactions?' + consumeParams.toString(), {
        method: 'DELETE', headers: { Prefer: 'return=minimal' },
      }, fetcher);
    } catch {
      // Connection is stored; expiry + spent provider code bound the replay risk.
    }
    return response(200, { provider, status: 'connected', verified: true });
  } catch (e) {
    return callbackStageResponse(e);
  }
}

export const oauthProviders = Object.freeze(Object.keys(PROVIDERS));
