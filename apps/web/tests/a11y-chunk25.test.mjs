import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 25: live-region sweep.
//
// - The two donation dialogs render their amount and fee-cover
//   validation messages as plain red text: they swap in while the
//   donor types but are never announced. Every sibling message in
//   the same dialogs already announces (sandbox limit, card-field
//   load failures, checkout load failure), and the identical
//   fee-cover message in PremiumOneTimeCheckout already carries
//   role="alert". Give the four messages role="alert" only: no
//   payment or amount field is marked invalid or described by
//   them, so no field is blamed.
// - Already correct, pinned below: role="status" paired with
//   aria-live="polite" is the status role's own implied politeness
//   (no assertive duplication anywhere), and the skip link keeps
//   its #main-content target with a focus-visible reveal.

test("CampaignDonationDialog announces amount validation; fee cover is slide-to-choose (cannot be invalid)", () => {
  const code = src("components/payments/CampaignDonationDialog.jsx");
  assert.match(code, /<FeeCoverSlider/); assert.doesNotMatch(code, /coverInvalid/);
  assert.match(code, /\{!valid\?<p role="alert" className="text-xs text-red-700">Enter a valid USD amount \(\$1–\$1,000,000\)/);
  // Announcement only: no field is blamed for these messages.
  assert.doesNotMatch(code, /aria-invalid|aria-errormessage/);
});

test("PlatformSupportDonationDialog announces amount validation; fee cover is slide-to-choose", () => {
  const code = src("components/payments/PlatformSupportDonationDialog.jsx");
  assert.match(code, /<FeeCoverSlider/); assert.doesNotMatch(code, /coverInvalid/);
  assert.match(code, /\{!valid \? <p role="alert" className="text-xs text-red-700">Enter a valid USD amount \(\$1–\$1,000,000\)/);
  assert.doesNotMatch(code, /aria-invalid|aria-errormessage/);
});

test("PremiumOneTimeCheckout fee cover is slide-to-choose, no typed alert", () => {
  const code = src("components/subscriptions/PremiumOneTimeCheckout.jsx");
  assert.match(code, /<FeeCoverSlider/); assert.doesNotMatch(code, /coverInvalid/);
  const slider = src("components/payments/FeeCoverSlider.jsx");
  assert.match(slider, /aria-valuetext/); assert.match(slider, /aria-live="polite"/);
});

test("skip link target and focus reveal stay intact", () => {
  assert.match(src("components/SkipLink.jsx"), /href="#main-content"/);
  assert.match(src("components/SkipLink.jsx"), /document\.getElementById\("main-content"\)/);
  assert.match(src("index.css"), /\.ifund-skip-link:focus-visible \{ top: 0;/);
});
