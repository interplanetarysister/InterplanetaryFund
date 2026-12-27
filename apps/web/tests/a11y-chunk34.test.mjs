import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 34: tabindex / focus-order audit.
//
// Trace of the 254 .jsx files in apps/web/src:
// - 38 tabIndex attributes, ZERO positive values (no focus-order
//   hijacking). Breakdown: 16 literal {-1}, 7 literal {0}, 13 roving
//   tab expressions ({selected ? 0 : -1}), and 2 conditional -1
//   (AgentSidePanel's compact dialog, Button's disabled asChild).
//   Lowercase tabindex appears only in SkipLink's setAttribute("-1")
//   fallback and in two dialog focus-trap selectors.
// - The 16 literal -1 targets are all programmatic-focus-only or
//   decorative: 3 main-content skip targets (Layout/Home/404),
//   6 CampaignDetail anchor sections (hash navigation focuses them),
//   CreateCampaign's step heading (focused on step change),
//   CampaignLocationFields' fieldset (focusFraming target),
//   Discover's compare status <p> (focused when the limit notice
//   appears), and 4 aria-hidden decorative <video> thumbnails
//   (CampaignCard, CampaignPickerRow, Blogs, MediaLibraryLink) that
//   must not add a dead keyboard stop. None removes a needed stop:
//   every interactive element keeps its native tab order.
// - The 7 literal 0 stops are all labelled, purposeful regions or
//   controls: ScrollableNav (nav landmark, scroll keys),
//   WorkflowRegistry + AdminBuilderPanel (scrollable regions),
//   CampaignGlobe + USCampaignMap SVG pins (role="button", Enter/
//   Space handlers), AnalyticsCenter's tabpanel (APG pattern), and
//   OrbitShorts' carousel section (arrow-key navigation).
// - All 13 roving-tabindex tablists have arrow-key handling: 12 use
//   the shared handleTablistKeyDown (ArrowRight/Left/Home/End,
//   automatic activation, focus follows selection); AnalyticsCenter
//   has an equivalent local nextTabIndex. QuickActions' menu is the
//   only menu pattern: focus to first item on open, ArrowUp/Down
//   cycle, Escape/Tab close, focus returns to the trigger.
// - Exactly 1 autoFocus: WhatIfStart's prompt textarea, the sole
//   primary input of that prompt-first page. No other page steals
//   focus on load; CreateCampaign focuses its step heading on step
//   change (including first mount of the wizard), which is the
//   intended wizard orientation, not a load-time theft elsewhere.
// - 29 .focus() calls, all in audited patterns: dialog open/trap/
//   close-return (AgentSidePanel, PremiumOpportunity,
//   CampaignLaunchSuccess, Layout mobile drawer), menu open/close
//   (QuickActions), skip link, tab selection (AnalyticsCenter +
//   shared helper), hash/anchor sections (CampaignDetail), wizard
//   step/field focus (CreateCampaign, CampaignWorkspace,
//   PrepublicationGate, MediaStudio framing), compare-limit status
//   (Discover), and clipboard-fallback select (CampaignShare-
//   Connections). Route changes scroll to top via ScrollToTop and
//   set the document title via RouteTitle; focus is not forcibly
//   moved on navigation (skip link remains the first stop).
// One real defect was fixed in this chunk: AdminBuilderPanel's
// scrollable conversation <div tabIndex={0} aria-label="Builder
// conversation"> had no role, so the label was not exposed and the
// keyboard stop announced as an unnamed generic. It now carries
// role="region", matching WorkflowRegistry's scrollable region.

function scan() {
  const texts = new Map();
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".jsx")) {
        texts.set(`${prefix}${entry.name}`, readFileSync(url, "utf8"));
      }
    }
  };
  walk(srcRoot, "");
  return texts;
}

const tabIndexesOf = (texts) => {
  const found = [];
  for (const [file, text] of texts) {
    for (const match of text.matchAll(/tabIndex\s*=\s*(\{[^}]*\}|"[^"]*")/g)) {
      found.push({ file, value: match[1] });
    }
  }
  return found;
};

// Defect predicate, self-checked below so the pins cannot pass
// vacuously: a positive tabindex is always a defect.
const positiveOf = (entries) =>
  entries.filter(({ value }) => /^\{\s*[1-9]\d*\s*\}$/.test(value) || /^"[1-9]\d*"$/.test(value));

test("scanner self-check: synthetic positive tabindex is caught", () => {
  assert.deepEqual(
    positiveOf([{ value: "{2}" }, { value: "{0}" }, { value: "{-1}" }, { value: '"3"' }]),
    [{ value: "{2}" }, { value: '"3"' }],
  );
  assert.deepEqual(positiveOf([{ value: "{0}" }, { value: "{tab === id ? 0 : -1}" }]), []);
});

test("tabindex inventory pinned: 41 attributes, zero positive, audited breakdown", () => {
  const texts = scan();
  assert.equal(texts.size, 269); // +FeeCoverSlider 2026-12-20, +EclipseGeminiCard 2026-12-20
  const entries = tabIndexesOf(texts);
  assert.equal(entries.length, 41); // +campaign-timeline/supporters anchors 2026-12-19
  assert.deepEqual(positiveOf(entries), []);
  const byValue = {};
  for (const { value } of entries) byValue[value] = (byValue[value] || 0) + 1;
  assert.deepEqual(byValue, {
    "{-1}": 19,
    "{0}": 7,
    "{tab === item.id ? 0 : -1}": 8,
    "{mode===item.id?0:-1}": 1,
    "{tab===id?0:-1}": 2,
    "{tab === id ? 0 : -1}": 1,
    "{view===id ? 0 : -1}": 1,
    "{compact ? -1 : undefined}": 1,
    "{interactionDisabled ? -1 : tabIndex}": 1,
  });
  // Lowercase tabindex: only SkipLink's -1 fallback + trap selectors.
  const lower = [];
  for (const [file, text] of texts) {
    for (const match of text.matchAll(/tabindex/g)) lower.push(file);
  }
  assert.deepEqual(lower.sort(), [
    // +2 Layout drawer focus-trap selector strings (PR #598)
    "components/Layout.jsx",
    "components/Layout.jsx",
    "components/SkipLink.jsx",
    "components/SkipLink.jsx",
    "components/agents/AgentSidePanel.jsx",
    "components/agents/AgentSidePanel.jsx",
    "components/subscriptions/PremiumOpportunity.jsx",
    "components/subscriptions/PremiumOpportunity.jsx",
  ]);
  assert.match(src("components/SkipLink.jsx"), /target\.setAttribute\("tabindex", "-1"\)/);
});

test("literal -1 targets are programmatic-only or decorative, none a needed stop", () => {
  const texts = scan();
  const files = tabIndexesOf(texts)
    .filter(({ value }) => value === "{-1}")
    .map(({ file }) => file)
    .sort();
  assert.deepEqual(files, [
    "components/Layout.jsx",
    "components/atlas/CampaignLocationFields.jsx",
    "components/campaigns/CampaignPickerRow.jsx",
    "components/campaigns/CampaignVisual.jsx",
    "components/media/MediaLibraryLink.jsx",
    "lib/PageNotFound.jsx",
    "pages/Blogs.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx",
    "pages/CampaignDetail.jsx", // campaign-timeline anchor 2026-12-19
    "pages/CampaignDetail.jsx", // campaign-supporters anchor 2026-12-19
    "pages/CreateCampaign.jsx",
    "pages/Discover.jsx",
    "pages/Home.jsx",
  ]);
  // Decorative videos: aria-hidden and not controls.
  for (const file of [
    "components/campaigns/CampaignPickerRow.jsx",
    "components/campaigns/CampaignVisual.jsx",
    "components/media/MediaLibraryLink.jsx",
    "pages/Blogs.jsx",
  ]) {
    assert.match(texts.get(file), /<video[^>]*aria-hidden="true"[^>]*tabIndex=\{-1\}/s, file);
    assert.doesNotMatch(texts.get(file).match(/<video[^>]*aria-hidden="true"[^>]*>/s)?.[0] || "", /\bcontrols\b/, file);
  }
  // Skip targets and anchor sections keep their ids for focus calls.
  assert.match(src("components/Layout.jsx"), /<div id="main-content" tabIndex=\{-1\}/);
  assert.match(src("pages/Home.jsx"), /<main id="main-content" tabIndex=\{-1\}/);
  assert.match(src("pages/CreateCampaign.jsx"), /<h1 ref=\{headingRef\} tabIndex=\{-1\}/);
  assert.match(src("pages/Discover.jsx"), /<p ref=\{compareStatusRef\} tabIndex=\{-1\} role="status"/);
  // Conditional -1s: compact dialog only; disabled asChild button only.
  assert.match(src("components/agents/AgentSidePanel.jsx"), /role=\{compact \? "dialog" : undefined\} aria-modal=\{compact \? "true" : undefined\} tabIndex=\{compact \? -1 : undefined\}/);
  assert.match(src("components/ui/button.jsx"), /tabIndex=\{interactionDisabled \? -1 : tabIndex\}/);
  assert.match(src("components/ui/button.jsx"), /aria-disabled=\{interactionDisabled \|\| undefined\}/);
});

test("literal 0 stops are labelled regions or keyboard-operable controls", () => {
  const texts = scan();
  const files = tabIndexesOf(texts)
    .filter(({ value }) => value === "{0}")
    .map(({ file }) => file)
    .sort();
  assert.deepEqual(files, [
    "components/ScrollableNav.jsx",
    "components/agents/AdminBuilderPanel.jsx",
    "components/agents/WorkflowRegistry.jsx",
    "components/atlas/CampaignGlobe.jsx",
    "components/atlas/USCampaignMap.jsx",
    "pages/AnalyticsCenter.jsx",
    "pages/OrbitShorts.jsx",
  ]);
  assert.match(src("components/ScrollableNav.jsx"), /<nav aria-label="Main navigation" tabIndex=\{0\}/);
  assert.match(src("components/agents/WorkflowRegistry.jsx"), /role="region" aria-label="Workflow details" tabIndex=\{0\}/);
  // Chunk 34 fix: the builder conversation stop exposes its label.
  assert.match(src("components/agents/AdminBuilderPanel.jsx"), /<div ref=\{scrollRef\} onScroll=\{onScroll\} tabIndex=\{0\}\s+role="region"\s+aria-label="Builder conversation"/);
  // SVG pins are buttons with Enter/Space activation.
  for (const file of ["components/atlas/CampaignGlobe.jsx", "components/atlas/USCampaignMap.jsx"]) {
    assert.match(texts.get(file), /role="button"[^>]*tabIndex=\{0\}|tabIndex=\{0\} role="button"/, file);
    assert.match(texts.get(file), /e\.key\s*===\s*"Enter"\s*\|\|\s*e\.key\s*===\s*" "/, file);
  }
  assert.match(src("pages/AnalyticsCenter.jsx"), /<section id="analytics-panel" role="tabpanel" tabIndex=\{0\}/);
  assert.match(src("pages/OrbitShorts.jsx"), /<section aria-label="Swipeable video shorts" aria-roledescription="video carousel" tabIndex=\{0\}/);
  assert.match(src("pages/OrbitShorts.jsx"), /event\.key === "ArrowDown" \|\| event\.key === "ArrowRight"/);
});

test("every roving-tabindex tablist has arrow-key handling with focus following", () => {
  const texts = scan();
  const roving = tabIndexesOf(texts)
    .filter(({ value }) => value.includes("? 0 : -1") || value.includes("?0:-1"))
    .map(({ file }) => file)
    .sort();
  assert.equal(roving.length, 13);
  for (const file of roving) {
    if (file === "pages/AnalyticsCenter.jsx") {
      assert.match(texts.get(file), /function nextTabIndex\(index, key, count\)/);
      assert.match(texts.get(file), /tabRefs\.current\[next\]\?\.focus\(\)/);
    } else {
      assert.match(texts.get(file), /import \{ handleTablistKeyDown \} from "@\/lib\/tablistKeyboard\.mjs";/, file);
      assert.match(texts.get(file), /onKeyDown=\{.*handleTablistKeyDown/, file);
    }
    assert.match(texts.get(file), /role="tablist"/, file);
    assert.match(texts.get(file), /role="tab"/, file);
  }
  const helper = src("lib/tablistKeyboard.mjs");
  for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"]) {
    assert.ok(helper.includes(`case "${key}"`), key);
  }
  assert.match(helper, /target\.focus\(\);/);
  // The one menu pattern cycles with arrows and returns focus.
  const menu = src("components/QuickActions.jsx");
  assert.match(menu, /event\.key==="ArrowDown"\|\|event\.key==="ArrowUp"/);
  assert.match(menu, /const closeAndReturnFocus=\(\)=>\{setOpen\(false\);triggerRef\.current\?\.focus\(\);\};/);
});

test("autoFocus pinned to the single prompt-first input; focus() calls audited", () => {
  const texts = scan();
  const auto = [];
  let focusCalls = 0;
  for (const [file, text] of texts) {
    for (const match of text.matchAll(/autoFocus/g)) auto.push(file);
    focusCalls += [...text.matchAll(/\.focus\(/g)].length;
  }
  assert.deepEqual(auto, ["pages/WhatIfStart.jsx"]);
  assert.match(src("pages/WhatIfStart.jsx"), /<textarea id="what-if-prompt" autoFocus/);
  assert.equal(focusCalls, 31); // +command-search ⌘K focus Phase 1
  // Dialogs trap Tab and return focus to the trigger on close.
  for (const file of [
    "components/agents/AgentSidePanel.jsx",
    "components/subscriptions/PremiumOpportunity.jsx",
    "components/campaigns/CampaignLaunchSuccess.jsx",
    "components/Layout.jsx",
  ]) {
    assert.match(texts.get(file), /Escape/, file);
    assert.match(texts.get(file), /previousFocus|previouslyFocused|previous = document\.activeElement/, file);
  }
  // Skip link focuses its target; route changes scroll + retitle only.
  assert.match(src("components/SkipLink.jsx"), /target\.focus\(\{ preventScroll: false \}\)/);
  assert.doesNotMatch(src("components/ScrollToTop.jsx"), /\.focus\(/);
  assert.match(src("components/ScrollToTop.jsx"), /\[pathname, hash\]/);
});
