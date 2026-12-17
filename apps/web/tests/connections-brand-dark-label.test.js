// Regression tests for the three live Connections defects (deployment 1190f8f8,
// observed signed-in, both themes):
//  1. Facebook, Instagram, Pinterest and Twitch rendered BLACK instead of
//     brand colors.
//  2. Near-black brand glyphs were unreadable on dark circles in dark mode.
//  3. "WordPress.com" broke mid-word ("WordPress.co" / "m") in both themes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONNECTION_PLATFORMS,
  brandIconColor,
  platformBrandColor,
  relativeLuminance,
  selectedConnectionPlatform,
} from "../src/lib/connectionCatalog.mjs";

// The Connections surface is a shell over the shared hook + detail panel
// (also used by onboarding); read all three so assertions follow the code.
const page = readFileSync(new URL("../src/pages/Connections.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/components/connections/ConnectionDetailPanel.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/hooks/useConnectionWorkspace.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

test("brand color is requested for every icon, including unavailable platforms", () => {
  // Root cause of defect 1: the Iconify ?color= parameter was gated on
  // tone === "color", so every platform whose provider is not set up yet
  // (muted tone) dropped the color and its glyph fell back to currentColor
  // — near-black — on the chip. Facebook, Instagram, Pinterest and Twitch
  // were the visible cases. The color must never be gated on tone.
  assert.doesNotMatch(page, /tone === "color" \? "\?color=/);
  assert.match(page, /"\?color=" \+ encodeURIComponent\(displayColor\)/);
  // "Unavailable" stays honest, but through dimming — never by removing
  // the brand color.
  assert.match(page, /tone === "muted" \? " opacity-60" : ""/);
});

test("the four reported black icons carry their brand colors", () => {
  assert.equal(platformBrandColor(selectedConnectionPlatform("facebook")), "#1877F2");
  assert.equal(platformBrandColor(selectedConnectionPlatform("pinterest")), "#E60023");
  assert.equal(platformBrandColor(selectedConnectionPlatform("twitch")), "#9146FF");
  // Instagram's brand is a gradient, not one flat color: the page renders
  // it as an inline gradient SVG, never as a solid or black glyph.
  assert.match(page, /INSTAGRAM_ICON_PATH/);
  assert.match(page, /INSTAGRAM_GRADIENT_STOPS/);
  assert.match(page, /linearGradient/);
  for (const stop of ["#FEDA75", "#FA7E1E", "#D62976", "#962FBF", "#4F5BD5"]) {
    assert.match(page, new RegExp(stop.replace("#", "#")));
  }
});

test("near-black brand glyphs sit on a light disc that survives dark mode", () => {
  // Root cause of defect 2: the global dark-mode remap in index.css turns
  // every bg-white surface into the dark card color, so the BrandMark chip
  // — meant to be a white chip in both themes — went dark while the
  // near-black glyphs stayed black: black on dark. The disc class forces
  // a white chip (and dark fallback text) in both themes.
  assert.match(css, /\.brand-mark-disc \{[^}]*background-color: #ffffff !important/);
  assert.match(css, /html\.dark \.brand-mark-disc \{[^}]*background-color: #ffffff !important/);
  assert.match(page, /brand-mark-disc/);
  // No chip class list may use a bare bg-white: the dark-mode remap
  // would turn it dark again. (The word may still appear in comments.)
  assert.doesNotMatch(page, /className="[^"]*bg-white[^"]*"/);
  assert.doesNotMatch(page, /className=\{[^}]*bg-white/);
  // The fix is the disc, not lightening the glyphs: near-black brands keep
  // their true brand color on it.
  for (const id of ["x", "threads", "github", "notion"]) {
    const platform = selectedConnectionPlatform(id);
    assert.ok(relativeLuminance(platformBrandColor(platform)) < 0.05, id + " is near-black");
    assert.equal(brandIconColor(platformBrandColor(platform)), platformBrandColor(platform));
  }
  // TikTok looks near-black from its #010101 accent, but its brand field
  // (#FE2C55) wins, so its glyph is bright pink-red, not near-black.
  assert.equal(platformBrandColor(selectedConnectionPlatform("tiktok")), "#FE2C55");
  assert.ok(relativeLuminance(platformBrandColor(selectedConnectionPlatform("tiktok"))) >= 0.05);
});

test("platform names never break mid-word", () => {
  // Root cause of defect 3: the label used break-words (overflow-wrap:
  // break-word), which splits a single over-long word — "WordPress.com"
  // is wider than a 96px tile's content box, so it broke as
  // "WordPress.co" / "m". Labels now break only between words, tiles are
  // wide enough for the longest single token, and the full name is kept
  // as the hover/focus title.
  const label = page.match(/<span title=\{platform\.name\} className="([^"]*)">\{platform\.name\}<\/span>/);
  assert.ok(label, "platform label span exists with a full-name title");
  assert.match(label[1], /break-normal/);
  assert.doesNotMatch(label[1], /break-words|break-all|anywhere/);
  assert.doesNotMatch(page, /break-all/);
  assert.match(page, /ifund-card-grid grid grid-cols-3 gap-2 sm:grid-cols-\[repeat\(auto-fill,minmax\(112px,1fr\)\)\]/);
  const longest = Math.max(
    ...CONNECTION_PLATFORMS.flatMap((p) => p.name.split(/\s+/)).map((word) => word.length),
  );
  assert.ok(longest <= 13, "longest single token is " + longest + " chars (WordPress.com)");
});
