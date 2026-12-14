import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const globe = readFileSync(new URL("../src/components/atlas/CampaignGlobe.jsx", import.meta.url), "utf8");

test("globe svg is a group so its focusable pins stay exposed to assistive tech", () => {
  // role="img" makes descendants presentational, which would hide the
  // tabIndex={0} pin buttons from screen readers while leaving them in
  // the keyboard tab order.
  assert.match(globe, /<svg className="campaign-globe"[^>]*role="group"/);
  assert.doesNotMatch(globe, /<svg className="campaign-globe"[^>]*role="img"/);
  assert.match(globe, /className="globe-pin"[^>]*tabIndex=\{0\} role="button"/);
});

test("globe pins report their selected state", () => {
  assert.match(globe, /aria-pressed=\{selectedId === campaign\.id\}/);
});

test("decorative globe layers are hidden from assistive tech", () => {
  assert.match(globe, /<g aria-hidden="true">\s*\{Array\.from\(\{length:72\}/);
  assert.match(globe, /<g clipPath="url\(#demo-globe-clip\)" fill="none" aria-hidden="true">/);
});
