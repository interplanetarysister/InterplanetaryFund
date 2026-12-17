import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");

// Standalone pages must use the canonical LegalFooter (Our Story / About /
// Contact / Terms / Privacy / Health Privacy / Help & Legal / Get the app /
// Templates + copyright link) as a top-level contentinfo landmark, not a
// page-local footer variant nested inside <main>.
for (const page of ["src/pages/DeleteAccount.jsx", "src/pages/StudioPublishedPage.jsx", "src/pages/DownloadApp.jsx"]) {
  test(`${page} uses canonical LegalFooter outside main`, () => {
    const src = read(page);
    assert.match(src, /import LegalFooter from "@\/components\/LegalFooter"/);
    assert.match(src, /<LegalFooter/);
    assert.doesNotMatch(src, /<footer/);
    // LegalFooter must not be nested inside the page <main>: it renders
    // after the closing </main> so it is a top-level contentinfo landmark.
    assert.ok(
      src.indexOf("<LegalFooter") > src.lastIndexOf("</main>"),
      "LegalFooter renders after </main>",
    );
  });
}

test("DeleteAccount keeps its page note and dark tone", () => {
  const src = read("src/pages/DeleteAccount.jsx");
  assert.match(src, /available without the mobile app/);
  assert.match(src, /<LegalFooter tone="dark" \/>/);
});

test("LegalFooter carries the canonical link set", () => {
  const src = read("src/components/LegalFooter.jsx");
  for (const href of [
    "/our-story", "/about", "/contact", "/terms", "/privacy",
    "/health-privacy", "/legal", "/download", "/templates",
    "/help/copyright-and-intellectual-property",
  ]) {
    assert.ok(src.includes(`to="${href}"`), `LegalFooter links ${href}`);
  }
});

test("platform support card is a labelled section, not a second contentinfo", () => {
  const src = read("src/components/payments/PlatformSupportHostedButton.jsx");
  assert.match(src, /<section aria-label="Optional IFund platform support"/);
  assert.doesNotMatch(src, /<footer/);
});
