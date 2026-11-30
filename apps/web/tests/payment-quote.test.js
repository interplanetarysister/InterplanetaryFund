import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { paymentQuoteCents, parseProcessingFeeSchedule, processingFeeCents } from "../src/lib/paymentQuote.js";

const workerSource = readFileSync(new URL("../../../workers/ifund-payments/worker.js", import.meta.url), "utf8");
const serverQuote = vm.runInNewContext(workerSource.replace("export default {", "globalThis.__paymentWorker = {") + "\nquote", { URL, TextEncoder, Response, Request });
const serverFee = vm.runInNewContext(workerSource.replace("export default {", "globalThis.__paymentWorker = {") + "\npaypalFeeCents", { URL, TextEncoder, Response, Request });

// The fee schedule is server-configured (2.99% + $0.49, PayPal's published
// U.S. standard commercial rate); the frontend reads it from
// GET /api/payments/config and never hardcodes the rate.
const FEE_SCHEDULE = { percent: 2.99, fixedCents: 49 };

test("donor charge matches the production Worker quote in integer cents", () => {
  for (const gift of [100, 250, 333, 500, 1000, 2500, 9999, 100000]) {
    for (const support of [0, Math.round(gift * 0.1)]) {
      for (const channel of ["paypal", "card", "applepay", "googlepay"]) {
        const estimate = paymentQuoteCents(gift, support, channel, FEE_SCHEDULE);
        assert.equal(estimate.totalCents, serverQuote({}, gift, support),
          `gift=${gift},support=${support},channel=${channel}`);
        assert.equal(estimate.totalCents, estimate.giftCents + estimate.optionalSupportCents + estimate.processingCents);
        assert.equal(estimate.processingCents, serverFee({}, gift + support));
        assert.ok(estimate.processingCents > 0, "the donor covers the PayPal processing fee on top of the gift");
      }
    }
  }
});

test("fee examples match the published schedule", () => {
  assert.equal(paymentQuoteCents(100, 0, "paypal", FEE_SCHEDULE).processingCents, 52, "$1.00 -> 52c");
  assert.equal(paymentQuoteCents(1000, 100, "paypal", FEE_SCHEDULE).processingCents, 82, "$10 gift + $1 support -> 82c");
  assert.equal(paymentQuoteCents(499, 0, "paypal", FEE_SCHEDULE).processingCents, 64, "Premium $4.99 -> 64c");
  assert.equal(paymentQuoteCents(100, 0, "paypal", FEE_SCHEDULE).totalCents, 152);
  assert.equal(processingFeeCents(2500, FEE_SCHEDULE), 124);
  assert.equal(processingFeeCents(2500, null), null, "no schedule means the fee is unknown, not zero");
  assert.equal(paymentQuoteCents(100, 0, "paypal").processingCents, null);
  assert.equal(paymentQuoteCents(100, 0, "paypal").totalCents, null);
});

test("fee schedule is parsed from the server config response and malformed schedules fail closed", () => {
  assert.deepEqual(parseProcessingFeeSchedule({ processing_fee: { percent: 2.99, fixed_cents: 49 } }), FEE_SCHEDULE);
  assert.equal(parseProcessingFeeSchedule({}), null);
  assert.equal(parseProcessingFeeSchedule({ processing_fee: { percent: "abc", fixed_cents: 49 } }), null);
  assert.equal(parseProcessingFeeSchedule({ processing_fee: { percent: 0, fixed_cents: 49 } }), null);
  assert.equal(parseProcessingFeeSchedule({ processing_fee: { percent: 2.99, fixed_cents: -1 } }), null);
});

test("invalid quote inputs do not produce charge estimates", () => {
  for (const [gift,tip] of [[99,0],[NaN,0],[100,11],[100,-1],[100,1.1],[100000001,0],[Number.MAX_SAFE_INTEGER,0]]) {
    assert.equal(paymentQuoteCents(gift,tip), null);
  }
});

test("checkout UI shows processing charges before provider approval", () => {
  const src=readFileSync(new URL("../src/components/payments/CampaignDonationDialog.jsx",import.meta.url),"utf8");
  assert.match(src, /paymentQuoteCents\(gift, tip, "paypal", feeSchedule\)/);
  assert.match(src, /PayPal processing fee/);
  assert.match(src, /Total you approve/);
  assert.match(src, /PayPal charges a processing fee on every PayPal payment/);
  assert.match(src, /The fee is added on top of your donation so the full amount reaches the campaign/);
  assert.match(src, /7% IFund platform fee is deducted from the organizer/);
  assert.match(src, /data\.amount_cents!==gift\+tip\+data\.fee_cents/);
  assert.match(src, /The payment charge changed/);
  assert.doesNotMatch(src, /IFund covers payment processing costs/);
  assert.doesNotMatch(src, /Today's total/);
});

test("PayPal order itemizes gift, optional support, and the processing fee", () => {
  assert.match(workerSource, /function paypalOrderBreakdown\(gift,tip,fee\)/);
  assert.match(workerSource, /name:"IFund campaign gift"/);
  assert.match(workerSource, /name:"Optional IFund support"/);
  assert.match(workerSource, /name:"PayPal processing fee"/);
  assert.match(workerSource, /breakdown:\{item_total:amount\}/);
  assert.match(workerSource, /\.\.\.paypalOrderBreakdown\(gift,tip,fee\)/);
});


test("maximum gift and optional support remain exact integer cents", () => {
  const quote = paymentQuoteCents(100000000, 10000000, "paypal", FEE_SCHEDULE);
  assert.equal(quote.processingCents, 3289049);
  assert.equal(quote.totalCents, 113289049);
  assert.equal(quote.giftCents, 100000000);
  assert.equal(quote.optionalSupportCents, 10000000);
});
