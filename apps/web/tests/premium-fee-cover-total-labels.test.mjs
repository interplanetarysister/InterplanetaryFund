import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const once = readFileSync(
  new URL("../src/components/subscriptions/PremiumOneTimeCheckout.jsx", import.meta.url),
  "utf8",
);

// The fee cover is on by default, so the order total ($5.42 at the current
// schedule) exceeds the $4.99 price. Every amount-bearing label in the
// ready checkout must name the total actually approved; a hard-coded
// "Pay $4.99" understates the charge the member is about to approve.
test("ready checkout labels name the approved total, not the bare price", () => {
  assert.match(once, /const totalLabel=displayedTotal===null\?null:"\$"\+/);
  assert.match(once, /Pay by card · \{totalLabel===null/);
  assert.match(once, /Or pay with PayPal · \{totalLabel===null/);
  assert.match(once, /"Pay "\+totalLabel\+" by card now"/);
  assert.match(once, /"Continue with PayPal — pay "\+totalLabel\+" once"/);
  assert.match(once, /totalLabel===null\?"Calculated at checkout":totalLabel\+" USD"/);
});

test("no ready-state label hard-codes the $4.99 price as the amount to pay", () => {
  assert.doesNotMatch(once, /Pay \$4\.99 by card now/);
  assert.doesNotMatch(once, /Pay by card · \$4\.99 USD once/);
  assert.doesNotMatch(once, /Or pay with PayPal · \$4\.99 USD once/);
  assert.doesNotMatch(once, /Continue with PayPal — pay \$4\.99 once/);
});

test("unknown total omits the amount instead of guessing the price", () => {
  assert.match(once, /totalLabel===null\?"Pay by card now"/);
  assert.match(once, /totalLabel===null\?"Continue with PayPal"/);
  assert.match(once, /"one month, no renewal"/);
});
