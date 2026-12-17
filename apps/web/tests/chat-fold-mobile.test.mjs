// Chat fold + phone fit (2026-12-17): long analysis folds to a few
// words with expand; the chat box including input fits the phone
// viewport (dvh shell, scrolling log, sticky input).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldChatText, isTrainingCommand } from "../src/lib/chatFold.mjs";

const read = (relative) =>
  readFileSync(new URL("../src/" + relative, import.meta.url), "utf8");

test("short text renders whole, long analysis folds with preview", () => {
  assert.equal(foldChatText("Short answer.").folded, false);
  const long = "First sentence of the analysis. " + "More detail here. ".repeat(60);
  const folded = foldChatText(long);
  assert.equal(folded.folded, true);
  assert.ok(folded.preview.length < 300);
  assert.ok(folded.preview.endsWith("…"));
  assert.equal(folded.full, long);
});

test("training command forms are exact", () => {
  for (const ok of ["/train", "run training", " Train Agents ", "start training"])
    assert.equal(isTrainingCommand(ok), true, ok);
  for (const no of ["train", "please run training now", "/train nexus", ""])
    assert.equal(isTrainingCommand(no), false, no);
});

test("member chat fits phone: dvh shell, flex log, in-flow input, folded analysis", () => {
  const chat = read("components/agents/MemberAgentChat.jsx");
  // Definite height (not max-height) + absolutely-filled scroller:
  // the log always overflows so bottom-start/pill engage; composer
  // in flow below the log, never sticky over it (round 2, 2026-12-17).
  assert.match(chat, /h-\[calc\(100dvh-9rem\)\]/);
  assert.doesNotMatch(chat, /max-h-\[calc\(100dvh-9rem\)\]/);
  assert.match(chat, /flex-col/);
  assert.match(chat, /relative min-h-40 flex-1/);
  assert.match(chat, /absolute inset-0[^"]*overflow-y-auto/);
  assert.doesNotMatch(chat, /sticky bottom-0/);
  assert.match(chat, /rows=\{2\}/);
  assert.match(chat, /<FoldedText text=\{message\.text\}\/>/);
  assert.match(chat, /Analysis basis/);
  assert.doesNotMatch(chat, /max-h-\[32rem\]/);
});

test("admin room: training button/command, folded analysis, phone fit", () => {
  const room = read("components/agents/AgentOperationsRoom.jsx");
  assert.match(room, /Run agent training/);
  assert.match(room, /isTrainingCommand\(message\)/);
  assert.match(room, /\/api\/admin\/agents\/training\/run/);
  assert.match(room, /ifund_current_user_is_verified_super_admin/);
  assert.match(room, /Read full analysis/);
  assert.match(room, /h-\[calc\(100dvh-8rem\)\]/);
  assert.doesNotMatch(room, /max-h-\[calc\(100dvh-8rem\)\]/);
  assert.match(room, /absolute inset-0[^"]*overflow-y-auto/);
  assert.doesNotMatch(room, /sticky bottom-0/);
  assert.doesNotMatch(room, /max-h-\[500px\]/);
});
