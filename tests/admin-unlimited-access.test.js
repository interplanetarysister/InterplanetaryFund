import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isVerifiedAdmin } from '../worker/adminAccess.js';
import { consumeImageQuota } from '../worker/imageStudio.js';
import { reserveTrialContent } from '../worker/trialAiContent.js';
import { routeGeocodeCity } from '../worker/geocodeCity.js';
import { storeMemberMediaBytes } from '../worker/media/memberMedia.js';
import { checkedEmailAddonStatus } from '../apps/web/src/lib/campaignEmailAddon.mjs';

const env = {
  SUPABASE_URL: 'https://ssibsfmtodgximseeqsv.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
  SUPABASE_SECRET_KEY: 'sb_secret_server_only_test_key',
};
const account = { uid: '11111111-1111-4111-8111-111111111111', jwt: 'test.member.access.token' };

test('isVerifiedAdmin trusts only the database verified-admin RPC and fails closed', async () => {
  const seen = [];
  const yes = async (url, init) => { seen.push([String(url), init]); return Response.json(true); };
  assert.equal(await isVerifiedAdmin(env, account.jwt, yes), true);
  assert.match(seen[0][0], /\/rest\/v1\/rpc\/ifund_current_user_is_verified_admin$/);
  assert.equal(seen[0][1].headers.Authorization, 'Bearer ' + account.jwt);

  assert.equal(await isVerifiedAdmin(env, account.jwt, async () => Response.json(false)), false);
  assert.equal(await isVerifiedAdmin(env, account.jwt, async () => Response.json('true')), false);
  assert.equal(await isVerifiedAdmin(env, account.jwt, async () => Response.json(true, { status: 500 })), false);
  assert.equal(await isVerifiedAdmin(env, account.jwt, async () => { throw new Error('down'); }), false);
  assert.equal(await isVerifiedAdmin(env, '', yes), false);
  assert.equal(await isVerifiedAdmin({}, account.jwt, yes), false);
});

test('image quota: verified admin bypasses shared budget/pacing, non-admin stays metered', async () => {
  const calls = [];
  const adminFetcher = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('ifund_current_user_is_verified_admin')) return Response.json(true);
    throw new Error('quota RPC must not be called for a verified admin');
  };
  assert.equal(await consumeImageQuota(env, account, adminFetcher), null);
  assert.equal(calls.length, 1);

  const metered = (allowed) => async (url) => {
    if (String(url).endsWith('ifund_current_user_is_verified_admin')) return Response.json(false);
    if (String(url).endsWith('ifund_ai_image_consume_free_quota')) return Response.json(allowed);
    throw new Error('unexpected ' + url);
  };
  assert.equal(await consumeImageQuota(env, account, metered(true)), null);
  const denied = await consumeImageQuota(env, account, metered(false));
  assert.equal(denied.status, 429);

  // Admin check unavailable -> falls through to the metered path, never open.
  const flaky = async (url) => {
    if (String(url).endsWith('ifund_current_user_is_verified_admin')) throw new Error('down');
    return Response.json(false);
  };
  assert.equal((await consumeImageQuota(env, account, flaky)).status, 429);
});

test('trial creation pool: admin_exempt is allowed and untracked, trial_limit still blocks members', async () => {
  const reserve = (state) => async () => Response.json(state);
  const admin = await reserveTrialContent(env, account.jwt, 'image', crypto.randomUUID(),
    reserve({ allowed: true, state: 'admin_exempt', limit: null }));
  assert.deepEqual(
    { allowed: admin.allowed, tracked: admin.tracked, remaining: admin.remaining },
    { allowed: true, tracked: false, remaining: null });

  const member = await reserveTrialContent(env, account.jwt, 'image', crypto.randomUUID(),
    reserve({ allowed: false, state: 'trial_limit', limit: 15, remaining: 0 }));
  assert.equal(member.allowed, false);
  assert.equal(member.code, 'trial_limit');
});

test('geocode: verified admin skips per-owner limit, global provider pacing still applies', async () => {
  const uid = account.uid;
  const geoEnv = { ...env, IFUND_GEOCODE_ENABLED: 'enabled' };
  const request = () => new Request('https://interplanetaryfund.com/api/geocode/city', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + account.jwt },
    body: JSON.stringify({ city: 'London' }),
  });
  const fixture = ({ admin, quota }) => {
    const buckets = [];
    const fetcher = async (address, init = {}) => {
      const url = new URL(address);
      if (url.pathname === '/auth/v1/user')
        return Response.json({ id: uid, email_confirmed_at: '2026-11-16', is_anonymous: false });
      if (url.pathname === '/rest/v1/ifund_profiles')
        return Response.json([{ id: uid, account_status: 'active', account_deletion_pending: false }]);
      if (url.pathname === '/rest/v1/rpc/ifund_current_user_is_verified_admin')
        return Response.json(admin);
      if (url.pathname === '/rest/v1/rpc/ifund_device_rate_limit') {
        buckets.push(JSON.parse(init.body));
        return Response.json(quota(buckets.length));
      }
      return Response.json([{ lat: '51.5074456', lon: '-0.1277653', name: 'London', addresstype: 'city' }]);
    };
    return { buckets, fetcher };
  };

  // Admin: only the global bucket (limit 1 / 2s) is consumed.
  const a = fixture({ admin: true, quota: () => true });
  assert.equal((await routeGeocodeCity(request(), geoEnv, a.fetcher, null)).status, 200);
  assert.deepEqual(a.buckets.map(b => [b.p_limit, b.p_window_seconds]), [[1, 2]]);

  // Admin still blocked when the global provider pacing bucket is exhausted.
  const b = fixture({ admin: true, quota: () => false });
  assert.equal((await routeGeocodeCity(request(), geoEnv, b.fetcher, null)).status, 429);

  // Non-admin: per-owner bucket (10/min) is consumed first and can block.
  const c = fixture({ admin: false, quota: () => false });
  assert.equal((await routeGeocodeCity(request(), geoEnv, c.fetcher, null)).status, 429);
  assert.deepEqual(c.buckets.map(x => [x.p_limit, x.p_window_seconds]), [[10, 60]]);
});

test('media library: verified admin stores past the count cap, non-admin stays capped', async () => {
  const actor = { id: account.uid, jwt: account.jwt };
  const fullRows = Array.from({ length: 50 }, (_, i) => ({
    id: '22222222-2222-4222-8222-' + String(i).padStart(12, '0'),
    owner_id: actor.id, file_size: 1024,
  }));
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const objects = new Map();
  const bucket = {
    async put(key, bytes) { objects.set(key, bytes); },
    async head(key) { const b = objects.get(key); return b ? { size: b.length, etag: 'etag-1' } : null; },
    async get(key) {
      const b = objects.get(key);
      return b ? { size: b.length, etag: 'etag-1', arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) } : null;
    },
    async delete(key) { objects.delete(key); },
  };
  const fetcher = async (address, init = {}) => {
    const url = String(address);
    if (url.includes('/rest/v1/ifund_member_media') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      return Response.json([{ id: body.id, owner_id: body.owner_id, object_sha256: body.object_sha256 }]);
    }
    throw new Error('unexpected ' + url);
  };

  const stored = await storeMemberMediaBytes(env, fetcher, bucket, actor, {
    bytes: png, type: 'image/png', name: 'admin.png', knownRows: fullRows, adminUnlimited: true,
  });
  assert.equal(stored.type, 'image/png');

  await assert.rejects(
    storeMemberMediaBytes(env, fetcher, bucket, actor, {
      bytes: png, type: 'image/png', name: 'member.png', knownRows: fullRows, adminUnlimited: false,
    }),
    /media library is full/);
});

test('paid campaign-email eligibility is not bypassed by admin access', () => {
  // The eligibility contract itself: no paid subscription -> not eligible,
  // regardless of any admin entitlement elsewhere.
  const status = checkedEmailAddonStatus({
    state: 'paid_subscription_required', eligible: false, opted_in: false,
    active: false, billing_verified: false, can_send_email: false,
    can_receive_email: false, basic_addon_amount_cents: 100,
    currency: 'USD', interval: 'monthly', requested_address: null,
    requested_handle: null, linked_campaign_id: null,
  });
  assert.equal(status.eligible, false);
  assert.equal(status.active, false);

  // None of the admin-unlimited code paths touch email-addon eligibility.
  for (const path of [
    'worker/adminAccess.js', 'worker/imageStudio.js', 'worker/studioRoutes.js',
    'worker/geocodeCity.js', 'worker/media/memberMedia.js',
    'worker/media/privateDocuments.js',
    'supabase/migrations/20261212130000_ifund_admin_unlimited_access.sql',
  ]) {
    const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8')
      .split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');
    assert.doesNotMatch(source, /campaign_email_addon_status|set_campaign_email_option|email_addon_billing/,
      path + ' must not alter paid-email eligibility');
  }
  const addonCopy = readFileSync(
    new URL('../apps/web/src/components/subscriptions/CampaignEmailAddon.jsx', import.meta.url), 'utf8');
  assert.match(addonCopy, /admin privileges do not qualify/);
});

test('migration guards every DB-internal cap for verified admins and preserves member caps', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/20261212130000_ifund_admin_unlimited_access.sql', import.meta.url), 'utf8');
  for (const key of ['story_agent_v1', 'strategy_agent_v1', 'growth_agent_v1', 'communications_agent_v1']) {
    assert.match(sql, new RegExp(
      "not coalesce\\(public\\.ifund_current_user_is_verified_admin\\(\\),false\\) and \\(select count\\(\\*\\) from ifund_ops\\.workflow_jobs[^;]*" + key),
      key + ' daily cap must be admin-guarded');
    assert.match(sql, new RegExp(key + "[^;]*>= ?2"), key + ' member cap must be preserved');
  }
  assert.match(sql, /ifund_ai_image_consume_free_quota[\s\S]*admin_granted[\s\S]*return true/);
  assert.match(sql, /ifund_studio_consume_ai_quota[\s\S]*unlimited: admit without consuming/);
  assert.match(sql, /ifund_trial_ai_generation_status[\s\S]*'admin',true/);
  // No role grants, no account creation, no payment/payout changes
  // (comment lines excluded; they document what is NOT bypassed).
  const code = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /raw_app_meta_data\s*=|insert into auth\.users|payout|ledger/i);
});

test('premium upgrade prompt is hidden for verified admins', () => {
  const source = readFileSync(
    new URL('../apps/web/src/components/subscriptions/PremiumOpportunity.jsx', import.meta.url), 'utf8');
  assert.match(source, /ifund_current_user_is_verified_admin/);
  assert.match(source, /if \(isAdmin\) return null;/);
});
