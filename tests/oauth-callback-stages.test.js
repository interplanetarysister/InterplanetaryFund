import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exchangeCode,
  fetchIdentity,
  providerConfig,
  routeOAuthRequest,
  IFUND_OAUTH_USER_AGENT,
} from '../worker/oauth.js';

// Dec 19, 2026: GitHub and LinkedIn completed their provider flows twice but
// IFund returned the same generic "Provider authorization could not be
// verified" both times, with no trace of which callback stage failed. These
// tests pin the coded stage errors, GitHub's 200-with-error exchange body,
// the User-Agent provider APIs require, secret trimming, and the rule that
// the OAuth transaction is consumed only after the connection is stored.

const uid = 'a09c3b82-1758-454d-912c-e69ea4136daa';
const base = 'https://interplanetaryfund.com';
const env = {
  OAUTH_API_ENABLED: 'true',
  SUPABASE_URL: 'https://ssibsfmtodgximseeqsv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_only',
  SUPABASE_SECRET_KEY: 'test-only-service-key-for-oauth-vault-000000',
  OAUTH_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  OAUTH_FRONTEND_ORIGINS: 'https://interplanetaryfund.com,https://www.interplanetaryfund.com',
  GITHUB_OAUTH_ENABLED: 'true',
  GITHUB_OAUTH_CLIENT_ID: '  github-client-id  ',
  GITHUB_OAUTH_CLIENT_SECRET: '  github-client-secret\n',
  LINKEDIN_OIDC_ENABLED: 'true',
  LINKEDIN_OAUTH_CLIENT_ID: 'linkedin-client-id',
  LINKEDIN_OAUTH_CLIENT_SECRET: 'linkedin-client-secret',
};

function callbackRequest(provider = 'github') {
  return new Request(base + '/api/oauth/' + provider + '/callback', {
    method: 'POST',
    headers: {
      origin: base,
      authorization: 'Bearer verified.test.jwt',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      code: 'provider-code',
      state: 'state-value',
      redirect_uri: base + '/oauth/callback/' + provider,
    }),
  });
}

async function stateHash(state = 'state-value') {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  return Buffer.from(digest).toString('base64url');
}

test('providerConfig trims client id and secret before use', () => {
  const config = providerConfig('github', env);
  assert.equal(config.clientId, 'github-client-id');
  assert.equal(config.clientSecret, 'github-client-secret');
});

test('GitHub 200-with-error exchange body is exchange_rejected with the provider code', async () => {
  const config = providerConfig('github', env);
  let seenHeaders;
  const fetcher = async (url, options) => {
    seenHeaders = options.headers;
    return Response.json(
      { error: 'incorrect_client_credentials', error_description: 'must not leak' },
      { status: 200 },
    );
  };
  await assert.rejects(
    exchangeCode('github', config, 'code', 'verifier', base + '/oauth/callback/github', fetcher),
    (e) => {
      assert.equal(e.stage, 'exchange_rejected');
      assert.equal(e.providerError, 'incorrect_client_credentials');
      assert.equal(e.providerStatus, 200);
      assert.doesNotMatch(e.message, /must not leak|github-client-secret/);
      return true;
    },
  );
  assert.equal(seenHeaders['user-agent'], IFUND_OAUTH_USER_AGENT);
});

test('identity fetch sends User-Agent and codes provider rejection', async () => {
  const config = providerConfig('github', env);
  let seenHeaders;
  const fetcher = async (url, options) => {
    seenHeaders = options.headers;
    return Response.json({ message: 'Forbidden' }, { status: 403 });
  };
  await assert.rejects(
    fetchIdentity(config, { access_token: 'token-value' }, fetcher),
    (e) => {
      assert.equal(e.stage, 'identity_rejected');
      assert.equal(e.providerStatus, 403);
      assert.doesNotMatch(e.message, /token-value/);
      return true;
    },
  );
  assert.equal(seenHeaders['user-agent'], IFUND_OAUTH_USER_AGENT);
});

test('callback with no transaction row is tx_not_found and deletes nothing', async () => {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push([String(url), options.method || 'GET']);
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_account_is_active')) return Response.json(true);
    if (String(url).includes('/rest/v1/ifund_oauth_transactions')) return Response.json([]);
    throw Error('unexpected fetch: ' + url);
  };
  const res = await routeOAuthRequest(callbackRequest(), env, fetcher);
  assert.equal(res.status, 400);
  const payload = await res.json();
  assert.equal(payload.stage, 'tx_not_found');
  assert.ok(!calls.some(([, method]) => method === 'DELETE'), 'lookup must not consume the transaction');
});

test('callback with an expired transaction is tx_expired', async () => {
  const hash = await stateHash();
  const fetcher = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_account_is_active')) return Response.json(true);
    if (String(url).includes('/rest/v1/ifund_oauth_transactions')) {
      return Response.json([{
        state_hash: hash, owner_id: uid, provider: 'github',
        verifier_ciphertext: {}, redirect_uri: base + '/oauth/callback/github',
        expires_at: new Date(Date.now() - 1000).toISOString(),
        created_at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      }]);
    }
    throw Error('unexpected fetch: ' + url);
  };
  const res = await routeOAuthRequest(callbackRequest(), env, fetcher);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).stage, 'tx_expired');
});

test('exchange failure leaves the transaction in place and reports the stage', async () => {
  const { encryptOAuthValue } = await import('../worker/oauth.js');
  const hash = await stateHash();
  const verifierCiphertext = await encryptOAuthValue({ verifier: 'verifier-value' }, env);
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push([String(url), options.method || 'GET']);
    if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (String(url).endsWith('/rpc/ifund_current_account_is_active')) return Response.json(true);
    if (String(url).includes('/rest/v1/ifund_oauth_transactions')) {
      return Response.json([{
        state_hash: hash, owner_id: uid, provider: 'github',
        verifier_ciphertext: verifierCiphertext,
        redirect_uri: base + '/oauth/callback/github',
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
      }]);
    }
    if (String(url).startsWith('https://github.com/login/oauth/access_token')) {
      return Response.json({ error: 'incorrect_client_credentials' }, { status: 200 });
    }
    throw Error('unexpected fetch: ' + url);
  };
  const res = await routeOAuthRequest(callbackRequest(), env, fetcher);
  assert.equal(res.status, 400);
  const payload = await res.json();
  assert.equal(payload.stage, 'exchange_rejected');
  assert.equal(payload.provider_error, 'incorrect_client_credentials');
  assert.equal(payload.provider_status, 200);
  assert.ok(!calls.some(([, method]) => method === 'DELETE'),
    'a failed exchange must not burn the transaction');
});

test('successful callback stores first, then consumes the transaction', async () => {
  const { encryptOAuthValue } = await import('../worker/oauth.js');
  const hash = await stateHash();
  const verifierCiphertext = await encryptOAuthValue({ verifier: 'verifier-value' }, env);
  const order = [];
  const fetcher = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return Response.json({ id: uid });
    if (target.endsWith('/rpc/ifund_current_account_is_active')) return Response.json(true);
    if (target.includes('/rest/v1/ifund_oauth_transactions')) {
      order.push(options.method || 'GET');
      if (options.method === 'DELETE') return new Response(null, { status: 204 });
      return Response.json([{
        state_hash: hash, owner_id: uid, provider: 'github',
        verifier_ciphertext: verifierCiphertext,
        redirect_uri: base + '/oauth/callback/github',
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        created_at: new Date().toISOString(),
      }]);
    }
    if (target.startsWith('https://github.com/login/oauth/access_token')) {
      return Response.json({ access_token: 'token-value', token_type: 'bearer', scope: 'read:user' });
    }
    if (target.startsWith('https://api.github.com/user')) {
      assert.equal(options.headers['user-agent'], IFUND_OAUTH_USER_AGENT);
      return Response.json({ id: 12345 });
    }
    if (target.includes('/rest/v1/ifund_provider_tokens')) return Response.json([]);
    if (target.endsWith('/rpc/ifund_store_provider_connection_v3')) {
      order.push('STORE');
      return Response.json(true);
    }
    throw Error('unexpected fetch: ' + url);
  };
  const res = await routeOAuthRequest(callbackRequest(), env, fetcher);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'connected');
  assert.deepEqual(order, ['GET', 'STORE', 'DELETE'],
    'transaction is consumed only after the connection is stored');
});
