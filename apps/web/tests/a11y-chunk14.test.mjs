import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 14: ambiguous link purpose. The planet purchase panel
// (PlanetPurchase in components/planets/PlanetButton.jsx) linked to
// /help/planets with the bare visible text "Learn more" and no
// aria-label, so in a links list / out of visual context its purpose
// was indistinguishable from any other "Learn more" link. The link now
// declares aria-label="Learn more about planets" — context taken from
// its existing /help/planets destination and the surrounding
// "Buy planets" region, no new copy beyond that. The accessible name
// still starts with the visible text (label-in-name), and the visible
// text, href, and styling are unchanged.

test("planet help link declares a contextual accessible name", () => {
  const code = src("components/planets/PlanetButton.jsx");
  const link = code.match(/<Link\s+to="\/help\/planets"[^>]*>Learn more<\/Link>/);
  assert.ok(link, "planet help link not found");
  assert.match(
    link[0],
    /aria-label="Learn more about planets"/,
    `planet help link lacks contextual aria-label: ${link[0]}`,
  );
});

test("no bare Learn more link remains in PlanetButton", () => {
  const code = src("components/planets/PlanetButton.jsx");
  for (const match of code.matchAll(/<Link\b[^>]*>Learn more<\/Link>/g)) {
    assert.match(
      match[0],
      /aria-label="Learn more [^"]+"/,
      `bare Learn more link: ${match[0]}`,
    );
  }
});
