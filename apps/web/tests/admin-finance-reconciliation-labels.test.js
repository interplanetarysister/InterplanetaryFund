import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { merchantReceiptExceptions } from '../src/lib/merchantReconciliation.mjs';

const source = readFileSync(new URL('../src/pages/AdminFinance.jsx', import.meta.url), 'utf8');

// Allocation status and origin verification are independent axes. The copy
// must not use "unattributed/unmatched" for both, or a verified platform
// donation with an unverified origin reads as outstanding allocation review.
test('operational tile names the origin axis, not allocation', () => {
  assert.match(source, /Merchant receipts · unverified origin/);
  assert.doesNotMatch(source, /Unattributed merchant receipts/);
});

test('allocation banner names the allocation axis', () => {
  assert.match(source, /without a verified allocation awaiting allocation review/);
  assert.doesNotMatch(source, /unmatched merchant receipt/);
});

test('exceptions intro separates origin alerts from allocation status', () => {
  assert.match(source, /Origin alerts \(originating site not independently verified\) are separate from allocation status/);
});

test('receipt table distinguishes allocation cell from origin cell', () => {
  assert.match(source, /No verified allocation/);
  assert.match(source, /Unverified origin/);
});

test('verified allocation with unverified origin raises only the origin alert', () => {
  const receipt = {
    paypal_transaction_id: 'PAYPAL-SANDBOX-002',
    gross_cents: 1000,
    processing_fee_cents: 50,
    net_cents: 950,
    source_site: 'unattributed',
    allocation_status: 'platform_support',
  };
  const [exception] = merchantReceiptExceptions([receipt]);
  assert.deepEqual(exception.issues, ['Originating site not independently verified']);
});
