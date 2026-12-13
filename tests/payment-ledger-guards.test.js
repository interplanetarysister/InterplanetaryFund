import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../supabase/functions/ifund-payment-ledger/index.ts', import.meta.url), 'utf8');
const subscription = 'I-SYNTHETIC0001';
const plan = 'P-123456789012345678901234';
const at = '2026-11-15T12:00:00.000Z';
const intent = { id: 'intent-1', member_id: 'member-1', paypal_subscription_id: subscription,
  paypal_plan_id: plan, custom_id: 'IFUND-synthetic', amount_cents: 1200,
  created_at: '2026-11-14T12:00:00.000Z', last_payment_at: null, last_reversal_at: null };
const payment = { paypal_subscription_id: subscription, paypal_plan_id: plan, custom_id: intent.custom_id,
  provider_status: 'ACTIVE', last_payment_cents: 1200, last_payment_at: at,
  currency: 'USD', provider_reference: 'SALE1234567' };
const refund = { paypal_subscription_id: subscription, paypal_event_id: 'WH-SYNTHETIC-0001',
  event_type: 'PAYMENT.SALE.REFUNDED', amount_cents: 300, currency: 'USD', occurred_at: at,
  provider_reference: 'REFUND12345' };
const ledger = (type = 'payment', changes = {}) => ({ intent_id: intent.id, member_id: intent.member_id,
  paypal_subscription_id: subscription, provider_reference: type === 'payment' ? payment.provider_reference : refund.provider_reference,
  entry_type: type, amount_cents: type === 'payment' ? 1200 : -300, currency: 'USD', environment: 'live',
  provider_occurred_at: at, ...changes });

// Execute the complete real Edge handler, with only signed transport and database I/O stubbed.
// These synthetic tests do not certify provider signatures, live SQL or atomic ledger writes.
function harness({ reads = [], insertConflict = false, patchResult = [{}], atomicEnabled = true, planetEnabled = true } = {}) {
  let handler;
  const calls = [];
  const queue = [...reads];
  const context = vm.createContext({ Response, Request, Headers, URL, TextEncoder, Uint8Array, atob,
    crypto: globalThis.crypto,
    Deno: { env: { get: name => ({ SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-key', IFUND_SUBSCRIPTION_ATOMIC_ENABLED: atomicEnabled ? 'true' : 'false', IFUND_PLANET_PURCHASE_ENABLED: planetEnabled ? 'true' : 'false' })[name] },
      serve: value => { handler = value; } },
    fetch: async (url, options) => {
      const method = options.method || 'GET';
      if (url.endsWith('/rpc/ifund_subscription_atomic_readiness')) return Response.json({enabled:true,version:1,merchant_id:'MERCHANT12345'});
      calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
      if (url.endsWith('/rpc/ifund_premium_one_time_begin')) return Response.json({ok:true,purchase_id:'synthetic-purchase',custom_id:'IFUND-PREMIUM-00000000-0000-4000-8000-000000000000',status:'initiated',processing_fee_cents:64});
      if (url.endsWith('/rpc/ifund_platform_support_begin')) return Response.json({ok:true,support_id:'synthetic-support',custom_id:'IFUND-PLATFORM-00000000-0000-4000-8000-000000000000',status:'initiated',processing_fee_cents:124});
      if (url.endsWith('/rpc/ifund_planet_purchase_begin')) return Response.json({ok:true,purchase_id:'synthetic-planet-purchase',custom_id:'IFUND-PLANET-00000000-0000-4000-8000-000000000000',status:'initiated',order_id:null});
      if (url.endsWith('/rpc/ifund_planet_purchase_readiness')) return Response.json({enabled:true,version:1});
      if (url.endsWith('/rpc/ifund_planet_purchase_finalize')) return Response.json({ok:true,status:'captured',planets:10,balance:25,duplicate:false});
      if (method === 'GET') return Response.json(queue.shift() ?? []);
      if (method === 'POST' && insertConflict) return Response.json({ code: '23505' }, { status: 409 });
      return Response.json(method === 'PATCH' ? patchResult : [{ ...JSON.parse(options.body), id: 'synthetic-row', status: 'creating' }]);
    },
  });
  vm.runInContext(source + '\nverifiedBody = async request => request.json();', context);
  return { calls, async run(op, data) {
    const response = await handler(new Request('https://example.invalid/function', {
      method: 'POST', body: JSON.stringify({ op, data }), headers: { 'content-type': 'application/json' },
    }));
    return { status: response.status, data: await response.json() };
  } };
}
const writes = h => h.calls.filter(call => call.method !== 'GET');
const quote = () => ({ campaign_id: '12345678-1234-1234-1234-123456789abc', request_key: 'synthetic_checkout_0001',
  payment_channel: 'paypal', environment: 'live', gift_cents: 100, optional_support_cents: 10,
  processing_fee_cents: 52, total_cents: 162, checkout_token_hash: 'a'.repeat(64) });

test('Edge rejects overcharge, undercharge and fractional checkout quotes before database access', async () => {
  for (const changes of [{ total_cents: 163 }, { total_cents: 161 }, { gift_cents: 100.1 },
    { optional_support_cents: 11 }, { gift_cents: 100000001, total_cents: 100000001 },
    { processing_fee_cents: 53 }, { processing_fee_cents: 51 },
    { processing_fee_cents: undefined, total_cents: 110 },
    // The computed fee is the suggestion and the cap: it must be at least
    // the donor-chosen cover, never below it or negative or fractional.
    { computed_fee_cents: 51 }, { computed_fee_cents: -1 }, { computed_fee_cents: 52.5 }]) {
    const h = harness();
    assert.equal((await h.run('begin', { ...quote(), ...changes })).status, 400);
    assert.equal(h.calls.length, 0);
  }
});
test('Edge accepts the exact gift plus optional support plus processing fee and records the approved amount', async () => {
  const h = harness({ reads: [[{ id: quote().campaign_id, status: 'active' }], []] });
  assert.equal((await h.run('begin', quote())).status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.total_cents, 162);
  assert.equal(writes(h)[0].body.processing_fee_cents, 52);
  // An absent computed fee defaults to the cover (the pre-rework behavior).
  assert.equal(writes(h)[0].body.computed_fee_cents, 52);
});
test('Edge accepts a partial cover and stores the computed fee alongside it', async () => {
  const h = harness({ reads: [[{ id: quote().campaign_id, status: 'active' }], []] });
  const result = await h.run('begin', { ...quote(), processing_fee_cents: 0,
    computed_fee_cents: 52, total_cents: 110 });
  assert.equal(result.status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.total_cents, 110);
  assert.equal(writes(h)[0].body.processing_fee_cents, 0);
  assert.equal(writes(h)[0].body.computed_fee_cents, 52);
});
test('Edge rejects a Premium purchase whose price, fee, or total does not match $4.99 plus the fee', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const base = { member_access_token: member, request_key: 'synthetic_premium_0001',
    checkout_token_hash: 'a'.repeat(64), payment_channel: 'paypal',
    amount_cents: 499, processing_fee_cents: 64, total_cents: 563,
    currency: 'USD', environment: 'live' };
  for (const changes of [{ total_cents: 564 }, { total_cents: 562 },
    { processing_fee_cents: 65 }, { processing_fee_cents: 63 },
    { amount_cents: 500 }, { processing_fee_cents: undefined, total_cents: 499 },
    { computed_fee_cents: 63 }, { computed_fee_cents: -1 }]) {
    const h = harness({ reads: [user] });
    assert.equal((await h.run('premium_one_time_begin', { ...base, ...changes })).status, 400);
    assert.equal(h.calls.length, 1);
  }
});
test('Edge accepts a Premium purchase at $4.99 plus the processing fee', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const h = harness({ reads: [user, [{ account_status: 'active', account_deletion_pending: false }]] });
  const result = await h.run('premium_one_time_begin', { member_access_token: member,
    request_key: 'synthetic_premium_0001', checkout_token_hash: 'a'.repeat(64),
    payment_channel: 'paypal', amount_cents: 499, processing_fee_cents: 64,
    total_cents: 563, currency: 'USD', environment: 'live' });
  assert.equal(result.status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.p_processing_fee_cents, 64);
  // An absent computed fee defaults to the cover.
  assert.equal(writes(h)[0].body.p_computed_fee_cents, 64);
});
test('Edge accepts a Premium purchase with a $0 cover and forwards the computed fee', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const h = harness({ reads: [user, [{ account_status: 'active', account_deletion_pending: false }]] });
  const result = await h.run('premium_one_time_begin', { member_access_token: member,
    request_key: 'synthetic_premium_0002', checkout_token_hash: 'a'.repeat(64),
    payment_channel: 'paypal', amount_cents: 499, processing_fee_cents: 0,
    computed_fee_cents: 64, total_cents: 499, currency: 'USD', environment: 'live' });
  assert.equal(result.status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.p_processing_fee_cents, 0);
  assert.equal(writes(h)[0].body.p_computed_fee_cents, 64);
});
test('Edge rejects platform support whose amount, fee, or total does not match', async () => {
  const base = { request_key: 'synthetic_platform_0001',
    checkout_token_hash: 'a'.repeat(64), payment_channel: 'card', environment: 'live',
    amount_cents: 2500, processing_fee_cents: 124, total_cents: 2624 };
  for (const changes of [{ total_cents: 2625 }, { total_cents: 2623 },
    { processing_fee_cents: 125 }, { processing_fee_cents: 123 },
    { processing_fee_cents: undefined, total_cents: 2500 },
    { computed_fee_cents: 123 }, { computed_fee_cents: -1 }]) {
    const h = harness();
    assert.equal((await h.run('platform_support_begin', { ...base, ...changes })).status, 400);
    assert.equal(h.calls.length, 0);
  }
});
test('Edge accepts platform support at the amount plus the processing fee', async () => {
  const h = harness();
  const result = await h.run('platform_support_begin', { request_key: 'synthetic_platform_0001',
    checkout_token_hash: 'a'.repeat(64), payment_channel: 'card', environment: 'live',
    amount_cents: 2500, processing_fee_cents: 124, total_cents: 2624 });
  assert.equal(result.status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.p_processing_fee_cents, 124);
  // An absent computed fee defaults to the cover.
  assert.equal(writes(h)[0].body.p_computed_fee_cents, 124);
});
test('Edge accepts platform support with a $0 cover and forwards the computed fee', async () => {
  const h = harness();
  const result = await h.run('platform_support_begin', { request_key: 'synthetic_platform_0002',
    checkout_token_hash: 'a'.repeat(64), payment_channel: 'card', environment: 'live',
    amount_cents: 2500, processing_fee_cents: 0, computed_fee_cents: 124, total_cents: 2500 });
  assert.equal(result.status, 200);
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].body.p_processing_fee_cents, 0);
  assert.equal(writes(h)[0].body.p_computed_fee_cents, 124);
});
test('provider readiness cannot enable a plan without a verified webhook reference', async () => {
  const ready = { tier: 'basic', interval: 'monthly', paypal_plan_id: plan, paypal_product_id: 'PROD1234567',
    amount_cents: 1200, plan_ready: true, webhook_ready: true };
  for (const paypal_webhook_id of [null, undefined, '', 'short', 123]) {
    const h = harness();
    assert.equal((await h.run('subscription_plan_readiness', { ...ready, paypal_webhook_id })).status, 400);
    assert.equal(h.calls.length, 0);
  }
  const h = harness({ reads: [[{ amount_cents: 1200, currency: 'USD', paypal_plan_id: plan }]] });
  assert.equal((await h.run('subscription_plan_readiness', { ...ready, paypal_webhook_id: 'WH-12345678' })).status, 200);
  assert.equal(writes(h)[0].body.active, true);
});
test('legacy subscription accounting operations remain retired even with the atomic feature flag enabled', async () => {
  for (const op of ['subscription_reconcile', 'subscription_reversal', 'subscription_event']) {
    const h = harness();
    assert.equal((await h.run(op, {})).status, 503);
    assert.equal(h.calls.length, 0);
  }
});
test('Edge rejects a planet purchase whose pack, price, fee cover, or total is not exactly planets times $1', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const base = { member_access_token: member, request_key: 'synthetic_planet_0001',
    checkout_token_hash: 'a'.repeat(64), payment_channel: 'paypal', planets: 10,
    amount_cents: 1000, processing_fee_cents: 0, computed_fee_cents: 79,
    total_cents: 1000, currency: 'USD', environment: 'live' };
  for (const changes of [
    // Wrong packs: only 5/10/25/50 are sold.
    { planets: 7, amount_cents: 700, total_cents: 700 },
    { planets: 0, amount_cents: 0, total_cents: 0 },
    { planets: 100, amount_cents: 10000, total_cents: 10000 },
    { planets: 10.5 }, { planets: '10' }, { planets: undefined },
    // Wrong unit price / total for a valid pack.
    { amount_cents: 999 }, { amount_cents: 1001 },
    { amount_cents: undefined }, { total_cents: 999 }, { total_cents: 1001 },
    { total_cents: undefined },
    // No fee cover: any processing fee charged to the member is rejected,
    // even when the total consistently includes it.
    { processing_fee_cents: 79, total_cents: 1079 },
    { processing_fee_cents: 1 }, { processing_fee_cents: undefined },
    // The computed fee is recorded for absorption accounting only.
    { computed_fee_cents: -1 }, { computed_fee_cents: 79.5 },
    { computed_fee_cents: undefined }, { computed_fee_cents: 1001 },
    { currency: 'EUR' }, { environment: 'sandbox' },
    { payment_channel: 'venmo' },
  ]) {
    const h = harness({ reads: [user] });
    assert.equal((await h.run('planet_purchase_begin', { ...base, ...changes })).status, 400,
      JSON.stringify(changes));
    // Only the member-session lookup ran; no profile read, no RPC write.
    assert.equal(h.calls.length, 1);
    assert.equal(writes(h).length, 0);
  }
});
test('Edge accepts each planet pack at exactly planets times $1 and forwards the computed fee', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  for (const planets of [5, 10, 25, 50]) {
    const h = harness({ reads: [user, [{ account_status: 'active', account_deletion_pending: false }]] });
    const result = await h.run('planet_purchase_begin', { member_access_token: member,
      request_key: 'synthetic_planet_0001', checkout_token_hash: 'a'.repeat(64),
      payment_channel: 'paypal', planets, amount_cents: planets * 100,
      processing_fee_cents: 0, computed_fee_cents: 79, total_cents: planets * 100,
      currency: 'USD', environment: 'live' });
    assert.equal(result.status, 200);
    assert.equal(writes(h).length, 1);
    assert.equal(writes(h)[0].body.p_planets, planets);
    assert.equal(writes(h)[0].body.p_computed_fee_cents, 79);
    assert.equal(writes(h)[0].body.p_member_id, user.id);
    // The begin RPC contract has no processing-fee parameter: none is sent.
    assert.equal('p_processing_fee_cents' in writes(h)[0].body, false);
  }
});
test('Edge planet emergency pause blocks begin/bind/readiness but not finalize or status', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const paused = harness({ planetEnabled: false });
  assert.equal((await paused.run('planet_purchase_readiness', {})).data.enabled, false);
  assert.equal((await paused.run('planet_purchase_bind', {
    purchase_id: '11111111-1111-4111-8111-111111111111', paypal_order_id: 'ORDER12345678' })).status, 503);
  const begin = harness({ reads: [user], planetEnabled: false });
  assert.equal((await begin.run('planet_purchase_begin', { member_access_token: member,
    request_key: 'synthetic_planet_0001', checkout_token_hash: 'a'.repeat(64),
    payment_channel: 'paypal', planets: 10, amount_cents: 1000,
    processing_fee_cents: 0, computed_fee_cents: 79, total_cents: 1000,
    currency: 'USD', environment: 'live' })).status, 503);
  // Paid receipts still finalize while sales are paused.
  const fin = harness({ planetEnabled: false });
  const finalized = await fin.run('planet_purchase_finalize', {
    purchase_id: '11111111-1111-4111-8111-111111111111', paypal_order_id: 'ORDER12345678',
    paypal_capture_id: 'CAPTURE12345678', merchant_id: 'MERCHANT12345',
    captured_at: at, custom_id: 'IFUND-PLANET-synthetic', provider_fee_cents: 79 });
  assert.equal(finalized.status, 200);
  assert.equal(finalized.data.balance, 25);
  assert.equal(writes(fin)[0].body.p_provider_fee_cents, 79);
});
test('Edge planet status returns the latest purchase and wallet balance', async () => {
  const member = 'x'.repeat(45);
  const user = { id: '22222222-2222-4222-8222-222222222222',
    email_confirmed_at: '2026-11-15T12:00:00.000Z', is_anonymous: false };
  const row = { id: '11111111-1111-4111-8111-111111111111', member_id: user.id,
    status: 'captured', planets: 10, amount_cents: 1000, processing_fee_cents: 0,
    computed_fee_cents: 79, total_cents: 1000, currency: 'USD', environment: 'live',
    paypal_order_id: 'ORDER12345678', paypal_capture_id: 'CAPTURE12345678',
    custom_id: 'IFUND-PLANET-synthetic', payment_channel: 'paypal',
    checkout_token_hash: 'a'.repeat(64), captured_at: at, created_at: at };
  const h = harness({ reads: [user, [row], [{ balance: 25 }]] });
  const result = await h.run('planet_purchase_status', { member_access_token: member });
  assert.equal(result.status, 200);
  assert.equal(result.data.balance, 25);
  assert.equal(result.data.purchase.balance, 25);
  assert.equal(result.data.purchase.planets, 10);
  assert.equal(result.data.purchase.total_cents, 1000);
  assert.equal(result.data.purchase.processing_fee_cents, 0);
});
