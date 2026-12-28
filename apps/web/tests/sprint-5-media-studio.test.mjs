import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  AUDIO_PRESETS,
  FRAME_OPTIONS,
  MEDIA_STUDIO_TABS,
  VIEW_GRADES,
  buildVideoFilter,
  classifyMixLevel,
  describeBalance,
  frameForId,
  gradeForId,
  presetForId,
  tabFromParam,
  toneForId,
} from "../src/lib/mediaStudio.mjs";

import {PROJECT_TABS,PROJECT_ROUTES} from "../src/lib/mediaProject.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Sprint 5 (2026-11-25): unified Media Studio (40-page list, page 23).
// Generator / Editor / Audio Editor / Library / Publish at /media-studio
// (Audio tab relabelled Audio Editor 2026-12-17; id stays "audio");
// /ai-images stays as a compatibility redirect to ?tab=generator.

test("studio tabs are exactly the five approved tabs, in order, deep-linked by ?tab=", () => {
  assert.deepEqual(
    MEDIA_STUDIO_TABS.map((tab) => tab.label),
    ["Generator", "Editor", "Audio Editor", "Library", "Publish"],
  );
  assert.equal(new Set(MEDIA_STUDIO_TABS.map((tab) => tab.id)).size, 5);
  assert.equal(tabFromParam("editor"), "editor");
  assert.equal(tabFromParam("audio"), "audio");
  assert.equal(tabFromParam("publish"), "publish");
  assert.equal(tabFromParam(""), "generator");
  assert.equal(tabFromParam("unknown-tab"), "generator");
  assert.equal(tabFromParam(null), "generator");
  const page = read("src/pages/MediaStudio.jsx");
  for (const tab of MEDIA_STUDIO_TABS) {
    assert.ok(page.includes(`id="studio-panel-${tab.id}"`), `missing panel ${tab.id}`);
    assert.ok(page.includes(`id="studio-panel-${tab.id}"`), `missing legacy tool panel ${tab.id}`);
  }
  assert.match(page, /role="tablist"/);
  assert.deepEqual(PROJECT_TABS.map(tab=>tab.label),["Image","Video","Audio","Storyboard","Publish"]);
  assert.ok(PROJECT_ROUTES.some(tab=>tab.id==="library"));
  assert.match(page, /aria-selected=\{mode===item\.id\}/);
  // B4: shared useEnumParam tab pattern (push + normalization).
  assert.match(page, /useEnumParam\(\{ param: "tab", allowed: PROJECT_ROUTES, fallback: "generator" \}\)/);
});

test("viewing controls build the exact live filter string for the preview", () => {
  assert.equal(
    buildVideoFilter({ brightness: 100, contrast: 100, saturation: 100, warmth: 0, grade: "none" }),
    "brightness(100%) contrast(100%) saturate(100%)",
  );
  assert.equal(
    buildVideoFilter({ brightness: 115, contrast: 90, saturation: 130, warmth: 25, grade: "warm" }),
    "brightness(115%) contrast(90%) saturate(130%) sepia(0.25) sepia(0.25) saturate(1.15)",
  );
  assert.equal(
    buildVideoFilter({ brightness: 100, contrast: 100, saturation: 100, warmth: -20, grade: "cool" }),
    "brightness(100%) contrast(100%) saturate(100%) hue-rotate(-4.0deg) hue-rotate(-12deg) saturate(1.1)",
  );
  assert.equal(buildVideoFilter({}), "brightness(100%) contrast(100%) saturate(100%)");
  assert.equal(buildVideoFilter({ brightness: "nope", grade: "missing" }), "brightness(100%) contrast(100%) saturate(100%)");
  assert.equal(gradeForId("bold").label, "High contrast");
  assert.equal(gradeForId("nope").id, "none");
  assert.equal(frameForId("9:16").aspect, "9 / 16");
  assert.equal(frameForId("16:9").label, "Wide 16:9");
  assert.equal(frameForId("nope").id, "9:16");
  assert.deepEqual(FRAME_OPTIONS.map((option) => option.id), ["1:1", "4:5", "9:16", "16:9"]);
  assert.deepEqual(VIEW_GRADES.map((grade) => grade.id), ["none", "warm", "cool", "bold", "soft"]);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /<VideoWithSoundtrack[^>]*videoStyle=\{\{ filter, objectPosition: anchorPosition \}\}/);
  assert.match(page, /<img[^>]*style=\{\{ filter, objectPosition: anchorPosition \}\}/);
  assert.match(page, /buildVideoFilter\(viewing\)/);
  assert.match(page, /VIEWING CONTROLS — UNDER THE VIDEO, LIVE AS CHANGED/);
  assert.match(page, /change this preview the moment you move them/);
  assert.match(page, /FRAME_OPTIONS\.map/);
  assert.match(page, /Show the safe-zone guide/);
  assert.match(page, /SAFE ZONE — KEEP TEXT INSIDE/);
  assert.match(page, /canvas\.toBlob/);
  assert.match(page, /context\.filter = filter/);
  assert.match(page, /drawImage\(video,/);
  assert.match(page, /Download frame still \(current look \+ frame\)/);
  assert.match(page, /The original file is unchanged/);
  assert.match(page, /Edit your media/);
});

test("Generator reuses the existing image studio and states video generation honestly", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /import AIImageStudio from "\.\/AIImageStudio"/);
  assert.match(page, /<AIImageStudio/);
  assert.match(page, /onArtworkReady=\{handleArtworkReady\}/);
  assert.match(page, /onArtworkSaved=\{handleArtworkSaved\}/);
  assert.match(page, /onSendToEditor=/);
  // Video generation is wired through its own component; while the owner
  // flag is off it must say so plainly instead of pretending to generate.
  assert.match(page, /import AIVideoStudio from "\.\/AIVideoStudio"/);
  assert.match(page, /<AIVideoStudio/);
  const video = read("src/pages/AIVideoStudio.jsx");
  assert.match(video, /Video generation is turned off on this deployment/);
  assert.match(video, /will not pretend to generate a video/);
  assert.match(video, /\/api\/ai\/videos\/status/);
  assert.match(video, /\/api\/ai\/videos\/generate/);
  // No second image generator may be built inside the Studio.
  assert.doesNotMatch(page, /\/api\/ai\/images\/generate/);
  assert.doesNotMatch(page, /flux-1-schnell/);
  const studio = read("src/pages/AIImageStudio.jsx");
  assert.match(studio, /AIImageStudio\(\{ onArtworkReady, onArtworkSaved, onSendToEditor, onArtworkStored, promptValue, onPromptChange, usePromptDock=false, projectOwnerId \}/);
  assert.match(studio, /onArtworkReady\?\.\(\{ file: jpeg, url, kind:/);
  assert.match(studio, /onArtworkSaved\?\.\(url\)/);
  // Owner decision 2026-11-30: the review button is labelled "Edit" (it
  // still opens the Editor via onSendToEditor); the old "Send to Editor"
  // label is gone on purpose. Owner decision 2026-11-30 (light-background
  // and studio-buttons build): Edit renders whenever an image exists,
  // with or without the onSendToEditor prop — the old `{onSendToEditor &&`
  // guard is gone; without a handler it says where to edit instead.
  assert.match(studio, />\s*Edit\s*<\/button>/);
  assert.doesNotMatch(studio, /onSendToEditor &&/);
  assert.match(studio, /function editInEditor\(\)/);
});

test("Send-to-Editor moves an item into the Editor tab", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /function sendToEditor\(item\)/);
  assert.match(page, /setSelectedId\(item\.id\)/);
  assert.match(page, /setTab\("editor"\)/);
  assert.match(page, /entry\.file === file \|\| entry\.url === url/);
  // Owner decision 2026-11-30: the Library button is labelled "Edit" (it
  // still opens the item in the Editor via sendToEditor).
  assert.match(page, /sendToEditor\(item\)\}>Edit<\/button>/);
  assert.match(page, /selectedId/);
  assert.match(page, /selected\.kind === "video"/);
});

test("Audio tab mixes real uploaded layers with the Web Audio API", () => {
  assert.equal(AUDIO_PRESETS.length, 4);
  assert.deepEqual(presetForId("clear-voice").gains, { voice: 1, music: 0.35, effects: 0.4 });
  assert.equal(presetForId("nope").id, "balanced");
  assert.equal(describeBalance({ voice: 1, music: 0.3, effects: 0.3 }), "Voice leads — good for spoken posts.");
  assert.equal(describeBalance({ voice: 0, music: 0, effects: 0 }), "All layers are silent.");
  assert.match(describeBalance({ voice: 0.6, music: 0.6, effects: 0.6 }), /close in level/);
  assert.equal(classifyMixLevel({ peak: 1, rms: 0.5 }).level, "Too loud");
  assert.equal(classifyMixLevel({ peak: 0.5, rms: 0.01 }).level, "Very quiet");
  assert.equal(classifyMixLevel({ peak: 0.5, rms: 0.05 }).level, "Quiet");
  assert.equal(classifyMixLevel({ peak: 0.5, rms: 0.2 }).level, "Healthy level");
  assert.equal(classifyMixLevel({ peak: 0.5, rms: 0.6 }).level, "Loud");
  assert.equal(toneForId("528").frequency, 528);
  assert.equal(toneForId("nope").frequency, 528);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /AudioContext/);
  assert.match(page, /createGain\(\)/);
  assert.match(page, /createAnalyser\(\)/);
  assert.match(page, /createStereoPanner\(\)/);
  assert.match(page, /decodeAudioData/);
  assert.match(page, /getFloatTimeDomainData/);
  assert.match(page, /getByteFrequencyData/);
  assert.match(page, /createOscillator\(\)/);
  assert.match(page, /Save mix as A/);
  assert.match(page, /Listen to A/);
  assert.match(page, /measured live from your mix/);
  // The in-browser mix is honest about what it is: the mix plays live only,
  // and sound clips (uploaded, generated narration, admin-shared) are the
  // server-side way to put sound on a saved video.
  assert.match(page, /sound clips/);
  assert.match(page, /VideoSoundtrackSection/);
  assert.match(page, /never claimed to be\s*\n?\s*split into layers/);
  // Manual-trace repairs: a failed decode must stop already-started layers;
  // A/B listen must keep its indicator while playback starts; unmount must
  // stop the tone's source, not call .stop() on the { source, gain } holder.
  assert.match(page, /if\(!active\(\)\)return;\s*stopSources\(\);/);
  assert.match(page, /const startAt=engine.ctx.currentTime\+0.03/);
  assert.match(page, /stopSources\(\);\r?\n\s*setPlaying\(false\);/);
  assert.match(page, /playMix\(\{ keepSnapshot = false, mutedOverride, soloedOverride \} = \{\}\)/);
  assert.match(page, /void playMix\(\{ keepSnapshot: true \}\)/);
  assert.match(page, /engine\.tone\.source\.stop\(\)/);
});

test("Library shows real Studio items with an honest empty state; Publish links to the social composer", () => {
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /No media on this device yet\. Generate artwork or upload a file above/);
  assert.match(page, /Make an image/);
  // The previous session-only warning was replaced by a persistent owner-scoped R2 library.
  assert.match(page, /<PrivateMediaLibrary/);
  assert.match(page, /<StoredCoverLibrary/);
  assert.match(page, /Deleting a local item does not delete a stored cover image/);
  const cloud=read("src/components/media/PrivateMediaLibrary.jsx");
  assert.match(cloud, /uploadMyMedia/);
  assert.match(cloud, /deleteMyMedia/);
  assert.match(cloud, /deleteAllMyMedia/);
  assert.match(cloud, /listIncompleteMedia/);
  assert.match(page, /This session only/);
  assert.match(page, /Saved on this device/);
  assert.match(page, /localStorage\.getItem\(key\)/);
  assert.match(page, /STUDIO_LIBRARY_KEY \+ ":" \+ ownerId/);
  assert.match(page, /Open the social composer/);
  assert.match(page, /to="\/social"/);
  assert.match(page, /Copy post text with link/);
  assert.match(page, /carry into the composer, attached/);
  assert.match(page, /Save to IFund cover storage/);
  assert.match(page, /uploadCampaignCover\(authClient\(\), file, \{expectedOwnerId:scope.owner\}\)/);
  assert.match(page, /Load into Audio mix/);
  assert.match(page, /function loadAudioItem\(item\)/);
  assert.match(page, /loaded as the .* track/);
  assert.match(page, /Clear .* track/);
});

test("Media Studio contains no test content, fabricated results, or Stitch jargon", () => {
  const page = read("src/pages/MediaStudio.jsx");
  const lib = read("src/lib/mediaStudio.mjs");
  for (const source of [page, lib]) {
    assert.doesNotMatch(source, /Elena Vance/i);
    assert.doesNotMatch(source, /Commander Vance/i);
    assert.doesNotMatch(source, /Vance/);
    assert.doesNotMatch(source, /retention.*%/i);
    assert.doesNotMatch(source, /engagement spike/i);
    assert.doesNotMatch(source, /G-force|G-FORCE/);
    assert.doesNotMatch(source, /viral.*score/i);
    assert.doesNotMatch(source, /3-stem DSP/i);
    assert.doesNotMatch(source, /spectral FFT/i);
    assert.doesNotMatch(source, /Lissajous/i);
    assert.doesNotMatch(source, /audience stress telemetry/i);
    assert.doesNotMatch(source, /lorem/i);
  }
  assert.match(page, /No tracking and no score/);
  assert.match(page, /measured live from your mix/);
});

test("routes, titles, navigation and acceptance entries wire the Studio in", () => {
  const app = read("src/App.jsx");
  assert.match(app, /path="\/media-studio" element=\{<MemberAccess><MediaStudio/);
  assert.match(app, /path="\/ai-images" element=\{<MemberAccess><Navigate to="\/media-studio\?tab=generator" replace/);
  assert.doesNotMatch(app, /AIImageStudio/);
  const layout = read("src/components/Layout.jsx");
  assert.match(read("src/lib/pageMeta.mjs"), /"\/media-studio": "Media Studio"/); // B2 titles in pageMeta
  assert.match(read("src/lib/navModel.mjs"), /\{ to: "\/media-studio", label: "Media Studio"/); // Slice 3 nav model
  const nav = read("src/components/communications/PublishingWorkflowNav.jsx");
  assert.match(nav, /href: "\/media-studio\?tab=generator"/);
  const workspace = read("src/pages/CampaignWorkspace.jsx");
  assert.match(workspace, /to="\/media-studio\?tab=generator"/);
  assert.doesNotMatch(workspace, /to="\/ai-images"/);
  const acceptance = JSON.parse(read("ci/route-acceptance.json"));
  const byRoute = new Map(acceptance.routes.map((entry) => [entry.route, entry]));
  assert.ok(byRoute.has("/media-studio"), "missing /media-studio acceptance entry");
  assert.equal(byRoute.get("/media-studio").role, "member");
  assert.equal(byRoute.get("/media-studio").component, "MediaStudio");
  assert.ok(byRoute.has("/ai-images"), "/ai-images must stay in the acceptance matrix as a redirect");
  // R-04: the route renders a Navigate to the Media Studio generator tab,
  // not MediaStudio itself; the ledger must name the rendered element.
  assert.equal(byRoute.get("/ai-images").component, "Navigate");
  assert.match(byRoute.get("/ai-images").source_evidence, /MediaStudio\.jsx/);
  // The third-party Stitch tour inventory must list the new route exactly,
  // with /ai-images marked as the redirect it now is.
  const tour = read("public/stitch-review/index.html");
  assert.match(tour, /"path":\s*"\/media-studio",\s*"label":\s*"Media Studio",\s*"access":\s*"Member"/);
  assert.match(tour, /"path":\s*"\/ai-images",\s*"label":\s*"AI Image Studio",\s*"access":\s*"Member",\s*"group":\s*"Discover & Tools",\s*"dynamic":\s*false,\s*"redirected":\s*true/);
});
