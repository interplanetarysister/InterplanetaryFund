import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 28: focus-visible ring for the entry-field exclusions that
// remained after chunk 27 — file/color inputs and iframe embeds.
//
// Trace of all 11 type="file" inputs (0 type="color" inputs exist):
// - 4 sr-only (PrivateMediaLibrary, MediaStudio x2, SocialFeedPage) sit
//   inside labels carrying has-[:focus-visible]:outline utilities, so
//   keyboard focus already rings the visible trigger — excluded via
//   :not(.sr-only) to avoid a clipped double indicator.
// - 7 visible (CampaignDocuments, PostAccessibilityEditor,
//   SoundtrackPicker, AIImageStudio, MediaStudio audio layer, Profile,
//   CreateCampaign) carry no focus utility and were explicitly excluded
//   from the entry-field focus-visible rule, so focus relied on the UA
//   outline alone — same gap chunk 27 closed for checkbox/radio/range.
// Trace of the 3 JSX iframe embeds (MediaStudio provider preview,
// OrbitShorts clip, PublicationArticle PDF): all titled, none carries a
// focus utility, no CSS suppresses their outline, and the MediaStudio
// wrapper is overflow-hidden, so an outset ring would be clipped —
// the iframe ring uses a negative offset to draw inside the frame edge.

test("global focus-visible ring covers visible file and color inputs", () => {
  const css = src("index.css");
  assert.match(
    css,
    /input\[type="file"\]:not\(\.sr-only\):focus-visible,\s*input\[type="color"\]:not\(\.sr-only\):focus-visible \{\s*outline: 2px solid hsl\(var\(--ring\)\);\s*outline-offset: 2px;\s*\}/,
  );
});

test("iframe embeds get an inset focus-visible ring (overflow-hidden wrapper cannot clip it)", () => {
  const css = src("index.css");
  assert.match(
    css,
    /iframe:focus-visible \{\s*outline: 2px solid hsl\(var\(--ring\)\);\s*outline-offset: -2px;\s*\}/,
  );
});

test("sr-only file inputs keep label has-focus-visible trigger rings (exclusion is safe)", () => {
  for (const path of [
    "components/media/PrivateMediaLibrary.jsx",
    "pages/MediaStudio.jsx",
    "pages/SocialFeedPage.jsx",
  ]) {
    const text = src(path);
    assert.match(text, /has-\[:focus-visible\]:outline/);
    assert.match(text, /className="sr-only"[^>]*type="file"|type="file"[^>]*className="sr-only"/);
  }
});

test("visible file inputs and titled iframes remain in source (coverage is load-bearing)", () => {
  let fileInputs = 0;
  let iframes = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url);
      else if (/\.jsx?$/.test(entry.name)) {
        const text = readFileSync(url, "utf8");
        fileInputs += (text.match(/type="file"/g) || []).length;
        // JSX embeds only; campaignEmbed/campaignShare .js string
        // templates are titled embed code for external sites.
        if (entry.name.endsWith(".jsx")) iframes += (text.match(/<iframe\s/g) || []).length;
      }
    }
  };
  walk(srcRoot);
  assert.equal(fileInputs, 13, `expected 11 file inputs, found ${fileInputs}`);
  assert.equal(iframes, 3, `expected 3 JSX iframes, found ${iframes}`);
  assert.match(src("pages/MediaStudio.jsx"), /<iframe src=\{selected\.url\} title=/);
  assert.match(src("pages/OrbitShorts.jsx"), /<iframe src=\{item\.video\.src\} title=/);
  assert.match(src("pages/PublicationArticle.jsx"), /<iframe title=\{item\.file_label\|\|item\.title\}/);
});

test("no rule suppresses focus outlines for file/color inputs or iframes", () => {
  const css = src("index.css");
  assert.doesNotMatch(css, /input\[type="(?:file|color)"\][^{]*\{[^}]*outline:\s*none/);
  assert.doesNotMatch(css, /(^|\s)iframe[^{]*\{[^}]*outline:\s*none/);
});
