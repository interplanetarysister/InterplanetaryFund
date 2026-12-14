import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");

// About (/about), OurStory (/our-story) and DownloadApp (/download) are
// routed OUTSIDE <Layout />, so no host supplies a <main> landmark — and
// none of the three rendered one, leaving screen-reader users with no
// main landmark to jump to (every other standalone page has one). Each
// page's primary content now sits in exactly one <main>, with the
// LegalFooter / mobile nav left outside it.
const pages = [
  ["About", "../src/pages/About.jsx", /<Route path="\/about" element={<About \/>} \/>/],
  ["OurStory", "../src/pages/OurStory.jsx", /<Route path="\/our-story" element={<OurStory \/>} \/>/],
  ["DownloadApp", "../src/pages/DownloadApp.jsx", /<Route path="\/download" element={<DownloadApp \/>} \/>/],
];

for (const [name, path, route] of pages) {
  test(`${name} renders exactly one main landmark around its h1`, () => {
    const source = read(path);
    assert.match(app, route, `${name} stays a standalone route outside Layout`);
    assert.equal(source.match(/<main[\s>]/g)?.length, 1, `${name} has one <main>`);
    assert.equal(source.match(/<\/main>/g)?.length, 1, `${name} closes its <main>`);
    const mainStart = source.search(/<main[\s>]/);
    const mainEnd = source.indexOf("</main>");
    const h1 = source.search(/<h1[\s>]/);
    assert.ok(mainStart < h1 && h1 < mainEnd, `${name} h1 sits inside <main>`);
  });
}

test("About and OurStory keep LegalFooter outside main (contentinfo)", () => {
  for (const path of ["../src/pages/About.jsx", "../src/pages/OurStory.jsx"]) {
    const source = read(path);
    assert.ok(source.indexOf("</main>") < source.indexOf("<LegalFooter"),
      `${path} footer follows </main>`);
  }
});

test("OurStory keeps mobile nav outside main", () => {
  const source = read("../src/pages/OurStory.jsx");
  assert.ok(source.indexOf("<MobileBottomNav") < source.search(/<main[\s>]/));
  assert.ok(source.indexOf("<QuickActions") < source.search(/<main[\s>]/));
});
