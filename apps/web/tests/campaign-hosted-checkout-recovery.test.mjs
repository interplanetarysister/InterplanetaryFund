import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allRequiredFieldsRendered, providerFormValid, withCheckoutTimeout } from "../src/lib/hostedCheckout.mjs";

const src=readFileSync(new URL("../src/components/payments/CampaignDonationDialog.jsx",import.meta.url),"utf8");
const success={status:"fulfilled"}, failure={status:"rejected"};

test("all three mandatory hosted fields must render successfully",()=>{
  assert.equal(allRequiredFieldsRendered([success,success,success]),true);
  for(const statuses of [[failure,success,success],[success,failure,success],[success,success,failure],[failure,failure,failure],[success,success],[]])
    assert.equal(allRequiredFieldsRendered(statuses),false);
});
test("only explicit provider form validity permits submission",()=>{
  for(const data of [null,undefined,{}, {isFormValid:false},{isFormValid:"true"}])
    assert.equal(providerFormValid(data),false);
  assert.equal(providerFormValid({isFormValid:true}),true);
  assert.match(src,/disabled=\{status!=="ready"\|\|!eligible\|\|!cardValid\}/);
  assert.match(src,/card\.getState\(\)/);
  assert.match(src,/if\(!providerFormValid\(state\)\)/);
});
test("pending or rejected provider frames fail with a bounded deadline",async()=>{
  assert.equal(await withCheckoutTimeout(()=>Promise.resolve("ok"),100), "ok");
  await assert.rejects(withCheckoutTimeout(()=>new Promise(()=>{}),15), /timed out/);
  await assert.rejects(withCheckoutTimeout(()=>{throw Error("provider rejected")},100), /provider rejected/);
});
test("quote edits preserve card iframe instances but create orders with current quote",()=>{
  assert.match(src,/useLayoutEffect\(\(\)=>\{latestCheckout\.current=\{begin,capture,providerError,providerCancel\};\}\)/);
  assert.match(src,/latestCheckout\.current\.begin\("card"\)/);
  assert.match(src,/latestCheckout\.current\.begin\("paypal"\)/);
  assert.match(src,/\},\[nativeCheckoutUnavailable,open,campaign\?\.id,campaign\?\.status,campaign\?\.preview_only,checkoutAllowed,sandboxMode,mode,loadAttempt,checkRequired\]\)/);
  assert.match(src,/setServerFee\(null\);setServerTotal\(null\)/);
});
test("failed hosted frames cannot be submitted and are disposed on explicit retry",()=>{
  assert.match(src,/cardSession\.current=ready\?card:null/);
  assert.match(src,/const ready=allRequiredFieldsRendered\(results\)/);
  assert.match(src,/field\.close\?\.\(\)/);
  assert.match(src,/if\(orderStarted\.current\|\|submitting\.current\|\|checkoutLocked\)return/);
  assert.match(src,/Reload secure checkout/);
  assert.match(src,/if\(submitting\.current\|\|!cardSession\.current\|\|!cardValid/);
  assert.match(src,/check your PayPal receipt or My Giving before attempting another payment/i);
});
