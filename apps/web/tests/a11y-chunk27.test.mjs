import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 27: focus-visible ring for the remaining keyboard-focusable
// elements the global ring did not cover.
//
// Trace of the five tabIndex={0} non-button containers:
// - ScrollableNav <nav aria-label="Main navigation"> and OrbitShorts
//   carousel <section> already carry Tailwind
//   focus-visible:outline-2 classes (primary / cyan-400) — no gap.
// - AdminBuilderPanel conversation scroll <div aria-label="Builder
//   conversation">, WorkflowRegistry <div role="region"
//   aria-label="Workflow details">, and AnalyticsCenter
//   <section role="tabpanel"> have no focus classes and matched no
//   global selector (button/a/[role=button|menuitem|option]/summary),
//   so keyboard focus relied on the UA outline alone.
// Same sweep: 63 checkbox/radio/range inputs (51/7/5) were explicitly
// excluded from the entry-field focus-visible rule and had no other
// ring; the two sr-only peer switch checkboxes already show a
// peer-focus-visible ring on their visible track, so they are excluded
// via :not(.sr-only) to avoid a clipped double indicator.
// - Fix is CSS-only: one base-layer rule reusing the --ring tokens
//   (4.88:1 light / 13.52:1 dark against background). Base layer loses
//   to Tailwind utilities, so elements with their own
//   focus-visible:outline-* (or focus:outline-none + custom ring)
//   keep theirs. tabIndex={-1} programmatic-focus targets
//   (main-content, headings) intentionally get no ring.

test("global focus-visible ring covers tabindex=0 containers and checkbox/radio/range", () => {
  const css = src("index.css");
  assert.match(
    css,
    /\[tabindex="0"\]:focus-visible,\s*input\[type="checkbox"\]:not\(\.sr-only\):focus-visible,\s*input\[type="radio"\]:not\(\.sr-only\):focus-visible,\s*input\[type="range"\]:not\(\.sr-only\):focus-visible \{\s*outline: 2px solid hsl\(var\(--ring\)\);\s*outline-offset: 2px;\s*\}/,
  );
});

test("the three ring-less tabIndex=0 containers remain in source (coverage is load-bearing)", () => {
  assert.match(src("components/agents/AdminBuilderPanel.jsx"), /tabIndex=\{0\}\s*role="region"\s*aria-label="Builder conversation"/);
  assert.match(src("components/agents/WorkflowRegistry.jsx"), /role="region" aria-label="Workflow details" tabIndex=\{0\}/);
  assert.match(src("pages/AnalyticsCenter.jsx"), /role="tabpanel" tabIndex=\{0\}/);
});

test("ScrollableNav and OrbitShorts keep their own utility focus outlines", () => {
  assert.match(src("components/ScrollableNav.jsx"), /tabIndex=\{0\}[\s\S]*?focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary/);
  assert.match(src("pages/OrbitShorts.jsx"), /aria-roledescription="video carousel" tabIndex=\{0\}[\s\S]*?focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400/);
});

test("sr-only peer switches keep peer-focus-visible track rings (exclusion is safe)", () => {
  for (const path of ["pages/AuthPage.jsx", "components/permissions/AIPermissionPreferences.jsx"]) {
    const text = src(path);
    assert.match(text, /type="checkbox" role="switch"[\s\S]*?peer sr-only/);
    assert.match(text, /peer-focus-visible:outline peer-focus-visible:outline-4/);
  }
});

test("checkbox/radio/range inputs remain widespread (coverage is load-bearing)", () => {
  let count = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url);
      else if (/\.jsx?$/.test(entry.name)) {
        count += (readFileSync(url, "utf8").match(/type="(?:checkbox|radio|range)"/g) || []).length;
      }
    }
  };
  walk(srcRoot);
  assert.ok(count >= 60, `expected >=60 checkbox/radio/range inputs, found ${count}`);
});

test("no rule suppresses focus outlines for these containers or inputs", () => {
  const css = src("index.css");
  assert.doesNotMatch(css, /\[tabindex="0"\][^{]*\{[^}]*outline:\s*none/);
  assert.doesNotMatch(css, /input\[type="(?:checkbox|radio|range)"\][^{]*\{[^}]*outline:\s*none/);
});
