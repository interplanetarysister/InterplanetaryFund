import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isConfirmedSoundtrack } from "../src/api/audioClips.js";
import { onRequest } from "../functions/api/ai/videos/[[path]].js";

test("soundtrack receipt must identify the requested clip and verified gain", () => {
  assert.equal(isConfirmedSoundtrack({clip_id:"clip",gain:0.8},"clip",0.8),true);
  for (const saved of [null,{}, {clip_id:"wrong",gain:0.8},{clip_id:"clip",gain:0.2},{clip_id:"clip",gain:null},{clip_id:"clip",gain:"not-a-number"},{clip_id:"clip"}]) {
    assert.equal(isConfirmedSoundtrack(saved,"clip",0.8),false);
  }
  assert.equal(isConfirmedSoundtrack({clip_id:null},null),true);
  assert.equal(isConfirmedSoundtrack({},null),false);
  assert.equal(isConfirmedSoundtrack({clip_id:"clip",gain:0.8},null),false);
});

test("actual Pages video prefix dispatches soundtrack to the gated audio handler", async () => {
  const request = new Request("https://interplanetaryfund.com/api/ai/videos/11111111-1111-4111-8111-111111111111/soundtrack");
  const result = await onRequest({ request, env: {} });
  assert.equal(result.status,503, "missing audio configuration must fail closed, not be lost to a 404 route");
  assert.equal(result.headers.get("cache-control"),"no-store");
});

test("narration attaches through confirmed readback, with honest separate failure state", () => {
  const picker=readFileSync(new URL("../src/components/media/SoundtrackPicker.jsx",import.meta.url),"utf8");
  assert.match(picker,/await persistAttachment\(clip\.id, gain\);[\s\S]*?Narration generated and attached/);
  assert.match(picker,/Narration saved to your clips, but attachment was not confirmed/);
  assert.doesNotMatch(picker,/await attach\(clip\.id, gain\);/);
  assert.match(picker,/await renameSoundClip\(/);
  assert.match(picker,/await deleteSoundClip\(/);
});
