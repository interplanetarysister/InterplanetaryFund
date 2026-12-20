import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLANET_PACKS, planetPurchaseLine } from "../src/lib/planets.mjs";
import { helpArticleBySlug } from "../src/lib/helpArticles.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const checkout = read("../src/components/planets/PlanetCheckout.jsx");
const button = read("../src/components/planets/PlanetButton.jsx");
const api = read("../src/lib/planetApi.js");

// planetApi.js imports the auth client (import.meta.env), so its pure
// checkout helpers are exercised by extracting the marked pure block and
// evaluating the real source with PLANET_PACKS in scope.
function loadPureHelpers() {
  const start = api.indexOf("// BEGIN pure planet checkout helpers");
  const end = api.indexOf("// END pure planet checkout helpers");
  assert.ok(start >= 0 && end > start, "pure helper block markers");
  const block = api.slice(api.indexOf("\n", start) + 1, end).replace(/^export /gm, "");
  return new Function("PLANET_PACKS", `${block}
    return { PLANET_UNIT_AMOUNT_CENTS, PLANET_CURRENCY, planetPackAmountCents,
      defaultPlanetPack, isPlanetBuyingReady, isValidPlanetCreateOrderResponse,
      isValidPlanetCaptureResponse, planetPurchaseStatusState };`)(PLANET_PACKS);
}
const helpers = loadPureHelpers();
const readyResponse = {
  ready: true, unit_amount_cents: 100, packs: [5, 10, 25, 50],
  currency: "USD", auto_renews: false,
};

test("pack -> amount mapping is exactly $1 per planet", () => {
  assert.deepEqual(PLANET_PACKS.map(p => helpers.planetPackAmountCents(p)), [500, 1000, 2500, 5000]);
  for (const pack of PLANET_PACKS) assert.equal(planetPurchaseLine(pack), `${pack} planets · $${pack}`);
  for (const bad of [0, 1, 7, 100, -5, 10.5, "10", null, undefined])
    assert.equal(helpers.planetPackAmountCents(bad), null, String(bad));
  assert.equal(helpers.PLANET_UNIT_AMOUNT_CENTS, 100);
  assert.equal(helpers.PLANET_CURRENCY, "USD");
});

test("default pack covers the shortfall, largest pack above 50", () => {
  assert.equal(helpers.defaultPlanetPack(0), 5);
  assert.equal(helpers.defaultPlanetPack(5), 5);
  assert.equal(helpers.defaultPlanetPack(7), 10);
  assert.equal(helpers.defaultPlanetPack(26), 50);
  assert.equal(helpers.defaultPlanetPack(50), 50);
  assert.equal(helpers.defaultPlanetPack(51), 50);
  assert.equal(helpers.defaultPlanetPack(10000), 50);
});

test("readiness gate requires the exact contract", () => {
  assert.equal(helpers.isPlanetBuyingReady(readyResponse), true);
  for (const bad of [
    null, undefined, {}, { ...readyResponse, ready: false },
    { ...readyResponse, unit_amount_cents: 99 },
    { ...readyResponse, unit_amount_cents: "100" },
    { ...readyResponse, currency: "EUR" },
    { ...readyResponse, auto_renews: true },
    { ...readyResponse, auto_renews: undefined },
    { ...readyResponse, packs: [5, 10, 25] },
    { ...readyResponse, packs: [5, 10, 25, 50, 100] },
    { ...readyResponse, packs: [50, 25, 10, 5] },
    { ...readyResponse, packs: "5,10,25,50" },
  ]) assert.equal(helpers.isPlanetBuyingReady(bad), false, JSON.stringify(bad));
});

test("create-order and capture responses are validated exactly", () => {
  const created = { id: "ORDER1", purchase_id: "p1", planets: 10, amount_cents: 1000, currency: "USD" };
  assert.equal(helpers.isValidPlanetCreateOrderResponse(created, 10), true);
  assert.equal(helpers.isValidPlanetCreateOrderResponse({ ...created, purchase_id: 42 }, 10), true);
  for (const bad of [
    null, { ...created, id: "" }, { ...created, purchase_id: undefined },
    { ...created, planets: 25 }, { ...created, amount_cents: 999 },
    { ...created, amount_cents: 1050 }, { ...created, currency: "EUR" },
  ]) assert.equal(helpers.isValidPlanetCreateOrderResponse(bad, 10), false, JSON.stringify(bad));
  assert.equal(helpers.isValidPlanetCreateOrderResponse(created, 25), false);

  const captured = { ok: true, status: "captured", planets: 10, balance: 13 };
  assert.equal(helpers.isValidPlanetCaptureResponse(captured, 10), true);
  for (const bad of [
    null, { ...captured, ok: false }, { ...captured, status: "pending" },
    { ...captured, planets: 5 }, { ...captured, balance: -1 },
    { ...captured, balance: 1.5 }, { ...captured, balance: undefined },
  ]) assert.equal(helpers.isValidPlanetCaptureResponse(bad, 10), false, JSON.stringify(bad));
});

test("purchase status parsing never guesses a captured state", () => {
  assert.equal(helpers.planetPurchaseStatusState({ status: "captured", planets: 10, balance: 3 }).state, "captured");
  assert.equal(helpers.planetPurchaseStatusState({ purchase: { status: "pending" } }).state, "pending");
  assert.equal(helpers.planetPurchaseStatusState({ status: "refunded" }).state, "reversed");
  assert.equal(helpers.planetPurchaseStatusState({ status: "none" }).state, "none");
  assert.equal(helpers.planetPurchaseStatusState({}).state, "unknown");
  assert.equal(helpers.planetPurchaseStatusState(null).state, "unknown");
});

test("checkout clones Premium mechanics against the planet contract", () => {
  assert.match(checkout, /ifundPlanetPayPal/);
  assert.match(checkout, /data-namespace/);
  assert.match(checkout, /components=buttons,card-fields&currency=USD&intent=capture/);
  assert.match(checkout, /authClient\(\)\.auth\.getSession\(\)/);
  assert.match(api, /authorization: "Bearer " \+ token/);
  assert.match(api, /\/api\/payments\/planets/);
  for (const route of ["/readiness", "/status", "/create-order", "/capture-order"])
    assert.ok(api.includes(`"${route}"`) || api.includes(route), route);
  assert.match(api, /"\/api\/payments\/config"/);
  assert.match(checkout, /cfg\.environment !== "live" \|\| !cfg\.client_id/);
  // 64-hex checkout_token + uuid request_key; intent orderId cached.
  assert.match(checkout, /crypto\.randomUUID\(\)\.replaceAll\("-", ""\) \+ crypto\.randomUUID\(\)\.replaceAll\("-", ""\)/);
  assert.match(checkout, /requestKey: crypto\.randomUUID\(\)/);
  assert.match(checkout, /intent\.current\?\.orderId && intent\.current\.pack === pack/);
  // Exact create-order body: total is planets * 100 cents, no fee cover.
  assert.match(api, /request_key: requestKey/);
  assert.match(api, /checkout_token: checkoutToken/);
  assert.match(api, /payment_channel: paymentChannel/);
  assert.match(api, /planets: pack/);
  assert.match(api, /amount_cents: pack \* PLANET_UNIT_AMOUNT_CENTS/);
  assert.match(api, /currency: PLANET_CURRENCY/);
  assert.doesNotMatch(checkout + api, /cover_tip|fee_cents|coverCents/);
  // Capture body + orderID verification before capture.
  assert.match(api, /order_id: orderId, checkout_token: checkoutToken/);
  assert.match(checkout, /data\?\.orderID !== intent\.current\.orderId/);
  // Buttons + CardFields both wired to the same create/approve pair.
  assert.match(checkout, /paypal\.Buttons\(\{/);
  assert.match(checkout, /paypal\.CardFields\(\{/);
  assert.match(checkout, /createOrder: \(\) => createOrder\("paypal"\)/);
  assert.match(checkout, /createOrder: \(\) => createOrder\("card"\)/);
  assert.match(checkout, /cardSession\.current\.getState\(\)/);
  // Native bundle blocked with unavailable-in-app copy.
  assert.match(checkout, /isNativeBundle\(\)/);
  assert.match(checkout, /Planet purchases are not available in the app yet/);
});

test("capture error never auto-retries: status check + reconcile copy", () => {
  // One capture call site (plus its import); the error path checks status.
  assert.equal(checkout.match(/capturePlanetOrder\(/g).length, 1);
  assert.match(checkout, /void checkPurchaseStatus\(\)/);
  assert.match(checkout, /Do not submit another payment/);
  assert.match(checkout, /Check my planet purchase status/);
  assert.match(checkout, /getPlanetPurchaseStatus\(await memberToken\(\)\)/);
});

test("buying gate is readiness-driven, not a hardcoded flag", () => {
  assert.doesNotMatch(button, /PLANET_BUYING_ENABLED = false/);
  assert.match(button, /PLANET_BUYING_ENABLED = \(readiness\) => isPlanetBuyingReady\(readiness\)/);
  assert.match(checkout, /isPlanetBuyingReady\(v\) \? "ready" : "unavailable"/);
  assert.match(checkout, /Buying opens soon/);
  assert.match(button, /onReadinessChange=\{setBuyingEnabled\}/);
});

test("purchase dialog is minimal copy with sign-in prompt", () => {
  assert.match(button, /defaultPlanetPack\(needed\)/);
  assert.match(button, /planetPurchaseLine\(pack\)/);
  assert.match(button, /PLANET_PURCHASE_DISCLOSURE/);
  assert.match(button, /<PlanetCheckout key=\{pack\} pack=\{pack\}/);
  assert.match(button, /to="\/help\/planets"[^>]*>Learn more/);
  assert.match(button, />Close<\/button>/);
  assert.match(button, /Sign in<\/Link> to buy planets/);
  // Pack selector locks while checkout is busy / an order exists.
  assert.match(button, /disabled=\{checkoutBusy\}/);
  assert.match(button, /onBusyChange=\{setCheckoutBusy\}/);
  // Selector unlocks after success so another pack can be bought.
  assert.match(checkout, /const locked = busy \|\| \["order-created", "submitting", "review"\]\.includes\(phase\);/);
});

test("onPurchased refreshes wallet, clears needed, re-enables Upvote", () => {
  assert.match(button, /async function handlePurchased/);
  assert.match(button, /const wallet = await getPlanetWallet\(\);/);
  assert.match(button, /if \(wallet\) setBalance\(wallet\.balance\);/);
  assert.match(button, /setNotice\(`\+\$\{plural\(planets, "planet"\)\}`\)/);
  assert.match(button, /onPurchased=\{handlePurchased\}/);
  // needed is derived from balance, so a refreshed balance clears it and
  // the Upvote button (disabled while needed > 0) re-enables.
  assert.match(button, /const needed = balance === null \? 0 : topUpNeeded\(balance, amount\);/);
  assert.match(button, /disabled=\{busy \|\| needed > 0\}/);
  assert.match(checkout, /onPurchased\?\.\(\{ planets, balance \}\)/);
  assert.match(checkout, /<strong>\+\{plural\(complete\.planets, "planet"\)\}<\/strong>/);
});

test("help article: buying readiness-gated on web, unavailable in app", () => {
  const article = helpArticleBySlug("planets");
  assert.ok(article);
  assert.match(article.answer, /When buying is shown as available on the web/);
  assert.match(article.answer, /not available in the mobile app yet/);
  assert.match(article.answer, /no cash value/);
  assert.match(article.answer, /points/);
  assert.match(article.answer, /not a tax-deductible donation/);
  assert.doesNotMatch(article.answer, /when buying is open/);
});
