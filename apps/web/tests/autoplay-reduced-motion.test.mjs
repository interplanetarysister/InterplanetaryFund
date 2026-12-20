import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// Decorative campaign-cover videos autoplay muted/looped. CSS
// prefers-reduced-motion rules cannot pause a <video> element, so the
// autoplay itself must be gated in JS on the user's motion preference,
// and the decorative video must stay out of the accessibility tree
// (the adjacent campaign title already names the campaign).
for (const file of ["components/campaigns/CampaignVisual.jsx", "components/campaigns/CampaignPickerRow.jsx"]) {
  test(`${file} gates cover-video autoplay on prefers-reduced-motion`, () => {
    const code = src(file);
    assert.match(code, /usePrefersReducedMotion/, "must read the shared reduced-motion hook");
    assert.match(code, /autoPlay=\{!prefersReducedMotion\}/, "autoplay must be off when reduced motion is preferred");
    assert.doesNotMatch(code, /\bautoPlay(?![={])/, "no bare unconditional autoPlay");
    assert.match(code, /<video[^>]*aria-hidden="true"/, "decorative cover video must be aria-hidden");
    assert.match(code, /<video[^>]*tabIndex=\{-1\}/, "decorative cover video must not be focusable");
  });
}

test("usePrefersReducedMotion tracks the media query and its changes", () => {
  const code = src("hooks/usePrefersReducedMotion.js");
  assert.match(code, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(code, /addEventListener\("change"/);
  assert.match(code, /removeEventListener\("change"/);
});
