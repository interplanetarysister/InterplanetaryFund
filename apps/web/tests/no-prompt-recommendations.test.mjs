// Owner directive 2026-12-18: no recommended/suggested options in prompt
// entry fields. Prompt fields stay fully functional; sector filters and
// Fueling Bay amount chips are not prompt recommendations and remain.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const composer = read("src/components/prompt/PromptComposer.jsx");
const home = read("src/pages/Home.jsx");
const whatIf = read("src/pages/WhatIfStart.jsx");
const chat = read("src/components/agents/MemberAgentChat.jsx");
const panel = read("src/components/agents/AgentSidePanel.jsx");

test("PromptComposer has no example/recommended options, still submits", () => {
  assert.doesNotMatch(composer, /examples|Example prompts/);
  assert.match(composer, /onSubmit\?\.\(trimmed\)/);
  assert.match(composer, /<textarea/);
});

test("Landing and What If prompts carry no recommended options", () => {
  assert.doesNotMatch(home, /examples=\{|neighborhood garden grow|community fridge|makerspace/);
  assert.doesNotMatch(whatIf, /EXAMPLES|Example ideas|Not sure where to begin/);
  assert.match(home, /PromptComposer id="home-what-if"/);
  assert.match(whatIf, /id="what-if-prompt"/);
});

test("agent chat prompts carry no example prompt options", () => {
  assert.doesNotMatch(chat, /draft my story and save it|check my budget|prepare a thank-you email/);
  assert.doesNotMatch(panel, /draft my story and save it/);
  assert.match(chat, /id="ifund-member-agent-message"/);
});
