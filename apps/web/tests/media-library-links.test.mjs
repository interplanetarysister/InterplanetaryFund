import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  MEDIA_LIBRARY_HREF,
  MEDIA_GENERATOR_HREF,
  MEDIA_KIND_META,
  mediaKindMeta,
  tabFromParam,
} from "../src/lib/mediaStudio.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Media-library slice (owner directive 2026-12-16): creation surfaces link
// to the real library, saved items carry small type icons/thumbnails,
// detail copy folds, targets are >=44px, touched contrast pairs pass AA
// text / 3:1 boundaries in both themes.

function luminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("library href points at the real Stage 4 Library tab", () => {
  assert.equal(MEDIA_LIBRARY_HREF, "/media-studio?tab=library");
  assert.equal(MEDIA_GENERATOR_HREF, "/media-studio?tab=generator");
  assert.equal(tabFromParam("library"), "library");
  const app = read("src/App.jsx");
  assert.match(app, /path="\/media-studio"/);
});

test("kind meta covers video/image/audio/document/file with labels", () => {
  for (const kind of ["video", "image", "audio", "document", "file"]) {
    assert.ok(MEDIA_KIND_META[kind].label.length > 0, kind);
    assert.match(MEDIA_KIND_META[kind].chip, /^bg-\S+ text-\S+$/);
  }
  assert.equal(mediaKindMeta("VIDEO").label, "Video");
  assert.equal(mediaKindMeta("mystery").label, "File");
  assert.equal(mediaKindMeta(undefined).label, "File");
});

test("shared link + icon component: 44px, real href, icon per kind", () => {
  const comp = read("src/components/media/MediaLibraryLink.jsx");
  assert.match(comp, /to=\{MEDIA_LIBRARY_HREF\}/);
  assert.match(comp, /min-h-11/);
  assert.match(comp, /border-2 border-input/);
  assert.match(comp, /Open your media library/);
  for (const icon of ["Clapperboard", "ImageIcon", "AudioLines", "FileText", "FolderOpen", "ArrowRight"]) {
    assert.ok(comp.includes(icon), icon);
  }
  // Thumbnails only from real URLs; private items fall back to the chip.
  assert.match(comp, /preload="metadata"/);
  assert.match(comp, /if \(!url/);
});

test("every creation surface links to the library", () => {
  const surfaces = {
    "src/pages/AIVideoStudio.jsx": 3, // header, queued, result
    "src/pages/AIImageStudio.jsx": 2, // header, result
    "src/components/campaigns/CampaignImageChoices.jsx": 2, // intro, result
    "src/pages/MediaStudio.jsx": 2, // header (non-library stages), publish
    "src/pages/Profile.jsx": 1,
    "src/pages/SocialFeedPage.jsx": 1, // empty picker
    "src/components/media/SoundtrackPicker.jsx": 1,
  };
  for (const [path, min] of Object.entries(surfaces)) {
    const src = read(path);
    const uses = (src.match(/<MediaLibraryLink/g) || []).length;
    assert.ok(uses >= min, `${path}: ${uses} library links, expected >= ${min}`);
    assert.match(src, /from "@\/components\/media\/MediaLibraryLink"/);
  }
});

test("no surface claims the library is 'below' the generator", () => {
  for (const path of ["src/pages/AIVideoStudio.jsx", "src/pages/AIImageStudio.jsx",
    "src/components/campaigns/CampaignImageChoices.jsx"]) {
    assert.doesNotMatch(read(path), /library below|Saved media below/i, path);
  }
});

test("saved items carry type icons/thumbnails in every library list", () => {
  const priv = read("src/components/media/PrivateMediaLibrary.jsx");
  assert.match(priv, /<MediaKindIcon kind=\{item\.content_kind\}\/>/);
  assert.match(priv, /mediaKindMeta\(item\.content_kind\)\.label/);
  const covers = read("src/components/media/StoredCoverLibrary.jsx");
  assert.match(covers, /<MediaKindIcon kind="image"/);
  assert.match(covers, /<img src=\{row\.url\}/);
  const studio = read("src/pages/MediaStudio.jsx");
  assert.match(studio, /<MediaItemThumb kind=\{item\.kind\}/);
  const social = read("src/pages/SocialFeedPage.jsx");
  assert.match(social, /<MediaKindIcon kind=\{item\.content_kind\}/);
  const profile = read("src/pages/Profile.jsx");
  for (const kind of ["video", "image", "audio"]) {
    assert.ok(profile.includes(`<MediaKindIcon kind="${kind}"`), kind);
  }
});

test("detail copy folds, honest limits preserved, empty states go Next", () => {
  const priv = read("src/components/media/PrivateMediaLibrary.jsx");
  assert.match(priv, /Limits &amp; privacy/);
  assert.match(priv, /Maximum 50 files or 256 MB total per account/);
  assert.match(priv, /Next: 1\. Generator — make media/);
  const covers = read("src/components/media/StoredCoverLibrary.jsx");
  assert.match(covers, /About saved covers/);
  assert.match(covers, /cannot be deleted until you remove or replace it/);
  const studio = read("src/pages/MediaStudio.jsx");
  assert.match(studio, /Next: 1\. Generator/);
  // Library link hides on the Library stage itself.
  assert.match(studio, /tab !== "library" && <div className="pt-1"><MediaLibraryLink \/><\/div>/);
});

test("chip + link contrast passes AA in both themes", () => {
  // Tailwind 200 fills with 950 text (light chip works on light + dark cards).
  const chips = [
    ["#f5d0fe", "#4a044e"], // fuchsia video
    ["#a5f3fc", "#083344"], // cyan image
    ["#fde68a", "#451a03"], // amber audio
    ["#a7f3d0", "#022c22"], // emerald document
    ["#e2e8f0", "#020617"], // slate file
    ["#facc15", "#000000"], // hazard-yellow library chip
  ];
  for (const [bg, fg] of chips) assert.ok(ratio(bg, fg) >= 4.5, `${bg}/${fg} ${ratio(bg, fg)}`);
  // Link boundary: --input hsl(215 16% 47%) ~= #65758a against light card
  // #ffffff and dark card hsl(221 43% 13.1%) ~= #131c30; >= 3:1 both.
  assert.ok(ratio("#65758a", "#ffffff") >= 3, `light boundary ${ratio("#65758a", "#ffffff")}`);
  assert.ok(ratio("#65758a", "#131c30") >= 3, `dark boundary ${ratio("#65758a", "#131c30")}`);
  // Saved-note green: emerald-700 on white, emerald-300 on dark card.
  assert.ok(ratio("#047857", "#ffffff") >= 4.5);
  assert.ok(ratio("#6ee7b7", "#131c30") >= 4.5);
});
