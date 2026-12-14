import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const trail = readFileSync(
  new URL("../src/components/agents/AgentConsultationTrail.jsx", import.meta.url),
  "utf8",
);

// Owner directive 2026-12-13: user-facing agent replies are an absolute
// maximum of 2 visible paragraphs. The server clamps the answer text to 2,
// so the specialist/team-help box must not add visible paragraphs on top:
// it renders collapsed behind a one-line toggle, detail on demand.
test("specialist consultation box is collapsed by default", () => {
  assert.match(trail, /<details[\s>]/);
  assert.doesNotMatch(trail, /<details[^>]*\bopen\b/);
  assert.match(trail, /<summary[\s>]/);
  // The toggle is a single line naming the team help, not prose paragraphs.
  assert.match(trail, /How the team helped/);
  // Specialist summaries live inside the collapsed detail, after the toggle.
  const summaryAt = trail.indexOf("<summary");
  const detailAt = trail.indexOf("call.summary");
  assert.ok(summaryAt >= 0 && detailAt > summaryAt,
    "consultation summaries must render inside the collapsed box");
  // Only backend-confirmed consultations render at all.
  assert.match(trail, /call\.status!=="completed"/);
  assert.match(trail, /call\.kind!=="advisory_analysis"/);
});
