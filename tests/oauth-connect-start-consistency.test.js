import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routeOAuthRequest as routeOAuth } from '../worker/oauth.js';

// Live 2026-11-28: the Connections page reported Google "Secure sign-in
// ready: true" while every Connect start failed 503 on the OAuth runtime
// gate. Readiness only checked the provider's own client credentials;
// start also requires the full runtime (service key, encryption key, valid
// frontend origins). The two facts are kept separate on purpose — providers
// answers "are the credentials bound", runtime_ready answers "can start
// actually run" — and the page must check BOTH before offering Connect.
// These tests pin that separation and the agreement between them.

const uid = 'a09c3b82-1758-454d-912c-e69ea4136daa';
const base = 'https://interplanetaryfund.com';
const env = {
  OAUTH_API_ENABLED: 'true',
  SUPABASE_URL: 'https://ssibsfmtodgximseeqsv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  SUPABASE_SECRET_KEY: 'test-only-service-key-for-oauth-vault-000000',
  OAUTH_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  OAUTH_FRONTEND_ORIGINS: 'https://interplanetaryfund.com,https://www.interplanetaryfund.com',
  GOOGLE_OAUTH_CLIENT_ID: 'google-client-id',
  GOOGLE_OAUTH_CLIENT_SECRET: 'google-client-secret',
  YOUTUBE_OAUTH_ENABLED: 'true',
};
function routeOAuthRequest(request, env, fetcher) {
  if (!fetcher) return routeOAuth(request, env);
  return routeOAuth(request, env, (url, options) => String(url).endsWith('/rpc/ifund_current_account_is_active')
    ? Response.json(true) : fetcher(url, options));
}
function memberFetcher() {
  return async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    throw Error('unexpected fetch: ' + url);
  };
}
function readinessRequest() {
  return new Request(base + '/api/oauth/readiness', {
    headers: { origin: base, authorization: 'Bearer verified.test.jwt' },
  });
}
function startRequest() {
  return new Request(base + '/api/oauth/google/start', {
    method: 'POST', headers: { origin: base, authorization: 'Bearer verified.test.jwt' },
  });
}

test('readiness separates credentials from runtime when the OAuth encryption key is invalid', async () => {
  const broken = { ...env, OAUTH_ENCRYPTION_KEY: 'not-a-32-byte-key' };
  const readiness = await routeOAuthRequest(readinessRequest(), broken, memberFetcher());
  assert.equal(readiness.status, 200);
  const payload = await readiness.json();
  assert.equal(payload.enabled, true);
  // Credentials are bound, so the provider stays reported ready; the
  // service runtime is what is broken, and that is reported separately.
  assert.equal(payload.providers.google, true);
  assert.equal(payload.runtime_ready, false);
  const start = await routeOAuthRequest(startRequest(), broken, () => assert.fail('no upstream call expected'));
  assert.equal(start.status, 503);
  assert.equal((await start.json()).error, 'Provider connections are not configured.');
});

test('readiness separates credentials from runtime when the Supabase service key is missing', async () => {
  const broken = { ...env, SUPABASE_SECRET_KEY: '' };
  const readiness = await routeOAuthRequest(readinessRequest(), broken, memberFetcher());
  assert.equal(readiness.status, 200);
  const payload = await readiness.json();
  assert.equal(payload.providers.google, true);
  assert.equal(payload.runtime_ready, false);
  const start = await routeOAuthRequest(startRequest(), broken, () => assert.fail('no upstream call expected'));
  assert.equal(start.status, 503);
});

test('readiness and start agree when the runtime is fully configured', async () => {
  const readiness = await routeOAuthRequest(readinessRequest(), env, memberFetcher());
  assert.equal(readiness.status, 200);
  const payload = await readiness.json();
  assert.equal(payload.runtime_ready, true);
  assert.equal(payload.providers.google, true);
  const fetcher = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    if (options.method === 'POST') return new Response(null, { status: 201 });
    throw Error('unexpected fetch: ' + url);
  };
  const start = await routeOAuthRequest(startRequest(), env, fetcher);
  assert.equal(start.status, 200);
  const auth = new URL((await start.json()).authorization_url);
  assert.equal(auth.origin, 'https://accounts.google.com');
  assert.equal(auth.searchParams.get('redirect_uri'), base + '/oauth/callback/google');
});

test('Connections offers Connect only when credentials and runtime are both ready', async () => {
  // Connections shell + shared hook/panel (also used by onboarding).
  const page = readFileSync(new URL('../apps/web/src/pages/Connections.jsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../apps/web/src/hooks/useConnectionWorkspace.js', import.meta.url), 'utf8')
    + readFileSync(new URL('../apps/web/src/components/connections/ConnectionDetailPanel.jsx', import.meta.url), 'utf8');
  // The page reads runtime_ready from the readiness payload, shows it in
  // the administrator diagnostics, and blocks Connect when it is known
  // false — so a broken runtime shows "isn't set up yet" instead of a
  // Connect button that can never navigate.
  assert.match(page, /runtime_ready/);
  assert.match(page, /runtimeReady!==false/);
  assert.match(page, /Connection service ready:/);
});
