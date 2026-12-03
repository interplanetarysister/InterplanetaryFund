import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const story = readFileSync(new URL("../src/pages/StoryAgent.jsx", import.meta.url), "utf8");

// Regression for the 2026-12-02 live check (deployment 1190f8f8, signed in,
// Agents page, Strategy workspace, STORY selected): every option of the
// UPPER "Campaign (optional)" selector was reported DISABLED in the page's
// accessibility tree, even though the displayed value was correct and the
// selector visibly worked once loading finished.
//
// Root cause: the form renders as soon as `eligible === true`, which is set
// when workspace access resolves — BEFORE the campaigns/drafts fetch
// settles — while the select carried `disabled={busy || loading}`. A native
// <select> that is disabled reports ALL of its <option> children as
// disabled in the accessibility tree (option disabledness is computed from
// the select), so for the whole initial-load window — and on every
// remount, e.g. when the workspace campaign changes and AgentsTeam
// remounts StoryAgent via key={selection.campaignId || "account"} — the
// a11y tree showed every campaign option disabled.
//
// The select must therefore never be disabled by `loading`: the only
// legitimate inert state is `busy` (an in-flight submit), which matches
// every sibling control in the same form. The submit button keeps its
// `loading` gate, so nothing can be submitted before the data is ready.

function upperSelector() {
  const match = story.match(
    /<select\s+aria-label="Campaign \(optional\)"([\s\S]*?)<\/select>/,
  );
  assert.ok(match, "upper Campaign (optional) select not found");
  return match[0];
}

test("upper Campaign selector options are not reported disabled in the a11y tree", () => {
  const select = upperSelector();
  // No option inside the upper selector may carry disabled/aria-disabled.
  assert.doesNotMatch(select, /<option[^>]*\bdisabled\b/);
  assert.doesNotMatch(select, /<option[^>]*\baria-disabled=/);
  // The select itself must not be disabled by `loading`: a disabled
  // <select> makes every option report disabled in the accessibility tree.
  const openingTag = select.slice(0, select.indexOf(">") + 1);
  assert.doesNotMatch(openingTag, /disabled=\{[^}]*\bloading\b[^}]*\}/);
});

test("upper Campaign selector is still inert while a submit is in flight", () => {
  const select = upperSelector();
  const openingTag = select.slice(0, select.indexOf(">") + 1);
  assert.match(openingTag, /disabled=\{busy\}/);
});

test("upper Campaign selector still displays and changes the selected campaign", () => {
  const select = upperSelector();
  assert.match(select, /value=\{campaignId\}/);
  assert.match(select, /onChange=\{\(e\) => setCampaignId\(e\.target\.value\)\}/);
  assert.match(select, /<option value="">Start a new campaign idea<\/option>/);
  assert.match(select, /\{campaigns\.map\(\(c\) => \(/);
  assert.match(select, /<option key=\{c\.id\} value=\{c\.id\}>/);
});

test("submit still waits for the workspace data to load", () => {
  // The loading gate moves to the submit button only: nothing can be
  // submitted before campaigns/drafts are ready, without disabling the
  // selector (and its options in the a11y tree) in the meantime.
  assert.match(story, /disabled=\{busy \|\| loading \|\| details\.trim\(\)\.length < 12\}/);
});
