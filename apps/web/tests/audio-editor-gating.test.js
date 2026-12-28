import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipLoops, clampGain, NARRATION_LANGS } from "../src/api/audioClips.js";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("soundtrack helpers: music and effects loop, voice plays once; gain clamps to 0..1", () => {
  assert.equal(clipLoops("music"), true);
  assert.equal(clipLoops("effects"), true);
  assert.equal(clipLoops("voice"), false);
  assert.equal(clampGain(0.5), 0.5);
  assert.equal(clampGain(2), 1);
  assert.equal(clampGain(-1), 0);
  assert.equal(clampGain("not a number"), 0.8);
  assert.equal(clampGain(undefined), 0.8);
  assert.deepEqual(NARRATION_LANGS.map((lang) => lang.id), ["en", "es", "fr", "zh", "jp", "kr"]);
});

test("audio routes are wired in the Worker and the Pages entrypoint", () => {
  const index = read("../../../worker/index.js");
  assert.match(index, /import \{ routeAudioClips \} from '\.\/audioClips\.js';/);
  assert.match(index, /pathname === '\/api\/ai\/audio\/status'/);
  assert.match(index, /pathname\.startsWith\('\/api\/ai\/audio\/clips\/'\)/);
  assert.match(index, /soundtrack\$\/i\.test\(pathname\)/);
  const entrypoint = read("../functions/api/ai/audio/[[path]].js");
  assert.match(entrypoint, /routeAudioClips/);
  assert.ok(entrypoint.includes("api\\/ai\\/audio\\/clips"), "entrypoint guards the clip-by-id route");
  assert.match(entrypoint, /soundtrack/);
});

test("video studio shows the sound picker after a video completes; media studio has the sound section", () => {
  const video = read("../src/pages/AIVideoStudio.jsx");
  assert.match(video, /import SoundtrackPicker from "@\/components\/media\/SoundtrackPicker";/);
  assert.match(video, /import VideoWithSoundtrack from "@\/components\/media\/VideoWithSoundtrack";/);
  assert.match(video, /<VideoWithSoundtrack videoSrc=\{previewUrl\} videoMediaId=\{job\?\.media_id\}/);
  assert.match(video, /job\?\.state === "completed" && job\?\.media_id \? \(/);
  assert.match(video, /<SoundtrackPicker videoMediaId=\{job\.media_id\}/);
  const studio = read("../src/pages/MediaStudio.jsx");
  assert.match(studio, /import VideoSoundtrackSection from "@\/components\/media\/VideoSoundtrackSection";/);
  assert.match(studio, /<VideoSoundtrackSection projectItem=\{selected\}/);
  assert.doesNotMatch(studio, /There is\s+no audio backend/);
});

test("soundtrack picker covers upload, narration, shared library, and admin sharing", () => {
  const picker = read("../src/components/media/SoundtrackPicker.jsx");
  assert.match(picker, /listSoundClips\(\)/);
  assert.match(picker, /narrateSoundClip\(\{ text: narrationText\.trim\(\), lang: narrationLang \}\)/);
  assert.match(picker, /uploadMyMedia\(authClient\(\), file\)/);
  assert.match(picker, /Shared library — added by administrators/);
  assert.match(picker, /Share with all members/);
  assert.match(picker, /isAdmin && \(/);
  const player = read("../src/components/media/VideoWithSoundtrack.jsx");
  assert.match(player, /The attached clip plays in sync with the video here\./);
  assert.match(player, /not baked into the video file/);
  assert.match(player, /onPlay=\{onPlay\}/);
  assert.match(player, /onSeeking=\{syncAudioToVideo\}/);
  assert.match(player, /audio\.loop = clipLoops\(soundtrack\?\.clip\?\.layer\)/);
});

test("narration refreshes the shared creation balance: it spends the same allowance as images", () => {
  // Narration reserves from the shared 15/week trial pool (worker/audioClips
  // narrate() calls reserveTrialContent with kind 'audio'), and the balance
  // banner refreshes only on ifund-ai-creation-completed. Without the
  // dispatch here, a member who narrates first sees a stale balance in the
  // image studio and image generation then fails with a surprise
  // "allowance used" error — generation apparently broken after using audio.
  const picker = read("../src/components/media/SoundtrackPicker.jsx");
  assert.match(picker,
    /async function generateNarration[\s\S]*?window\.dispatchEvent\(new Event\("ifund-ai-creation-completed"\)\)/,
    "successful narration must dispatch the creation-completed event inside generateNarration");
});

test("creation pages send guests to the login screen, not an inline panel", () => {
  const gate = read("../src/components/auth/MemberAccess.jsx");
  assert.match(gate, /<Navigate\s+to=\{"\/login\?returnTo="/);
  assert.doesNotMatch(gate, /Anonymous visitors can browse freely\. Creating campaigns/);
});
