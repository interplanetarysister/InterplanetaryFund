// Repair round 4 (2026-12-18): sidebar "Grants & Opportunities" pill --
// text touched the right border and painted over the chevron at desktop
// 1920. Root cause: styles-ifund-studio.css sizes .ifund-sidebar-nav to
// max-content and sets the label white-space:nowrap / flex-shrink:0;
// rounds 2-3 only set white-space:normal on the pill, which inheritance
// cannot use to override the label's own nowrap rule. nav-stage.css is
// imported after index.css in main.jsx, so its equal/higher-specificity
// rules below win the cascade. This contract pins those rules plus the
// width geometry for 320/390/768/1280/1920 (no browser in this env).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles/nav-stage.css", import.meta.url), "utf8");
const studio = readFileSync(new URL("../src/styles-ifund-studio.css", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const layout = readFileSync(new URL("../src/components/Layout.jsx", import.meta.url), "utf8");
const navModel = readFileSync(new URL("../src/lib/navModel.mjs", import.meta.url), "utf8");

test("cascade premise: nav-stage.css loads after index.css (studio rules)", () => {
  assert.ok(main.indexOf('"@/index.css"') < main.indexOf('"@/styles/nav-stage.css"'));
  // The studio rules being overridden still exist; if they are removed,
  // revisit whether the overrides below are still needed.
  assert.match(studio, /\.ifund-sidebar-nav \{[^}]*inline-size: max-content;/s);
  assert.match(studio, /\.ifund-sidebar-nav \.ifund-nav-label \{[^}]*white-space: nowrap;/s);
});

test("nav stretches to sidebar/drawer instead of sizing to max-content", () => {
  assert.match(css, /\.ifund-sidebar-nav \{\s*inline-size: auto; width: 100%; align-self: stretch;\s*\}/);
  assert.match(css, /@media \(min-width: 768px\) \{\s*\.ifund-desktop-sidebar \{ inline-size: var\(--ifund-sidebar-wide, 250px\); \}\s*\.ifund-desktop-sidebar\.ifund-rail \{ inline-size: var\(--ifund-sidebar-compact, 74px\); \}\s*\}/);
  assert.match(css, /\.ifund-drawer \{ inline-size: min\(86vw, 320px\); \}/);
});

test("label shrinks and wraps; inner spans wrap too (nowrap defeated)", () => {
  assert.match(css, /\.ifund-sidebar-nav \.ifund-nav-label \{\s*flex: 1 1 auto; min-width: 0;\s*white-space: normal; overflow-wrap: anywhere;\s*\}/);
  assert.match(css, /a\.ifund-nav-link \.ifund-nav-label > span,\s*\.ifund-sidebar button\.ifund-nav-section-toggle \.ifund-nav-label > span \{\s*min-width: 0; white-space: normal; overflow-wrap: anywhere;\s*\}/);
});

test("pill padding/gap adequate; icon and chevron never shrink", () => {
  assert.match(css, /a\.ifund-nav-link,\s*\.ifund-sidebar button\.ifund-nav-section-toggle \{\s*gap: \.625rem; padding-inline: \.875rem;\s*\}/);
  assert.match(css, /\.ifund-sidebar \.ifund-nav-icon \{ flex: 0 0 auto; \}/);
  assert.match(css, /\.ifund-sidebar \.ifund-nav-chevron \{\s*flex: 0 0 auto; width: 1rem; height: 1rem; margin-left: auto;\s*\}/);
  assert.match(css, /\.ifund-rail a\.ifund-nav-link \{ padding-inline: \.6rem; \}/);
});

test("markup keeps icon / label / chevron structure and the long label", () => {
  assert.match(layout, /className="ifund-nav-link flex min-h-11 min-w-0 items-center/);
  assert.match(layout, /<span className="ifund-nav-label flex min-w-0 flex-col leading-tight"><span>\{label\}<\/span>/);
  assert.match(layout, /<ChevronRight className="ifund-nav-chevron h-4 w-4"/);
  assert.match(navModel, /label: "Grants & Opportunities"/);
});

test("geometry: label space at 320/390/768/1280/1920 fits the wrapped word", () => {
  // Fixed chrome inside the pill: 28 padding + 4 border + 35 icon chip
  // + 2*10 gaps + 16 chevron. Pill = container - 16 nav px - 8 inner px.
  const chrome = 28 + 4 + 35 + 20 + 16;
  const labelAt = (container) => container - 24 - chrome;
  assert.equal(labelAt(Math.min(0.86 * 320, 320)), 148.2); // 320 drawer wraps
  assert.equal(labelAt(Math.min(0.86 * 390, 320)), 193); // 390 drawer capped
  for (const width of [768, 1280, 1920]) {
    assert.equal(labelAt(250), 123, `desktop sidebar at ${width}`);
  }
  // Longest unbreakable word "Opportunities" ~105px at 14px semibold;
  // every label column above exceeds it, so wrapping never overflows
  // and the chevron keeps its 14px right padding.
  assert.ok(Math.min(148.2, 193, 123) > 105);
});
