import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dialog = readFileSync(new URL("../src/components/payments/CampaignDonationDialog.jsx",import.meta.url),"utf8");
const footer = readFileSync(new URL("../src/components/payments/PlatformSupportHostedButton.jsx",import.meta.url),"utf8");

test("mobile payment sheet keeps verified checkout actions at the bottom",()=>{
  const amount=dialog.indexOf("Choose your donation");
  const fields=dialog.indexOf('aria-label="Credit or debit card checkout"');
  const confirm=dialog.indexOf('aria-label="Confirm card payment"');
  const googlepay=dialog.indexOf('aria-label="Google Pay checkout"');
  const paypal=dialog.indexOf('aria-label="PayPal checkout"');
  assert.ok(amount>=0&&fields>amount&&confirm>fields&&googlepay>confirm&&paypal>googlepay);
  assert.match(dialog,/aria-label="Eligible PayPal payment buttons"/);
  assert.doesNotMatch(dialog,/sticky bottom-0/);
  assert.match(dialog,/relative isolate/);
  assert.match(dialog,/env\(safe-area-inset-bottom\)/);
  assert.match(dialog,/aria-pressed=\{Number\(amount\)===value\}/);
  assert.ok(dialog.includes("Total you approve"));
});

test("payment buttons remain provider controlled with verified capture",()=>{
  assert.match(dialog,/window\.paypal\?\.Buttons/);
  assert.match(dialog,/paypal\.Buttons\(/);
  assert.match(dialog,/card\.isEligible\(\)/);
  assert.match(dialog,/withCheckoutTimeout\(\(\)=>card\.submit\(\),180000\)/);
  assert.match(dialog,/cardSession\.current!==card/);
  assert.match(dialog,/data\.checkout_token!==checkoutToken/);
  assert.match(dialog,/result\.status!=="captured"/);
  assert.match(dialog,/!result\.donation_id/);
  assert.doesNotMatch(dialog,/>Pay with Venmo<|>Pay Later</);
});

test("platform support footer is not misrepresented as a campaign gift",()=>{
  assert.match(footer,/IFUND_PLATFORM_SUPPORT_PAYMENT_LINK/);
  assert.match(footer,/does not fund the/);
  assert.match(footer,/PayPal offers you at checkout/);
  assert.match(footer,/rel="noopener noreferrer"/);
  assert.doesNotMatch(footer,/\/api\/payments\/create-order/);
});
