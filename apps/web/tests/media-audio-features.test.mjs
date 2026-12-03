import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  CUSTOM_PRESETS_KEY,
  MAX_CUSTOM_PRESETS,
  clarityFilterParams,
  deleteCustomPreset,
  duckFactorForVoiceLevel,
  effectiveGains,
  loadCustomPresets,
  saveCustomPreset,
  validateCustomPreset,
} from "../src/lib/mediaStudio.mjs";
import { encodeWavPCM16 } from "../src/lib/audioExport.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Media Studio Audio features (workstream 3, branch B): solo / mute /
// audition per layer, custom preset saving, rendered mix export (WAV),
// a voice-clarity control, and music that softens under voice. All free,
// in-browser, and honest — no EQ curve is shown, no certified loudness
// number is claimed, and a mixed file is never claimed to be separable.

test("solo and mute change what is heard, never the saved levels", () => {
  const gains = { voice: 0.9, music: 0.6, effects: 0.6 };
  assert.deepEqual(
    effectiveGains({ gains, muted: {}, soloed: {} }),
    { voice: 0.9, music: 0.6, effects: 0.6 },
  );
  assert.deepEqual(
    effectiveGains({ gains, muted: { music: true }, soloed: {} }),
    { voice: 0.9, music: 0, effects: 0.6 },
  );
  assert.deepEqual(
    effectiveGains({ gains, muted: {}, soloed: { voice: true } }),
    { voice: 0.9, music: 0, effects: 0 },
  );
  // A muted soloed layer stays silent.
  assert.deepEqual(
    effectiveGains({ gains, muted: { voice: true }, soloed: { voice: true, music: true } }),
    { voice: 0, music: 0.6, effects: 0 },
  );
  assert.deepEqual(
    effectiveGains({ gains: { voice: 2, music: -1, effects: "loud" }, muted: {}, soloed: {} }),
    { voice: 1, music: 0, effects: 0 },
  );
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /Listen alone/);
  assert.match(page, /function auditionLayer\(layerId\)/);
  assert.match(page, /Listening to the \$\{layerId\} track alone/);
  assert.match(page, /function toggleMute\(layerId\)/);
  assert.match(page, /function toggleSolo\(layerId\)/);
  assert.match(page, /Mute silences this track; solo hears only this track/);
  assert.match(page, /playMix\(\{ mutedOverride: nextMuted, soloedOverride: nextSolo \}\)/);
});

test("custom presets save, replace by name, cap at twelve, and survive a reload", () => {
  assert.equal(CUSTOM_PRESETS_KEY, "ifund-media-studio-custom-presets-v1");
  assert.equal(MAX_CUSTOM_PRESETS, 12);
  const gains = { voice: 1, music: 0.2, effects: 0.3 };
  const preset = validateCustomPreset({ name: "  Quiet interview ", gains });
  assert.deepEqual(preset, { id: "quiet interview", name: "Quiet interview", gains });
  assert.equal(validateCustomPreset({ name: "", gains }), null);
  assert.equal(validateCustomPreset({ name: "x".repeat(41), gains }), null);
  assert.equal(validateCustomPreset({ name: "Ok", gains: { voice: 2, music: 0.2, effects: 0.3 } }), null);
  assert.equal(validateCustomPreset({ name: "Ok", gains: { voice: 0.5 } }), null);
  let list = saveCustomPreset([], { name: "A", gains });
  list = saveCustomPreset(list, { name: "B", gains: { voice: 0.5, music: 0.5, effects: 0.5 } });
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "B");
  // Saving under an existing name replaces it instead of duplicating.
  list = saveCustomPreset(list, { name: "a", gains: { voice: 0.1, music: 0.1, effects: 0.1 } });
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "a");
  assert.deepEqual(list[0].gains, { voice: 0.1, music: 0.1, effects: 0.1 });
  assert.equal(saveCustomPreset(list, { name: "", gains }).length, 2);
  const many = Array.from({ length: 15 }, (_, i) => ({ name: `P${i}`, gains }));
  assert.equal(many.reduce((current, entry) => saveCustomPreset(current, entry), []).length, 12);
  assert.deepEqual(deleteCustomPreset(list, "B"), list.filter((entry) => entry.name !== "B"));
  assert.deepEqual(loadCustomPresets(JSON.stringify(list)), list);
  assert.deepEqual(loadCustomPresets("not json"), []);
  assert.deepEqual(loadCustomPresets([{ name: "Bad", gains: { voice: 9, music: 0, effects: 0 } }]), []);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /Save current levels as a preset/);
  assert.match(page, /Your saved presets/);
  assert.match(page, /Saved presets live in this browser only/);
  assert.match(page, /localStorage\.setItem\(CUSTOM_PRESETS_KEY/);
  assert.match(page, /function saveCurrentPreset\(\)/);
  assert.match(page, /function applyCustomPreset\(preset\)/);
});

test("voice clarity is one peaking control on the voice track only", () => {
  assert.deepEqual(clarityFilterParams(0), { type: "peaking", frequency: 2800, q: 1, gain: 0 });
  assert.deepEqual(clarityFilterParams(4), { type: "peaking", frequency: 2800, q: 1, gain: 4 });
  assert.deepEqual(clarityFilterParams(-9), { type: "peaking", frequency: 2800, q: 1, gain: -6 });
  assert.deepEqual(clarityFilterParams(99), { type: "peaking", frequency: 2800, q: 1, gain: 6 });
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /Voice clarity/);
  assert.match(page, /function setClarity\(value\)/);
  assert.match(page, /createBiquadFilter\(\)/);
  assert.match(page, /to help the voice cut through the music/);
  assert.doesNotMatch(page, /2\.8 ?kHz notch/i);
  assert.doesNotMatch(page, /spectral carve/i);
});

test("music softens under voice only while someone is speaking", () => {
  assert.equal(duckFactorForVoiceLevel(0, false), 1);
  assert.equal(duckFactorForVoiceLevel(0.5, false), 1);
  assert.equal(duckFactorForVoiceLevel(0, true), 1);
  assert.equal(duckFactorForVoiceLevel(0.02, true), 1);
  assert.equal(duckFactorForVoiceLevel(0.05, true), 0.35);
  assert.equal(duckFactorForVoiceLevel(0.5, true), 0.35);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /Music softens under voice/);
  assert.match(page, /function updateDucking\(\)/);
  assert.match(page, /getFloatTimeDomainData\(time\)/);
  assert.match(page, /function setDucking\(enabled\)/);
  assert.match(page, /Music-softening under voice is live playback only/);
  assert.doesNotMatch(page, /-18 dB duck/i);
  assert.doesNotMatch(page, /sidechain/i);
});

test("WAV export encodes 16-bit PCM with a correct header and interleaved samples", () => {
  const bytes = encodeWavPCM16({
    channels: [Float32Array.from([0, 0.5, -0.5, 1]), Float32Array.from([0, -0.5, 0.5, -1])],
    sampleRate: 44100,
  });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (offset, length) => String.fromCharCode(...bytes.slice(offset, offset + length));
  assert.equal(bytes.length, 44 + 16);
  assert.equal(text(0, 4), "RIFF");
  assert.equal(view.getUint32(4, true), 36 + 16);
  assert.equal(text(8, 4), "WAVE");
  assert.equal(text(12, 4), "fmt ");
  assert.equal(view.getUint32(16, true), 16);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(28, true), 44100 * 4);
  assert.equal(view.getUint16(32, true), 4);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(text(36, 4), "data");
  assert.equal(view.getUint32(40, true), 16);
  // Interleaved: left 0.5 -> 16383, right -0.5 -> -16384.
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(46, true), 0);
  assert.equal(view.getInt16(48, true), 16383);
  assert.equal(view.getInt16(50, true), -16384);
  assert.equal(view.getInt16(52, true), -16384);
  assert.equal(view.getInt16(54, true), 16383);
  assert.equal(view.getInt16(56, true), 32767);
  assert.equal(view.getInt16(58, true), -32768);
  // Clipping: values beyond +/-1 clamp instead of wrapping.
  const clipped = encodeWavPCM16({ channels: [Float32Array.from([2, -2])], sampleRate: 8000 });
  const clippedView = new DataView(clipped.buffer, clipped.byteOffset, clipped.byteLength);
  assert.equal(clippedView.getInt16(44, true), 32767);
  assert.equal(clippedView.getInt16(46, true), -32768);
  assert.equal(clippedView.getUint16(22, true), 1);
  assert.throws(() => encodeWavPCM16({ channels: [], sampleRate: 44100 }), /No audio channels/);
  assert.throws(() => encodeWavPCM16({
    channels: [Float32Array.from([0, 1]), Float32Array.from([0])], sampleRate: 44100,
  }), /same length/);
  assert.throws(() => encodeWavPCM16({ channels: [Float32Array.from([0])], sampleRate: 0 }), /sample rate/);
  const page = read("src/pages/MediaStudio.jsx");
  assert.match(page, /Download mix as WAV/);
  assert.match(page, /function downloadMix\(\)/);
  assert.match(page, /OfflineAudioContext \|\| window\.webkitOfflineAudioContext/);
  assert.match(page, /new OfflineClass\(2,/);
  assert.match(page, /encodeWavPCM16\(\{/);
  assert.match(page, /Mix downloaded as a WAV file/);
  assert.match(page, /Mixes longer than 10 minutes cannot be exported/);
  assert.doesNotMatch(page, /Save & Master/);
});
