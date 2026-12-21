// ZENITH saved-work receipt (2026-12-16): "Open saved work" must land on
// the exact saved draft (/agents?saved=<id>#saved-work), not the generic
// specialist workspace. The Agents page opens shared team history for a
// valid saved id, highlights that entry, and signed-out visitors get a
// sign-in prompt that returns to the same saved entry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("agents page opens shared history at the saved entry", () => {
  const page = read("../src/pages/AgentsTeam.jsx");
  assert.match(page, /params\.get\("saved"\)/);
  assert.match(page, /savedWorkId/);
  assert.match(page, /id="saved-work" open=\{Boolean\(savedWorkId\)\}/);
  assert.match(page, /<TeamConversationHistory highlightId=\{savedWorkId\} \/>/);
  assert.match(page, /Sign in to open saved work/);
  assert.match(page, /returnTo=\$\{encodeURIComponent\(`\/agents\?saved=/);
});

test("team history highlights and scrolls to the saved entry", () => {
  const history = read("../src/components/agents/TeamConversationHistory.jsx");
  assert.match(history, /highlightId=null/);
  assert.match(history, /item\.id===highlightId\|\|item\.event_key===highlightId/);
  assert.match(history, /scrollIntoView\(\{block:"center"\}\)/);
  assert.match(history, /Your saved work/);
  assert.match(history, /load older conversations to reach it/);
});

test("client receipt allowlist accepts only direct saved-work shapes", () => {
  const client = read("../src/lib/agentQuestions.js");
  assert.match(client, /\\\/agents\\\?saved=\[0-9a-f\]\{8\}/);
  assert.match(client, /\\\/communications\\\?campaign=\[A-Za-z0-9-\]\+/);
});
