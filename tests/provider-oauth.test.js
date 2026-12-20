import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { encryptOAuthValue, routeOAuthRequest as routeOAuth, oauthProviders } from '../worker/oauth.js';
import { routeAccountRequest } from '../worker/accountRoutes.js';
import worker from '../worker/index.js';

function routeOAuthRequest(request, env, fetcher) {
  if (!fetcher) return routeOAuth(request, env);
  return routeOAuth(request, env, (url, options) => String(url).endsWith('/rpc/ifund_current_account_is_active')
    ? Response.json(true) : fetcher(url, options));
}

test('inactive members cannot initiate a provider connection', async () => {
  const result = await routeOAuth(signedIn(), env, async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_account_is_active')) return Response.json(false);
    assert.fail('Inactive accounts must not create provider transactions');
  });
  assert.equal(result.status, 401);
});

const uid = 'a09c3b82-1758-454d-912c-e69ea4136daa';
const base = 'https://interplanetaryfund.com';
const key = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const opaqueSecretKey = ['sb', 'secret'].join('_') + '_test_key_for_oauth_vault_123456';
const env = {
  OAUTH_API_ENABLED: 'true',
  SUPABASE_URL: 'https://ssibsfmtodgximseeqsv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  SUPABASE_SECRET_KEY: opaqueSecretKey,
  OAUTH_ENCRYPTION_KEY: key,
  OAUTH_FRONTEND_ORIGINS: 'https://interplanetaryfund.com,https://www.interplanetaryfund.com',
  GOOGLE_OAUTH_CLIENT_ID: 'google-client-id',
  GOOGLE_OAUTH_CLIENT_SECRET: 'google-client-secret',
  META_OAUTH_CLIENT_ID: '1427538482140267',
  META_OAUTH_CLIENT_SECRET: 'meta-app-secret-placeholder',
  META_PAGES_APPROVED: 'true',
  INSTAGRAM_BUSINESS_APPROVED: 'true',
  INSTAGRAM_OAUTH_CLIENT_ID: 'instagram-app-client-id',
  INSTAGRAM_OAUTH_CLIENT_SECRET: 'instagram-app-client-secret',
  YOUTUBE_OAUTH_ENABLED: 'true',
  YOUTUBE_UPLOAD_APPROVED: 'true',
  TIKTOK_LOGIN_ENABLED: 'true',
  TIKTOK_VIDEO_UPLOAD_APPROVED: 'true',
  TIKTOK_CLIENT_KEY: 'tiktok-client-key',
  TIKTOK_CLIENT_SECRET: 'tiktok-client-secret',
};
const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
async function hash(value) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}
function signedIn() {
  return new Request(base + '/api/oauth/google/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
}
test('OAuth vault migration records token expiry, key version, and private audit events', () => {
  const migration = readFileSync(
    new URL('../supabase/migrations/20261109140000_ifund_provider_oauth_expiry_audit.sql', import.meta.url),
    'utf8',
  );
  assert.match(migration, /expires_at timestamptz/);
  assert.match(migration, /refresh_expires_at timestamptz/);
  assert.match(migration, /key_version smallint/);
  assert.match(migration, /ifund_provider_connection_events/);
  assert.match(migration, /alter table public\.ifund_provider_connection_events enable row level security/);
  assert.match(migration, /revoke all privileges[\s\S]*from public, anon, authenticated/);
  assert.match(migration, /grant all privileges[\s\S]*to service_role/);
  assert.match(migration, /p_event_type text/);
  assert.ok(migration.includes('perform public.ifund_store_provider_connection_v2('));
  assert.ok(migration.includes('create or replace function public.ifund_store_provider_connection('));
  assert.match(migration, /function public\.ifund_store_provider_connection_v2/);
  assert.doesNotMatch(migration, /drop function if exists public\.ifund_store_provider_connection\(/);
  assert.match(migration, /grant execute[\s\S]*to service_role/);
});

test('provider registry contains only providers with implemented OAuth profile verification', () => {
  assert.deepEqual(oauthProviders, ['google', 'youtube', 'linkedin', 'discord', 'github', 'twitch', 'slack', 'patreon', 'eventbrite', 'pinterest', 'reddit', 'x', 'tiktok', 'facebook_pages', 'instagram', 'notion', 'todoist']);
});
test('encryption envelope round-trips without exposing plaintext', async () => {
  const envelope = await encryptOAuthValue({ access_token: 'do-not-leak' }, env);
  assert.equal(envelope.version, 1);
  assert.doesNotMatch(JSON.stringify(envelope), /do-not-leak/);
  assert.ok(envelope.iv && envelope.ciphertext);
});
test('OAuth endpoints fail closed until service secrets and callback origin are configured', async () => {
  const r = await routeOAuthRequest(signedIn(), { ...env, SUPABASE_SECRET_KEY: '' });
  assert.equal(r.status, 503);
  const disabled = await routeOAuthRequest(signedIn(), { ...env, OAUTH_API_ENABLED: 'false' });
  assert.equal(disabled.status, 503);
  const badOrigin = await routeOAuthRequest(signedIn(), { ...env, OAUTH_FRONTEND_ORIGINS: '' });
  assert.equal(badOrigin.status, 503);
  const invalidEncryptionKey = await routeOAuthRequest(signedIn(), {
    ...env, OAUTH_ENCRYPTION_KEY: '!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
  });
  assert.equal(invalidEncryptionKey.status, 503);
});

// Regression: production 2026-11-28 — Google/YouTube readiness reported
// true (provider credentials bound) while every start failed with the
// runtime-gate 503, because readiness only checks provider credentials and
// never checks the runtime gate (service secret key + 32-byte encryption
// key). Readiness-true must never be read as start-works.
test('readiness reports Google ready while start fails closed on a bad runtime secret', async () => {
  const memberFetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    throw Error('unexpected fetch');
  };
  for (const broken of [
    { OAUTH_ENCRYPTION_KEY: '!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!' },
    { SUPABASE_SECRET_KEY: '' },
  ]) {
    const brokenEnv = { ...env, ...broken };
    const readiness = await routeOAuthRequest(
      new Request(base + '/api/oauth/readiness', {
        headers: { authorization: 'Bearer verified.test.jwt', origin: base },
      }),
      brokenEnv, memberFetcher,
    );
    assert.equal(readiness.status, 200);
    const readyPayload = await readiness.json();
    assert.equal(readyPayload.enabled, true);
    assert.equal(readyPayload.providers.google, true);
    const start = await routeOAuthRequest(signedIn(), brokenEnv, memberFetcher);
    assert.equal(start.status, 503);
    assert.equal((await start.json()).error, 'Provider connections are not configured.');
  }
});

test('OAuth connection status is available in an OAuth-enabled production environment without preview migration flag', async () => {
  const request = new Request(base + '/api/account/connections', {
    headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).includes('/rest/v1/ifund_connections?')) {
      return Response.json([{ id: 'connection-1', provider: 'google', status: 'connected', verified_at: '2026-11-09T12:00:00.000Z' }]);
    }
    throw Error('unexpected fetch');
  };
  const r = await routeAccountRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), [{
    provider: 'google',
    status: 'connected',
    verified_at: '2026-11-09T12:00:00.000Z',
  }]);
});
test('account connection status remains disabled when OAuth and preview migration are both off', async () => {
  const request = new Request(base + '/api/account/connections', {
    headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const r = await routeAccountRequest(request, { ...env, OAUTH_API_ENABLED: 'false' }, async () => {
    throw Error('must not fetch');
  });
  assert.equal(r.status, 503);
});


test('Worker CORS allows only the configured frontend origin and answers preflight', async () => {
  const request = new Request('https://oauth-api.example/api/oauth/google/start', {
    method: 'OPTIONS',
    headers: {
      origin: base,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  const r = await worker.fetch(request, env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), base);
  assert.equal(r.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  const denied = await worker.fetch(new Request(request.url, {
    method: 'OPTIONS',
    headers: { origin: 'https://attacker.example' },
  }), env);
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});


test('provider status exposes readiness booleans only and respects provider approval gates', async () => {
  const request = new Request(base + '/api/oauth/status', {
    headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_user_is_verified_admin')) return Response.json(true);
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  const payload = await r.json();
  assert.equal(payload.enabled, true);
  assert.deepEqual(payload.providers, {
    google: true,
    youtube: true,
    linkedin: false,
    discord: false,
    github: false,
    twitch: false,
    slack: false,
    patreon: false,
    eventbrite: false,
    pinterest: false,
    reddit: false,
    x: false,
    tiktok: true,
    facebook_pages: true,
    instagram: true,
    notion: false,
    todoist: false,
  });
  assert.equal(JSON.stringify(payload).includes('client-secret'), false);
});

test('unsupported providers and methods are rejected before remote calls', async () => {
  const unsupported = await routeOAuthRequest(
    new Request(base + '/api/oauth/facebook/start', { method: 'POST', headers: { origin: base } }), env,
    () => { throw Error('must not fetch'); },
  );
  assert.equal(unsupported.status, 404);
  const method = await routeOAuthRequest(
    new Request(base + '/api/oauth/google/start', { method: 'GET', headers: { origin: base } }), env,
    () => { throw Error('must not fetch'); },
  );
  assert.equal(method.status, 405);
});
test('OAuth start requires a verified signed-in owner', async () => {
  const r = await routeOAuthRequest(signedIn(), env, async () => Response.json({ error: 'no session' }, { status: 401 }));
  assert.equal(r.status, 401);
});
test('Google start stores only state hash and encrypted PKCE verifier and returns fixed callback', async () => {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    if (options.method === 'POST') {
      assert.equal(options.headers.apikey, env.SUPABASE_SECRET_KEY);
      assert.equal(options.headers.Authorization, undefined);
      return new Response(null, { status: 201 });
    }
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(signedIn(), env, fetcher);
  assert.equal(r.status, 200);
  const payload = await r.json();
  const auth = new URL(payload.authorization_url);
  assert.equal(auth.origin, 'https://accounts.google.com');
  assert.equal(auth.searchParams.get('redirect_uri'), base + '/oauth/callback/google');
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(auth.searchParams.get('code_challenge'));
  const insert = calls.find(x => x.url.includes('ifund_oauth_transactions') && x.options.method === 'POST');
  const row = JSON.parse(insert.options.body);
  assert.match(row.state_hash, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(row.owner_id, uid);
  assert.doesNotMatch(JSON.stringify(row), /code_verifier|google-client-secret/);
  assert.ok(row.verifier_ciphertext.ciphertext);
  assert.equal(r.headers.get('set-cookie'), null);
});
test('TikTok web authorization uses client_key and does not send mobile-only PKCE', async () => {
  const request = new Request(base + '/api/oauth/tiktok/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE' || options.method === 'POST') return new Response(null, { status: 204 });
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(request, env, fetcher);
  const auth = new URL((await r.json()).authorization_url);
  assert.equal(auth.searchParams.get('client_key'), env.TIKTOK_CLIENT_KEY);
  assert.equal(auth.searchParams.has('client_id'), false);
  assert.equal(auth.searchParams.has('code_challenge'), false);
  assert.equal(auth.searchParams.get('scope'), 'user.info.basic,video.list,video.upload');
});

test('YouTube uses the Google OAuth client with explicit YouTube scopes', async () => {
  const request = new Request(base + '/api/oauth/youtube/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE' || options.method === 'POST') return new Response(null, { status: 204 });
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(request, env, fetcher);
  const auth = new URL((await r.json()).authorization_url);
  assert.equal(auth.origin, 'https://accounts.google.com');
  assert.equal(auth.searchParams.get('client_id'), env.GOOGLE_OAUTH_CLIENT_ID);
  assert.ok(auth.searchParams.get('scope').includes('https://www.googleapis.com/auth/youtube.upload'));
  assert.ok(auth.searchParams.get('scope').includes('https://www.googleapis.com/auth/youtube.readonly'));
  assert.equal(auth.searchParams.get('redirect_uri'), base + '/oauth/callback/youtube');
});
test('Meta Facebook Pages authorization requests comma-separated Page permissions', async () => {
  const request = new Request(base + '/api/oauth/facebook_pages/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE' || options.method === 'POST') return new Response(null, { status: 204 });
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(request, env, fetcher);
  const auth = new URL((await r.json()).authorization_url);
  assert.equal(auth.origin, 'https://www.facebook.com');
  assert.equal(auth.searchParams.get('client_id'), env.META_OAUTH_CLIENT_ID);
  assert.ok(auth.searchParams.get('scope').includes('pages_show_list,pages_read_engagement,pages_manage_posts'));
  assert.equal(auth.searchParams.has('code_challenge'), false);
});
test('Instagram Login uses its dedicated OAuth endpoints and business scopes', async () => {
  const request = new Request(base + '/api/oauth/instagram/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const fetcher = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE' || options.method === 'POST') return new Response(null, { status: 204 });
    throw Error('unexpected fetch');
  };
  const r = await routeOAuthRequest(request, env, fetcher);
  const auth = new URL((await r.json()).authorization_url);
  assert.equal(auth.origin, 'https://www.instagram.com');
  assert.equal(auth.searchParams.get('client_id'), env.INSTAGRAM_OAUTH_CLIENT_ID);
  assert.ok(auth.searchParams.get('scope').includes('instagram_business_content_publish'));
  assert.equal(auth.searchParams.get('redirect_uri'), base + '/oauth/callback/instagram');
});
test('Instagram Login never falls back to the parent Meta App credentials', async () => {
  const request = new Request(base + '/api/oauth/instagram/start', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const r = await routeOAuthRequest(request, {
    ...env,
    INSTAGRAM_OAUTH_CLIENT_ID: '',
    INSTAGRAM_OAUTH_CLIENT_SECRET: '',
  }, async () => {
    throw Error('Instagram credentials must be checked before any provider request');
  });
  assert.equal(r.status, 503);
});

test('Meta callback verifies granted Page scopes and a publishable Page before storing tokens', async () => {
  const state = 'meta-state-token';
  const verifierCiphertext = await encryptOAuthValue({ verifier: 'unused-verifier' }, env);
  const tx = {
    state_hash: await hash(state), owner_id: uid, provider: 'facebook_pages', verifier_ciphertext: verifierCiphertext, created_at: "2026-11-11T08:00:00Z", expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    redirect_uri: base + '/oauth/callback/facebook_pages',
  };
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) return Response.json([tx]);
    if (target.startsWith('https://graph.facebook.com/v26.0/oauth/access_token?')) {
      const query = new URL(target).searchParams;
      assert.equal(query.get('code'), 'meta-code');
      assert.equal(query.get('redirect_uri'), tx.redirect_uri);
      return Response.json({ access_token: 'meta-user-token', token_type: 'bearer', expires_in: 3600 });
    }
    if (target === 'https://graph.facebook.com/v26.0/me?fields=id,name,email') {
      return Response.json({ id: 'meta-user-1', name: 'IFund Admin' });
    }
    if (target === 'https://graph.facebook.com/v26.0/me/permissions') {
      return Response.json({ data: [
        { permission: 'pages_show_list', status: 'granted' },
        { permission: 'pages_read_engagement', status: 'granted' },
        { permission: 'pages_manage_posts', status: 'granted' },
      ] });
    }
    if (target === 'https://graph.facebook.com/v26.0/me/accounts?fields=id,name,tasks&limit=100') {
      return Response.json({ data: [{ id: 'page-1', name: 'IFund Page', tasks: ['CREATE_CONTENT'] }] });
    }
    if (target.includes('/ifund_provider_tokens?')) return Response.json([]);
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_provider, 'facebook_pages');
      assert.equal(body.p_provider_subject, 'meta-user-1');
      assert.deepEqual(body.p_granted_scopes.sort(), ['pages_manage_posts', 'pages_read_engagement', 'pages_show_list']);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/facebook_pages/callback', {
    method: 'POST',
    headers: { authorization: 'Bearer verified.test.jwt', origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'meta-code', state, redirect_uri: tx.redirect_uri }),
  });
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'connected');
});
test('Instagram callback exchanges short token for long-lived token before encrypted storage', async () => {
  const state = 'instagram-state-token';
  const verifierCiphertext = await encryptOAuthValue({ verifier: 'unused-verifier' }, env);
  const tx = {
    state_hash: await hash(state), owner_id: uid, provider: 'instagram', verifier_ciphertext: verifierCiphertext, created_at: "2026-11-11T08:00:00Z", expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    redirect_uri: base + '/oauth/callback/instagram',
  };
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) return Response.json([tx]);
    if (target === 'https://api.instagram.com/oauth/access_token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('client_id'), env.INSTAGRAM_OAUTH_CLIENT_ID);
      assert.equal(form.get('grant_type'), 'authorization_code');
      return Response.json({
        access_token: 'instagram-short-token',
        user_id: 'instagram-user-1',
        permissions: ['instagram_business_basic', 'instagram_business_content_publish'],
      });
    }
    if (target.startsWith('https://graph.instagram.com/access_token?')) {
      const query = new URL(target).searchParams;
      assert.equal(query.get('access_token'), 'instagram-short-token');
      assert.equal(query.get('grant_type'), 'ig_exchange_token');
      return Response.json({ access_token: 'instagram-long-token', token_type: 'bearer', expires_in: 5184000 });
    }
    if (target === 'https://graph.instagram.com/me?fields=user_id,username') {
      assert.equal(options.headers.authorization, 'Bearer instagram-long-token');
      return Response.json({ user_id: 'instagram-user-1', username: 'ifund' });
    }
    if (target.includes('/ifund_provider_tokens?')) return Response.json([]);
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_provider, 'instagram');
      assert.equal(body.p_provider_subject, 'instagram-user-1');
      assert.ok(body.p_token_ciphertext.ciphertext);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/instagram/callback', {
    method: 'POST',
    headers: { authorization: 'Bearer verified.test.jwt', origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'ig-code', state, redirect_uri: tx.redirect_uri }),
  });
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'connected');
});

test('callback consumes one-use state, verifies identity, and persists only encrypted tokens', async () => {
  const state = 'test-state-token';
  const verifier = 'test-pkce-verifier';
  const stateHash = await hash(state);
  const verifierCiphertext = await encryptOAuthValue({ verifier }, env);
  const tx = {
    state_hash: stateHash, owner_id: uid, provider: 'google', verifier_ciphertext: verifierCiphertext, created_at: "2026-11-11T08:00:00Z", expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    redirect_uri: base + '/oauth/callback/google',
  };
  const calls = [];
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) return Response.json([tx]);
    if (target === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('code_verifier'), verifier);
      assert.equal(form.get('redirect_uri'), tx.redirect_uri);
      return Response.json({ access_token: 'secret-access-token', refresh_token: 'secret-refresh-token', token_type: 'Bearer', expires_in: 3600 });
    }
    if (target === 'https://openidconnect.googleapis.com/v1/userinfo') {
      assert.equal(options.headers.authorization, 'Bearer secret-access-token');
      return Response.json({ sub: 'google-user-1', email: 'person@example.test' });
    }
    if (target.includes('/ifund_provider_tokens?')) return Response.json([]);
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_owner_id, uid);
      assert.equal(body.p_provider_subject, 'google-user-1');
      assert.deepEqual(body.p_granted_scopes, []);
      assert.equal(body.p_key_version, 1);
      assert.equal(body.p_event_type, 'connected');
      assert.ok(body.p_expires_at === null || typeof body.p_expires_at === 'string');
      assert.doesNotMatch(JSON.stringify(body.p_token_ciphertext), /secret-access-token|secret-refresh-token/);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/google/callback', {
    method: 'POST',
    headers: { authorization: 'Bearer verified.test.jwt', origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({
      code: 'one-time-code', state, redirect_uri: tx.redirect_uri,
      scopes: 'openid email profile admin',
    }),
  });
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'connected');
  assert.ok(calls.some(x => x.options.method === 'DELETE'));
  assert.ok(calls.some(x => x.target.includes('/rpc/ifund_store_provider_connection')));
});

test('Google refresh rotates the access token, preserves an omitted refresh token and returns no credentials', async () => {
  const stored = await encryptOAuthValue({
    access_token: 'old-google-access-token',
    refresh_token: 'stable-google-refresh-token',
    scope: 'openid email profile',
  }, env);
  const calls = [];
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/rest/v1/ifund_provider_tokens?')) {
      return Response.json([{
        provider_subject: 'google-user-1',
        token_ciphertext: stored, updated_at: "2026-11-11T08:00:00Z",
        granted_scopes: ['openid', 'email', 'profile'],
      }]);
    }
    if (target === 'https://oauth2.googleapis.com/token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('grant_type'), 'refresh_token');
      assert.equal(form.get('refresh_token'), 'stable-google-refresh-token');
      return Response.json({
        access_token: 'new-google-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
      });
    }
    if (target === 'https://openidconnect.googleapis.com/v1/userinfo') {
      assert.equal(options.headers.authorization, 'Bearer new-google-access-token');
      return Response.json({ sub: 'google-user-1', email: 'person@example.test' });
    }
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_provider_subject, 'google-user-1');
      assert.deepEqual(body.p_granted_scopes, ['openid', 'email', 'profile']);
      assert.equal(body.p_key_version, 1);
      assert.equal(body.p_event_type, 'refreshed');
      assert.ok(body.p_expires_at === null || typeof body.p_expires_at === 'string');
      assert.doesNotMatch(JSON.stringify(body.p_token_ciphertext), /new-google-access-token|stable-google-refresh-token/);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/google/refresh', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 200);
  const payload = await r.json();
  assert.equal(payload.refreshed, true);
  assert.equal(payload.provider, 'google');
  assert.equal(JSON.stringify(payload).includes('new-google-access-token'), false);
  assert.ok(calls.some(call => call.target.includes('/rpc/ifund_store_provider_connection')));
});
test('refresh rejects a saved connection without a refresh token without contacting the provider', async () => {
  const stored = await encryptOAuthValue({ access_token: 'old-access-token' }, env);
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).includes('/rest/v1/ifund_provider_tokens?')) {
      return Response.json([{
        provider_subject: 'google-user-1',
        token_ciphertext: stored, updated_at: "2026-11-11T08:00:00Z",
        granted_scopes: [],
      }]);
    }
    throw Error('provider token endpoint must not be called');
  };
  const request = new Request(base + '/api/oauth/google/refresh', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const r = await routeOAuthRequest(request, env, fetcher);
  assert.equal(r.status, 409);
});

test('X requests the posting scope only after explicit approval', async () => {
  const start = async (approved) => {
    const xEnv = {
      ...env,
      X_OAUTH_USER_ENABLED: 'true',
      X_OAUTH_CLIENT_ID: 'x-client-id',
      X_OAUTH_CLIENT_SECRET: 'x-client-secret',
      X_PUBLISHING_APPROVED: approved ? 'true' : 'false',
    };
    const request = new Request(base + '/api/oauth/x/start', {
      method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
    });
    const fetcher = async (url, options = {}) => {
      const target = String(url);
      if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
      if (target.includes('/ifund_oauth_transactions?expires_at=')) return new Response(null, { status: 204 });
      if (target.endsWith('/ifund_oauth_transactions')) return new Response(null, { status: 201 });
      throw Error('unexpected fetch: ' + target);
    };
    const r = await routeOAuthRequest(request, xEnv, fetcher);
    assert.equal(r.status, 200);
    return new URL((await r.json()).authorization_url).searchParams.get('scope');
  };
  assert.equal(await start(false), 'users.read tweet.read offline.access');
  assert.equal(await start(true), 'users.read tweet.read offline.access tweet.write');
});

test('X confidential OAuth code exchange uses Basic auth without duplicate client_id', async () => {
  const xEnv = {
    ...env,
    X_OAUTH_USER_ENABLED: 'true',
    X_OAUTH_CLIENT_ID: 'x-client-id',
    X_OAUTH_CLIENT_SECRET: 'x-client-secret',
  };
  const state = 'x-state-token';
  const verifier = 'x-pkce-verifier';
  const tx = {
    state_hash: await hash(state),
    owner_id: uid,
    provider: 'x',
    verifier_ciphertext: await encryptOAuthValue({ verifier }, xEnv),
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    created_at: new Date().toISOString(),
    redirect_uri: base + '/oauth/callback/x',
  };
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) return Response.json([tx]);
    if (target === 'https://api.x.com/2/oauth2/token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(form.get('code_verifier'), verifier);
      assert.equal(form.get('client_id'), null);
      assert.equal(options.headers.authorization, 'Basic ' + btoa('x-client-id:x-client-secret'));
      return Response.json({
        access_token: 'x-access-token',
        refresh_token: 'x-refresh-token',
        token_type: 'bearer',
        expires_in: 7200,
        scope: 'users.read tweet.read offline.access',
      });
    }
    if (target === 'https://api.x.com/2/users/me?user.fields=id,name,username') {
      assert.equal(options.headers.authorization, 'Bearer x-access-token');
      return Response.json({ data: { id: 'x-user-1', name: 'IFund', username: 'ifund' } });
    }
    if (target.includes('/ifund_provider_tokens?')) return Response.json([]);
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_provider, 'x');
      assert.equal(body.p_provider_subject, 'x-user-1');
      assert.deepEqual(body.p_granted_scopes, ['users.read', 'tweet.read', 'offline.access']);
      assert.doesNotMatch(JSON.stringify(body.p_token_ciphertext), /x-access-token|x-refresh-token/);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/x/callback', {
    method: 'POST',
    headers: { authorization: 'Bearer verified.test.jwt', origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'x-code', state, redirect_uri: tx.redirect_uri }),
  });
  const r = await routeOAuthRequest(request, xEnv, fetcher);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'connected');
});

test('X confidential refresh uses Basic auth without duplicate client_id', async () => {
  const xEnv = {
    ...env,
    X_OAUTH_USER_ENABLED: 'true',
    X_OAUTH_CLIENT_ID: 'x-client-id',
    X_OAUTH_CLIENT_SECRET: 'x-client-secret',
  };
  const stored = await encryptOAuthValue({
    access_token: 'old-x-access-token',
    refresh_token: 'x-refresh-token',
    scope: 'users.read tweet.read offline.access',
  }, xEnv);
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/rest/v1/ifund_provider_tokens?')) {
      return Response.json([{
        provider_subject: 'x-user-1',
        token_ciphertext: stored, updated_at: "2026-11-11T08:00:00Z",
        granted_scopes: ['users.read', 'tweet.read', 'offline.access'],
      }]);
    }
    if (target === 'https://api.x.com/2/oauth2/token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('grant_type'), 'refresh_token');
      assert.equal(form.get('refresh_token'), 'x-refresh-token');
      assert.equal(form.get('client_id'), null);
      assert.equal(options.headers.authorization, 'Basic ' + btoa('x-client-id:x-client-secret'));
      return Response.json({
        access_token: 'new-x-access-token',
        refresh_token: 'rotated-x-refresh-token',
        token_type: 'bearer',
        expires_in: 7200,
        scope: 'users.read tweet.read offline.access',
      });
    }
    if (target === 'https://api.x.com/2/users/me?user.fields=id,name,username') {
      assert.equal(options.headers.authorization, 'Bearer new-x-access-token');
      return Response.json({ data: { id: 'x-user-1', name: 'IFund', username: 'ifund' } });
    }
    if (target.includes('/rpc/ifund_store_provider_connection')) {
      const body = JSON.parse(options.body);
      assert.equal(body.p_provider_subject, 'x-user-1');
      assert.doesNotMatch(JSON.stringify(body.p_token_ciphertext), /new-x-access-token|rotated-x-refresh-token/);
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + target);
  };
  const request = new Request(base + '/api/oauth/x/refresh', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const r = await routeOAuthRequest(request, xEnv, fetcher);
  assert.equal(r.status, 200);
  const payload = await r.json();
  assert.equal(payload.refreshed, true);
  assert.equal(payload.provider, 'x');
});

test('OAuth callback rejects non-JSON bodies before consuming state', async () => {
  let transactionCalls = 0;
  const request = new Request(base + '/api/oauth/google/callback', {
    method: 'POST',
    headers: {
      authorization: 'Bearer verified.test.jwt',
      origin: base,
      'content-type': 'text/plain',
    },
    body: JSON.stringify({
      code: 'one-time-code',
      state: 'state-1',
      redirect_uri: base + '/oauth/callback/google',
    }),
  });
  const r = await routeOAuthRequest(request, env, async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) transactionCalls += 1;
    throw Error('unexpected provider or database request');
  });
  assert.equal(r.status, 400);
  assert.equal(transactionCalls, 0);
});

test('callback rejects replayed or mismatched state without exchanging a code', async () => {
  let tokenCalls = 0;
  const request = new Request(base + '/api/oauth/google/callback', {
    method: 'POST',
    headers: { authorization: 'Bearer verified.test.jwt', origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({
      code: 'one-time-code', state: 'state-1',
      redirect_uri: base + '/oauth/callback/google',
    }),
  });
  const r = await routeOAuthRequest(request, env, async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.includes('/ifund_oauth_transactions?')) return Response.json([]);
    if (target === 'https://oauth2.googleapis.com/token') tokenCalls += 1;
    throw Error('must not fetch');
  });
  assert.equal(r.status, 400);
  assert.equal(tokenCalls, 0);
});

test('disconnect uses only the authenticated member JWT and works with provider credentials disabled', async () => {
  const request = new Request(base + '/api/oauth/google/disconnect', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
    body: JSON.stringify({ owner_id: 'another-user' }),
  });
  const result = await routeOAuthRequest(request, { ...env, OAUTH_API_ENABLED: 'false' }, async (url, options) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    assert.ok(String(url).endsWith('/rpc/ifund_disconnect_provider'));
    assert.equal(options.headers.authorization, 'Bearer verified.test.jwt');
    assert.equal(options.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
    assert.deepEqual(JSON.parse(options.body), { p_provider: 'google' });
    return Response.json(true);
  });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { provider: 'google', status: 'disconnected' });
});

test('disconnect denies an unrelated origin or missing member', async () => {
  for (const [origin, status] of [['https://other.example', 403], [base, 401]]) {
    const result = await routeOAuth(new Request(base + '/api/oauth/google/disconnect', {
      method: 'POST', headers: { origin },
    }), env, () => assert.fail('no upstream call expected'));
    assert.equal(result.status, status);
  }
});

test('disconnect never follows an upstream redirect carrying member authorization', async () => {
  const request = new Request(base + '/api/oauth/google/disconnect', {
    method: 'POST', headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const result = await routeOAuthRequest(request, { ...env, OAUTH_API_ENABLED: 'false' }, async (url, options) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    assert.ok(String(url).endsWith('/rpc/ifund_disconnect_provider'));
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://other.example/');
  });
  assert.equal(result.status, 503);
});

test('enabled Connections reports provider availability before credentials are installed', async () => {
  const { GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, ...remaining } = env;
  for (const key of Object.keys(remaining)) {
    if (/CLIENT_(ID|KEY|SECRET)$/.test(key)) delete remaining[key];
  }
  const request = new Request(base + '/api/oauth/status', {
    headers: { authorization: 'Bearer verified.test.jwt', origin: base },
  });
  const result = await routeOAuthRequest(request, { ...remaining, OAUTH_ENCRYPTION_KEY: '' }, async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_user_is_verified_admin')) return Response.json(true);
    throw Error('unexpected fetch');
  });
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.enabled, true);
  assert.equal(data.storage_ready, false);
  assert.equal(Object.keys(data.providers).length, 17);
  assert.ok(Object.values(data.providers).every(value => value === false));
});
