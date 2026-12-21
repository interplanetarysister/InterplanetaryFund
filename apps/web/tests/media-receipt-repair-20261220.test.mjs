// P0/P1 media + receipt repairs (audit 2026-12-20): self-hosted save/remove
// ReferenceError, stale labels, in-studio Gemini prompt assist, receipt
// plan-option Use buttons + goal launch, durable video job list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const video = readFileSync(new URL("../src/pages/AIVideoStudio.jsx", import.meta.url), "utf8");
const media = readFileSync(new URL("../src/pages/MediaStudio.jsx", import.meta.url), "utf8");
const receipt = readFileSync(
  new URL("../src/components/agents/AgentActionReceiptCard.jsx", import.meta.url), "utf8");

test("self-hosted save/remove never call the undefined setServerKey", () => {
  assert.doesNotMatch(video, /setServerKey/);
  // The one-time connector token is cleared on remove, never persisted.
  assert.match(video, /setServer\(null\); setConnectorToken\(""\);/);
  assert.doesNotMatch(video, /localStorage\.setItem\([^)]*(?:[Kk]ey|token)/);
});

test("resolution labels claim speed/quality, never provider cost", () => {
  assert.doesNotMatch(video, /provider cost/);
  assert.match(video, /480p — fastest, smallest file/);
  assert.match(video, /1080p — sharpest, slowest to prepare/);
});

test("editor badge no longer claims preview-only", () => {
  assert.doesNotMatch(media, /TEST RIG — PREVIEW ONLY/);
  assert.match(media, /LIVE EDITOR — YOUR REAL FILE/);
});

test("in-studio Gemini assist is text-only and fills the image description", () => {
  assert.match(media, /generateWithGemini\(\s*\{ kind: "text",/);
  assert.match(media, /setImagePrompt\(\(current\) => \(\{ \.\.\.current, description: text \}\)\)/);
  assert.match(media, /Gemini wrote text only/);
  assert.match(media, /isQuotaError\(cause\)/);
  const handler = media.slice(media.indexOf("runGeminiPromptAssist"),
    media.indexOf("handleArtworkReady"));
  assert.doesNotMatch(handler, /kind: "(?:image|tts)"/);
  assert.doesNotMatch(media, /Gemini API key/);
});

test("receipt plan options get Use-in-editor via the advice handoff", () => {
  assert.match(receipt, /rememberAgentAdvice\(sessionStorage/);
  assert.match(receipt, /Use in editor/);
  assert.match(receipt, /title_options/);
  assert.match(receipt, /summary_options/);
  assert.match(receipt, /nothing changes\s+until you apply and save/);
});

test("plan without a campaign gets a goal launch link, not a dead end", () => {
  assert.match(receipt, /Launch this goal in the campaign editor/);
  assert.match(receipt, /to="\/create\?manual=1"/);
});

test("video job list reads the owner-scoped RPC with honest states", () => {
  assert.match(video, /rpc\("ifund_my_video_jobs"\)/);
  assert.match(video, /Your video jobs/);
  assert.match(video, /Cancel this queued video/);
  assert.match(video, /\/cancel`, token, "POST"/);
  assert.match(video, /Use this prompt again/);
});
