import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

// Owner verdict 2026-12-12 (live mobile screenshots): Media Studio was a
// wall of text, premium cards cramped text into a one-word-per-line column
// beside the button, and the tab/caption buttons were bright purple.
// Mobile rule: a couple of words and the button; a subscription button
// instantly brings up a payment option; crash-test-dummy hazard colors.

test("premium card stacks full-width on mobile with short copy", () => {
  const card = read("src/components/subscriptions/PremiumOpportunity.jsx");
  assert.match(card, /flex flex-col gap-3 sm:flex-row/);
  assert.match(card, /min-h-11 w-full shrink-0[^"]*sm:w-auto/);
  assert.doesNotMatch(card, /flex flex-wrap items-center justify-between gap-3/);
  assert.match(card, /"More AI artwork\."/);
  assert.doesNotMatch(card, /Upgrade only when you want more AI assistance/);
  assert.doesNotMatch(card, /Membership prices and enrollment are confirmed by the payment provider/);
});

test("subscription button instantly opens the existing payment choices", () => {
  const card = read("src/components/subscriptions/PremiumOpportunity.jsx");
  assert.match(card, /onClick=\{\(\) => setOpen\(true\)\}/);
  assert.match(card, /role="dialog" aria-modal="true"/);
  // Same checkout component as the Subscriptions page — not a second flow.
  assert.match(card, /import PremiumBillingChoices from "\.\/PremiumBillingChoices"/);
  assert.match(card, /<PremiumBillingChoices plan=\{basicMonthly\}/);
  assert.match(card, /\/api\/payments\/subscriptions\/plans/);
  assert.match(card, /\/api\/payments\/subscriptions\/start/);
  // Full catalog remains one tap away.
  assert.match(card, /to="\/subscriptions\?tab=premium"/);
});

test("studio descriptions are a couple of words, disclosures kept short or collapsible", () => {
  const studio = read("src/pages/MediaStudio.jsx");
  assert.match(studio, /Images, video, audio — one studio./);
  assert.doesNotMatch(studio, /Nothing here invents an audience result/);
  const image = read("src/pages/AIImageStudio.jsx");
  assert.match(image, /AI artwork for your campaign\. Nothing publishes automatically\./);
  assert.match(image, /Printed exactly as approved — you review first\./);
  // Required disclosures survive: exact-caption detail behind a disclosure,
  // illustrative-only warning still visible.
  assert.match(image, /<summary[^>]*>How wording works<\/summary>/);
  assert.match(image, /Illustrative only — never pass AI scenes off as real/);
  const video = read("src/pages/AIVideoStudio.jsx");
  assert.match(video, /Short campaign video, prepared for you by the automated concierge\. Queued — lands in your private library\./);
  assert.doesNotMatch(video, /executive concierge — an outside agent, not an instant on-site model —\s*\n?\s*prepares it by hand/);
  assert.match(video, /Illustrative scenes only — never pass AI people off as real/);
});

test("tab and caption buttons use crash-test hazard yellow/black, not purple", () => {
  const studio = read("src/pages/MediaStudio.jsx");
  assert.doesNotMatch(studio, /TAB_ACCENTS|ifund-accent-\$\{/);
  assert.match(studio, /ifund-studio-tab/);
  assert.match(studio, /aria-selected=\{tab === item\.id\}/);
  const css = read("src/styles-ifund-studio.css");
  const tabBlock = css.slice(css.indexOf(".ifund-studio-tab {"), css.indexOf("/* Generated-video sound"));
  assert.match(tabBlock, /repeating-linear-gradient\(-45deg, #facc15 0 10px, #0b0f1e 10px 20px\)/);
  assert.match(tabBlock, /\[aria-selected="true"\] \{\s*\n\s*background: #facc15;\s*\n\s*color: #0b0f1e;/);
  assert.doesNotMatch(tabBlock, /#8b5cf6|#d946ef|violet|fuchsia/);
  const image = read("src/pages/AIImageStudio.jsx");
  assert.match(image, /border-black bg-yellow-400[^"]*text-black/);
});
