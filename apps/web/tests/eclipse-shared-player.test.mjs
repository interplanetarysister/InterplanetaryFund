import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../src/pages/MediaStudio.jsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles-ifund-studio.css", import.meta.url), "utf8");

test("the primary visual canvas is shared across editing tools and expanded Player mode", () => {
  assert.equal((source.match(/externalVideoRef=\{videoRef\}/g) || []).length, 1);
  assert.doesNotMatch(source, /<video[\s>]/);
  const player=readFileSync(new URL("../src/components/media/VideoWithSoundtrack.jsx",import.meta.url),"utf8");
  assert.match(player,/const videoRef = externalVideoRef \|\| internalVideoRef/);
  assert.match(player,/onSeeking=\{syncAudioToVideo\}/);
  assert.match(source, /started && hasVisual && <section aria-label="Eclipse media player"/);
  assert.match(source, /showPlayer \? "ifund-eclipse-stage-expanded"/);
  assert.match(source, /safeZone && editing && !showPlayer/);
  assert.match(source, /hidden=\{showPlayer\} ref=\{viewportRef\}/);
  assert.match(source, /hidden=\{showPlayer\} className="ifund-project-actions"/);
  assert.match(source, /showPlayer \? "Studio" : "Player"/);
  assert.match(css, /\.ifund-eclipse-stage-expanded\s*\{flex:1 1 auto/);
  assert.match(css, /width:min\(100cqw,calc\(100cqh \* var\(--eclipse-ratio\)\)\)/);
});
test("account changes close Player and guard late private-library and Gemini responses", () => {
  assert.match(source, /setPlayerMode\(false\);setCampaignId/);
  assert.match(source, /if \(!authRevision\) apply\(data\?\.user\)/);
  assert.match(source, /const blob = await downloadMyMedia\(authClient\(\), row\);\s*if \(ownerRef\.current !== owner \|\| !isCurrentProject\(scope\)\) return;/);
  assert.match(source, /data\.session\.user\?\.id !== owner \|\| ownerRef\.current !== owner/);
  assert.match(source, /if \(ownerRef\.current !== owner\) return;\s*const text = typeof result\?\.text/);
});

test("the owner-approved Eclipse palette is scoped to the project and preserves light mode", () => {
  assert.match(css, /\.ifund-project-frame \{--eclipse-void:#05070f/);
  assert.match(css, /--eclipse-amber:#ffb347/);
  assert.match(css, /--eclipse-cyan:#5ce1e6/);
  assert.match(css, /\.dark \.ifund-project-frame \.ifund-project-tabs button\[aria-selected="true"\]/);
  assert.match(css, /font-family:'Space Grotesk',var\(--font-heading\)/);
});
