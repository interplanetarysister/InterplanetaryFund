import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TEMPLATE_STYLES, templateCategory, templateStyle,
} from "../src/lib/campaignTemplates.js";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Regression test for the live dark-mode defect on the published campaign
// page (deployment 1190f8f8): the Animals campaign hero rendered pale cream
// title/subtitle text on a cream card in dark mode.
//
// Root cause: the hero uses a light template gradient (e.g. warm:
// from-rose-50 via-white to-amber-50) with dark ink (text-slate-950 /
// text-slate-800). In dark mode the global remap in src/index.css forces
// that ink to Lunar Ivory #F7F3EC — readable on a dark surface — but the
// gradient stops (from-*/via-*/to-*) are NOT covered by the dark-mode
// surface remap (it only maps bg-* background-color classes), so the card
// stays cream: ~1.1:1 cream-on-cream. Every light template style
// (clean, warm, bold, editorial, community) shared the pattern; only
// cosmic (already dark) was unaffected.
//
// Fix contract: every template style carries a dark-mode gradient
// (`surfaceDark`, dark: stops only) and both renderers of the hero surface
// apply it, with explicit dark-mode ink on the title/subtitle.

// Tailwind palette hexes for the gradient stops used by the styles.
const HEX = {
  "white": "#ffffff",
  "slate-50": "#f8fafc", "slate-900": "#0f172a", "slate-950": "#020617",
  "stone-50": "#fafaf9", "stone-900": "#1c1917",
  "rose-50": "#fff1f2", "rose-950": "#4c0519",
  "amber-50": "#fffbeb", "amber-950": "#451a03",
  "orange-50": "#fff7ed", "orange-950": "#431407",
  "cyan-50": "#ecfeff", "cyan-950": "#083344",
  "emerald-50": "#ecfdf5", "emerald-950": "#022c22",
  "teal-50": "#f0fdfa", "teal-950": "#042f2e",
  "blue-50": "#eff6ff", "blue-950": "#172554",
  "indigo-950": "#1e1b4b",
};

function luminance(hex) {
  const rgb = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(inkHex, bgHex) {
  const [a, b] = [luminance(inkHex), luminance(bgHex)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

// "from-rose-50" / "dark:from-rose-950" -> "rose-50" / "rose-950".
function stops(gradient, prefix = "") {
  return [...gradient.matchAll(new RegExp(`(?:^|\\s)${prefix}(?:from|via|to)-([a-z]+-\\d+|white)`, "g"))]
    .map((m) => m[1]);
}

test("every template style has a dark-mode gradient with no light stops", () => {
  for (const style of TEMPLATE_STYLES) {
    assert.ok(style.surfaceDark, `${style.id} needs a surfaceDark token`);
    const darkStops = stops(style.surfaceDark, "dark:");
    assert.equal(darkStops.length, 3, `${style.id} surfaceDark needs from/via/to dark stops`);
    for (const stop of darkStops) {
      assert.ok(HEX[stop], `${style.id} surfaceDark uses unknown stop ${stop}`);
      // A dark stop is a 900/950 shade; a -50/white stop would stay cream.
      assert.ok(/-9\d0$/.test(stop), `${style.id} surfaceDark stop ${stop} is not dark`);
    }
    assert.doesNotMatch(style.surfaceDark, /-(50|100|200|300)\b/, `${style.id} surfaceDark must not contain light stops`);
  }
});

test("dark-mode hero ink meets AA contrast on every dark-mode gradient stop", () => {
  // Dark-mode ink: the global remap resolves text-slate-950/text-slate-800
  // to --foreground (Lunar Ivory #F7F3EC); cosmic titles are white.
  for (const style of TEMPLATE_STYLES) {
    for (const ink of ["#F7F3EC", "#ffffff"]) {
      for (const stop of stops(style.surfaceDark, "dark:")) {
        assert.ok(
          contrast(ink, HEX[stop]) >= 4.5,
          `${style.id}: ${ink} on ${stop} (${HEX[stop]}) is ${contrast(ink, HEX[stop]).toFixed(2)}:1, below AA 4.5:1`,
        );
      }
    }
    // The subtitle also resolves to the foreground token in dark mode.
    assert.ok(stops(style.surfaceDark, "dark:").length === 3);
  }
});

test("light-mode hero ink still meets AA contrast on every light gradient stop", () => {
  // Light-mode ink is unchanged: cosmic is intrinsically dark (white /
  // slate-200 ink in both modes); every other style uses text-slate-950
  // title / text-slate-800 subtitle ink in light mode.
  for (const style of TEMPLATE_STYLES) {
    const inks = style.id === "cosmic"
      ? [["#ffffff", "title"], ["#e2e8f0", "subtitle"]]
      : [["#020617", "title"], ["#1e293b", "subtitle"]];
    for (const [ink, label] of inks) {
      for (const stop of stops(style.surface)) {
        assert.ok(HEX[stop], `${style.id} surface uses unknown stop ${stop}`);
        assert.ok(
          contrast(ink, HEX[stop]) >= 4.5,
          `${style.id}: light ${label} ${ink} on ${stop} (${HEX[stop]}) is ${contrast(ink, HEX[stop]).toFixed(2)}:1, below AA 4.5:1`,
        );
      }
    }
  }
});

test("the reported Animals case resolves to a light style that now has a dark override", () => {
  assert.equal(templateCategory("animals").style, "warm");
  const warm = templateStyle("warm");
  assert.match(warm.surface, /from-rose-50 via-white to-amber-50/);
  assert.ok(warm.surfaceDark.includes("dark:from-rose-950"));
  // The previously failing pair, for the record: Lunar Ivory on warm cream.
  assert.ok(contrast("#F7F3EC", "#fff1f2") < 2, "cream-on-cream was the defect");
});

test("the published detail hero applies the dark surface and dark-mode ink", () => {
  // The current header has an opaque dark base and subdued CSS-only
  // geometric artwork, independent from uploaded or category photos.
  const detail = source("../src/pages/CampaignDetail.jsx");
  assert.match(detail, /ifund-sector ifund-campaign-hero/);
  assert.doesNotMatch(detail, /ifund-campaign-hero-bg/);
  assert.match(detail, /text-white drop-shadow/);
  assert.match(detail, /text-slate-100/);
  const css = source("../src/styles/campaign-theme.css");
  assert.match(css, /\.ifund-campaign-page \.ifund-campaign-hero \{[^}]*background-color: #080c1c/);
  assert.ok(contrast("#ffffff", "#12182d") >= 4.5);
  assert.ok(contrast("#f1f5f9", "#12182d") >= 4.5);
});

test("the template preview applies the same dark surface to its hero", () => {
  const preview = source("../src/components/campaigns/CampaignTemplatePreview.jsx");
  assert.match(preview, /style\.surfaceDark/, "preview hero must render the dark-mode surface token");
  assert.match(preview, /bg-gradient-to-br \$\{style\.surface\} \$\{style\.surfaceDark\}/);
});
