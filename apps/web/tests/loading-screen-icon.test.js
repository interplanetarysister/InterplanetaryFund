import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const exists = (path) => existsSync(fileURLToPath(new URL(path, import.meta.url)));

test("loading screen shows the planet favicon, not the old brand photo", () => {
  const app = read("../src/App.jsx");
  // The Suspense fallback renders the planet favicon asset.
  assert.match(app, /LOADING_ICON = "\/icon-192\.png"/); // retina: 192px source at 48 CSS px, audited 2026-12-20
  assert.match(app, /<img src=\{LOADING_ICON\}/);
  // The loading icon must not go through BrandLogo / the shared Image
  // component: both resolve to /ifund-logo.jpg (BrandLogo's mark, and the
  // Image component's error fallback), which is the old icon this replaces.
  const loadingLine = app.split("\n").find((line) => line.includes("const Loading"));
  assert.ok(loadingLine, "Loading fallback is defined in App.jsx");
  assert.doesNotMatch(loadingLine, /BrandLogo/);
  assert.doesNotMatch(loadingLine, /ifund-logo/);
  assert.doesNotMatch(app, /import BrandLogo/);
  assert.ok(exists("../public/favicon-48.png"), "planet favicon asset exists");
});
