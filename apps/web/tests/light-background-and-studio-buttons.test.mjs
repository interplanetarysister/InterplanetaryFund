import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Owner decisions 2026-11-30 (light-background and studio-buttons build):
// the shared page background is restored in light mode with light
// versioned coloring (same designs, same geometry), and every Media
// Studio surface shows an explicit Edit and Save where one can apply.

test("light background: light mandala keeps the dark geometry with deep strokes", () => {
  const dark = read("public/cosmic-symmetry.svg");
  const light = read("public/cosmic-symmetry-light.svg");
  // Same mandala geometry: same viewBox, same circles and paths.
  assert.match(light, /viewBox="0 0 800 800"/);
  const circles = (source) => (source.match(/<circle/g) || []).length;
  const paths = (source) => (source.match(/<path/g) || []).length;
  assert.equal(circles(light), circles(dark));
  assert.equal(paths(light), paths(dark));
  // Deep indigo/violet/teal strokes, not the bright-on-dark palette.
  for (const stop of ["#4c3fd6", "#6d28d9", "#be185d", "#0f766e", "#0e7490"])
    assert.ok(light.includes(stop), `expected deep stop ${stop}`);
  for (const stop of ["#28e8ff", "#7688ff", "#ff69de", "#6effbb", "#aafaff", "#76eaff"])
    assert.ok(!light.includes(stop), `bright-on-dark stop ${stop} must not appear in the light mandala`);
  // Strokes stay visible on near-white: line opacity in the .5-.7 band.
  assert.match(light, /stroke-width="1\.15" opacity="\.66"/);
});

test("light background: page and public surfaces use the light mandala, dark is untouched", () => {
  const css = read("src/styles-cosmic-refinement.css");
  // Light variants exist for the routed-page and public backgrounds.
  const lightRules = css.match(/html:not\(\.dark\)[^{]+\{[^}]*cosmic-symmetry-light\.svg[^}]*\}/g) || [];
  assert.ok(lightRules.length >= 2, "expected light variants for [data-page-scroll] and .ifund-public");
  assert.match(css, /html:not\(\.dark\)[^{]*\[data-page-scroll\][^{]*\{[^}]*cosmic-symmetry-light\.svg/);
  assert.match(css, /html:not\(\.dark\)[^{]*\.ifund-public:not\(\.ifund-auth\)[^{]*\{[^}]*cosmic-symmetry-light\.svg/);
  // Strengthened light washes: violet ~.14.
  assert.match(css, /html:not\(\.dark\)[^{]*\[data-page-scroll\][\s\S]*?rgb\(144 85 238 \/ \.14\)/);
  // The legal side rails use the light mandala at wide widths too.
  // (5 light references: page, public, legal washes-only rule, two rails.)
  assert.equal((css.match(/cosmic-symmetry-light\.svg/g) || []).length, 5);
  // Dark rules still use the dark mandala (5 references: page, public,
  // two legal rails, sacred-social).
  assert.equal((css.match(/url\("\/cosmic-symmetry\.svg"\)/g) || []).length, 5);
  // Dark washes are unchanged.
  assert.match(css, /rgb\(52 208 231 \/ \.10\)/);
});

test("light background: experience washes strengthen in light only, wizard card list is complete", () => {
  const css = read("src/index.css");
  // Base washes stay .08/.06 (dark keeps them).
  assert.match(css, /\.ifund-experience \{\s*min-height: 100dvh;\s*background-image:\s*radial-gradient\(70rem 34rem at 100% -10%, rgb\(99 102 241 \/ \.08\)/);
  // Light-only override strengthens them slightly.
  assert.match(css, /html:not\(\.dark\) \.ifund-experience \{\s*background-image:\s*radial-gradient\(70rem 34rem at 100% -10%, rgb\(99 102 241 \/ \.11\)/);
  assert.match(css, /html:not\(\.dark\) \.ifund-experience \{[\s\S]*?rgb\(34 211 238 \/ \.09\)/);
  // Solid bg-slate-950 joins its translucent siblings in the
  // campaign-quest light list.
  assert.match(css, /html:not\(\.dark\) \.campaign-quest :where\(\[class~="bg-slate-950"\]/);
});

test("AI Image Studio: Edit and Save render whenever an image exists, with or without the prop", () => {
  const studio = read("src/pages/AIImageStudio.jsx");
  // The generate-first hint is visible while no image exists.
  assert.ok(studio.includes("Generate artwork first — Save and Edit appear here with your image."));
  assert.match(studio, /\{!imageUrl && <p className="text-sm text-muted-foreground">Generate artwork first/);
  // Edit is no longer guarded by the onSendToEditor prop.
  assert.doesNotMatch(studio, /onSendToEditor &&/);
  assert.match(studio, /function editInEditor\(\)/);
  assert.match(studio, /else setMessage\("Open the Media Studio Editor tab to edit this image\."\)/);
  // The review section (only rendered once imageUrl is set) holds both.
  const review = studio.slice(studio.indexOf("{imageUrl && <section"), studio.indexOf("</section>}"));
  assert.match(review, /Save to IFund cover storage/);
  assert.match(review, /onClick=\{editInEditor\}>\s*Edit\s*<\/button>/);
});

test("AI Video Studio: Edit label, Save again, and a visible saved state on a preview", () => {
  const video = read("src/pages/AIVideoStudio.jsx");
  assert.doesNotMatch(video, /Send to Editor/);
  const preview = video.slice(video.indexOf("{previewUrl && ("));
  assert.match(preview, /onClick=\{retrySave\} disabled=\{Boolean\(busy\)\}>/);
  assert.match(preview, /Save again to private media library/);
  assert.match(preview, /Saved to private media library\./);
  assert.match(preview, /onSendToEditor\(\{ file: previewFile, url: previewUrl, kind: "video" \}\)\}>\s*Edit\s*<\/button>/);
  // Save again re-runs Advance (idempotent on a completed job) — the
  // provider_completed retry path is untouched.
  assert.match(video, /Retry saving the finished video/);
});

test("Media Studio Editor tab: an explicit Edit button for the loaded item", () => {
  const page = read("src/pages/MediaStudio.jsx");
  const editor = page.slice(page.indexOf('id="studio-panel-editor"'), page.indexOf('id="studio-panel-audio"'));
  // The text marker stays, and now a real Edit control sits with it.
  assert.match(editor, /Edit — \{selected\.name\}\./);
  assert.match(editor, /onClick=\{focusFraming\}>\s*Edit\s*<\/button>/);
  assert.match(page, /function focusFraming\(\)/);
  assert.match(page, /const framingRef = useRef\(null\)/);
  assert.match(editor, /<fieldset ref=\{framingRef\}[\s\S]*?PLATFORM FRAMING/);
  // Edit only focuses the framing controls; it never saves.
  const focus = page.slice(page.indexOf("function focusFraming()"), page.indexOf("function focusFraming()") + 400);
  assert.doesNotMatch(focus, /saveItemToCoverStorage|save\(/);
});

test("Media Studio Publish: audio gets Edit, video and audio get no fake cover Save", () => {
  const page = read("src/pages/MediaStudio.jsx");
  const publish = page.slice(page.indexOf('id="studio-panel-publish"'));
  const audio = publish.slice(publish.indexOf('selected.kind === "audio"'));
  assert.match(audio, /sendToEditor\(selected\)\}>Edit<\/button>/);
  assert.match(audio, /Download \{selected\.kind\} file/);
  assert.doesNotMatch(audio, /saveItemToCoverStorage/);
  const video = publish.slice(
    publish.indexOf('selected.kind === "video"'),
    publish.indexOf('selected.kind === "audio"'),
  );
  assert.match(video, /sendToEditor\(selected\)\}>Edit<\/button>/);
  assert.match(video, /Download \{selected\.kind\} file/);
  assert.doesNotMatch(video, /saveItemToCoverStorage/);
  // Publish now has Edit in all four branches (saved/unsaved image,
  // video, audio).
  assert.ok((publish.match(/sendToEditor\(selected\)\}>Edit<\/button>/g) || []).length >= 4);
});

test("Private Media Library: the open action is labelled Edit", () => {
  const library = read("src/components/media/PrivateMediaLibrary.jsx");
  assert.doesNotMatch(library, /Open in Editor/);
  assert.match(library, /onClick=\{\(\)=>void open\(item\)\}>Edit<\/button>/);
});
