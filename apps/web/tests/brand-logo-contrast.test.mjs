import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The brand mark (/ifund-logo.jpg) is mostly near-black space with the
// planet in one corner, so at nav/auth sizes it blended into dark
// backgrounds — only a faint swirl showed (live-verified 2026-12-16 on
// /login, /register, /forgot-password, /plans). The mark needs a visible
// delineating ring and a brightness lift so it reads as a logo on both
// dark and light surfaces.
const logo = readFileSync(new URL("../src/components/brand/BrandLogo.jsx", import.meta.url), "utf8");

test("brand mark carries a visible ring against dark backgrounds", () => {
  assert.match(logo, /ring-1 ring-cyan-300\/70/);
});

test("brand mark is brightened so the planet reads at small sizes", () => {
  assert.match(logo, /brightness-125/);
});
