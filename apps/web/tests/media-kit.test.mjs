import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import {
  MEDIA_KIT_ONE_LINER, MEDIA_KIT_SHORT, MEDIA_KIT_STANDARD, MEDIA_KIT_FOUNDER,
  MEDIA_KIT_FACTS, MEDIA_KIT_ASSETS, MEDIA_KIT_PACK_FILES,
} from "../src/lib/mediaKit.mjs";
import { buildStoredZip, crc32 } from "../src/lib/mediaKitZip.mjs";
import { HEADSHOT_JPEG_BASE64 } from "../src/lib/mediaKitHeadshot.mjs";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("media kit route, redirect, title, sitemap, known-paths registered", () => {
  const app = read("../src/App.jsx");
  assert.match(app, /path="\/media-kit"/);
  assert.match(app, /path="\/press" element=\{<Navigate to="\/media-kit" replace \/>\}/);
  assert.match(read("../src/lib/pageMeta.mjs"), /"\/media-kit": "Press Dock"/);
  assert.match(read("../functions/sitemap.xml.js"), /"\/media-kit"/);
  assert.match(read("../public/sitemap.xml"), /interplanetaryfund\.com\/media-kit/);
  const fn = read("../functions/[[path]].js");
  assert.match(fn, /"\/media-kit", "\/press"/);
  assert.match(fn, /"\/media-kit\/"/);
});

test("media kit copy: verified facts, no forbidden claims", () => {
  const all = [MEDIA_KIT_ONE_LINER, MEDIA_KIT_SHORT, MEDIA_KIT_STANDARD, MEDIA_KIT_FOUNDER,
    ...MEDIA_KIT_FACTS.flat()].join("\n");
  for (const fact of ["Michelle Rogers", "Mikki", "Everett, Washington", "woman-owned",
    "$4.99", "$9.99", "7%", "3%", "1%", "14-day trial", "2.89% + $0.29",
    "lifetime points and status", "never cash", "support@interplanetaryfund.com",
    "Sole proprietorship", "ZENITH", "walkthrough"]) {
    assert.ok(all.includes(fact), `missing fact: ${fact}`);
  }
  for (const banned of ["Meagan", "Longfellow", "tax-deductible", "tax deductible",
    "S-corp", "nonprofit organization", "Orbital Display", "users strong",
    "raised $", "success rate"]) {
    assert.ok(!all.toLowerCase().includes(banned.toLowerCase()), `forbidden claim: ${banned}`);
  }
  const page = read("../src/pages/MediaKit.jsx");
  assert.doesNotMatch(page, /user-profile-reference/);
  assert.match(page, /Michelle Rogers \(Mikki\), founder of Interplanetary Fund/);
  assert.match(page, /min-h-11|min-h-12/);
  assert.match(page, /<details/);
});

test("media kit pack files exist and match source copy", () => {
  for (const href of MEDIA_KIT_PACK_FILES) {
    const text = read(`../public${href}`);
    assert.ok(text.length > 100, href);
    assert.doesNotMatch(text, /Meagan|Longfellow|tax-deductible/i);
  }
  assert.ok(read("../public/media-kit/boilerplate.txt").includes(MEDIA_KIT_STANDARD));
  assert.ok(read("../public/media-kit/founder-bio.txt").includes(MEDIA_KIT_FOUNDER));
  for (const asset of MEDIA_KIT_ASSETS) {
    assert.ok(fs.existsSync(new URL(`../public${asset.href}`, import.meta.url)), asset.href);
  }
});

test("founder headshot embedded, caption correct, no puppy reference", () => {
  const bytes = Buffer.from(HEADSHOT_JPEG_BASE64, "base64");
  assert.equal(bytes[0], 0xff); assert.equal(bytes[1], 0xd8);
  assert.ok(bytes.length > 40000);
  const page = read("../src/pages/MediaKit.jsx");
  assert.match(page, /HEADSHOT_DATA_URI/);
  assert.doesNotMatch(page, /user-profile-reference/);
});

test("stored zip builder produces a valid archive structure", () => {
  const enc = new TextEncoder();
  const zip = buildStoredZip([
    { name: "ifund-media-kit/README.txt", data: enc.encode("hello") },
    { name: "ifund-media-kit/logo.svg", data: enc.encode("<svg/>") },
  ]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50); // local header
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50); // end of central dir
  assert.equal(view.getUint16(end + 10, true), 2); // entry count
  assert.equal(crc32(enc.encode("123456789")), 0xcbf43926); // known CRC-32 check value
  assert.ok(new TextDecoder().decode(zip).includes("ifund-media-kit/README.txt"));
});
