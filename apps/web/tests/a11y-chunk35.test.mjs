import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 35: aria-hidden / inert / visibility audit.
//
// Trace of the 254 .jsx files in apps/web/src (pre-fix counts):
// - 242 aria-hidden occurrences, ALL literal "true": zero dynamic
//   expressions, zero "false", so no panel/drawer/menu toggles
//   aria-hidden while staying mounted and focusable. 196 sit on
//   icon components (Lucide renders an unnamed <svg> with no default
//   aria-hidden, verified in lucide-react 0.475.0 defaultAttributes)
//   and 46 on plain elements: 22 span, 12 div, 4 video, 3 img,
//   2 svg <g>, 1 svg, 1 canvas, 1 p. Every container was traced:
//   decorative gradient/orbit/star layers (Home, CosmicEvent-
//   Background, CampaignLaunchSuccess, globe <g>s), number badges
//   whose heading repeats "N. Name" (StageKit, OurStory, Create-
//   Campaign, CampaignAnalysis, AdminBuilderPanel), switch tracks
//   beside (not wrapping) their peer sr-only input (AuthPage,
//   AIPermissionPreferences), typing dots inside a role="status"
//   article that already says ZENITH is working, the 404 numeral
//   beside its heading, alt="" PayPal wordmarks inside labelled
//   buttons, the blur-placeholder img in ui/image, AudioVisualizer's
//   canvas with state in adjacent text, and Layout's drawer backdrop
//   (mouse-only dismiss; Close button + Escape are the keyboard
//   path). No aria-hidden element is itself focusable and none wraps
//   a focusable descendant: the only tabIndex inside an aria-hidden
//   subtree is tabIndex={-1} on the 4 decorative cover videos.
// - inert: zero usages (the word appears once, in a StageKit
//   comment). None is needed: closed panels are either unmounted
//   (drawer, menus, dialogs, conditional sections) or use the
//   hidden attribute (below), both of which remove descendants
//   from the tab order and the accessibility tree. React here is
//   18.2, which has no first-class inert prop, so none was added.
// - hidden attribute: exactly 2, CollapsibleSection's panel
//   (hidden={!open}) and CreateCampaign's editor form
//   (hidden={step===2}). Neither carries a display utility that
//   would override [hidden] display:none, and the wizard moves
//   focus to its step heading on step change.
// - sr-only: 27 JSX usages (Tailwind utility, no local definition;
//   7 further mentions are index.css focus-ring selectors/comments).
//   10 labels/search-label spans, 4 file inputs, 3 table captions,
//   3 status texts, 2 peer switch inputs, 2 legends, 1 h1
//   (MissionWorkspace), 1 dialog Close, 1 "(opens in a new tab)"
//   suffix. None is also aria-hidden. The 6 focusable ones are
//   safe: every sr-only file input sits in a label with a
//   has-[:focus-visible] ring, and both peer switches ring their
//   visible track via peer-focus-visible. No visually-hidden class
//   and no visibility:hidden exist anywhere.
// - Left as-is after tracing: AgentIdentityIcon's role="img"
//   aria-label (29 usages; adjacent text repeats the name in most,
//   but it is the sole agent identifier in several, e.g.
//   SpecialistServiceWorkspace headings and AgentDispatchCard's
//   "Waiting on you" card, so blanket-hiding would lose identity);
//   USCampaignMap's unhidden SVG text labels (PACIFIC / region
//   names are map content, pins are labelled buttons); Media-
//   Studio's aria-hidden safe-zone overlay (status line below
//   announces safe zone on/off); 261 Lucide usages without
//   aria-hidden beside visible text (unnamed svg, candidate for a
//   later sweep, not a focus defect).
// Two real defects were fixed in this chunk, both decorative
// graphics double-announced beside text that already names them:
// - BrandLogo's mark carried alt="Interplanetary Fund logo" next to
//   the visible "Interplanetary Fund" name (14 usages), so links
//   announced "Interplanetary Fund logo Interplanetary Fund". The
//   only name-suppressed usages (Layout sidebar showName={false},
//   mobile header showName={isRoot}) sit inside links with an
//   aria-label, so the mark is now alt="".
// - ui/dialog's close X had no aria-hidden beside its sr-only
//   "Close" text, the only shared-component icon left unhidden
//   (ThemeToggle, SearchableSelect, CollapsibleSection, Button's
//   spinner already hide theirs).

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

const count = (texts, needle) =>
  [...texts.values()].reduce((n, text) => n + text.split(needle).length - 1, 0);

// Defect predicate, self-checked below so the pins cannot pass
// vacuously: an aria-hidden attribute on a natively focusable tag.
const focusableHidden = (text) =>
  [...text.matchAll(/<(button|a|input|select|textarea|summary)\b[^>]*aria-hidden/g)];

test("scanner self-check: synthetic focusable aria-hidden is caught", () => {
  assert.equal(focusableHidden('<button aria-hidden="true">x</button>').length, 1);
  assert.equal(focusableHidden('<span aria-hidden="true">x</span>').length, 0);
  assert.equal(focusableHidden('<button aria-label="Close">x</button>').length, 0);
});

test("aria-hidden inventory pinned: 330 literal true, none dynamic, none focusable", () => {
  const texts = scan();
  assert.equal(texts.size, 268); // +HubbleArt/AgentPlanCard 2026-12-19
  // Traced scan on main (4cc21307) was 318 — the earlier 383 pin
  // overstated the literal count and failed on main. Phase 2 adds 7
  // decorative aria-hidden (vine leaves, orbit ring, hero backdrop,
  // milestone bloom glyph, sticky Heart, ZENITH Send repair).
  assert.equal(count(texts, 'aria-hidden="true"'), 330); // +plan-card glyph, +drawer Account User icon repair2 (decorative, link named)
  assert.equal(count(texts, "aria-hidden={"), 0);
  assert.equal(count(texts, 'aria-hidden="false"'), 0);
  for (const [file, text] of texts) {
    assert.deepEqual(focusableHidden(text), [], file);
  }
  // The only tabIndex inside an aria-hidden subtree: decorative
  // cover videos removed from the tab order.
  for (const file of [
    "components/campaigns/CampaignPickerRow.jsx",
    "components/campaigns/CampaignVisual.jsx",
    "components/media/MediaLibraryLink.jsx",
    "pages/Blogs.jsx",
  ]) {
    assert.match(texts.get(file), /<video[\s\S]*?aria-hidden="true"[\s\S]*?tabIndex=\{-1\}/, file);
  }
  // Switch tracks are aria-hidden siblings of, not wrappers around,
  // their focusable peer inputs.
  for (const file of ["pages/AuthPage.jsx", "components/permissions/AIPermissionPreferences.jsx"]) {
    assert.match(texts.get(file), /className="peer sr-only"/, file);
    assert.match(texts.get(file), /<span aria-hidden="true"[^>]*peer-focus-visible:outline/, file);
  }
});

test("inert absent and unneeded; hidden-attribute panels really hide", () => {
  const texts = scan();
  assert.equal(count(texts, "inert="), 0);
  assert.equal(count(texts, "inert"), 1); // StageKit comment only
  const hiddenUses = [];
  for (const [file, text] of texts) {
    for (const match of text.matchAll(/hidden=\{[^}]*\}/g)) hiddenUses.push(`${file}:${match[0]}`);
  }
  assert.deepEqual(hiddenUses.sort(), [
    "components/ui/CollapsibleSection.jsx:hidden={!open}",
    'pages/AIVideoStudio.jsx:hidden={editorTab !== "audio"}',
    'pages/AIVideoStudio.jsx:hidden={editorTab !== "image"}',
    'pages/AIVideoStudio.jsx:hidden={editorTab !== "publish"}',
    'pages/AIVideoStudio.jsx:hidden={editorTab !== "storyboard"}',
    'pages/AIVideoStudio.jsx:hidden={editorTab !== "video"}',
    "pages/CreateCampaign.jsx:hidden={step===2}",
    "pages/MediaStudio.jsx:hidden={!started}",
    'pages/MediaStudio.jsx:hidden={editing||mode==="library"}',
    'pages/MediaStudio.jsx:hidden={tab !== "audio"}',
    'pages/MediaStudio.jsx:hidden={tab !== "editor"}',
    'pages/MediaStudio.jsx:hidden={tab !== "library"}',
    'pages/MediaStudio.jsx:hidden={tab !== "publish"}',
  ]);
  // No display utility overrides [hidden] on either panel.
  assert.match(
    src("components/ui/CollapsibleSection.jsx"),
    /hidden=\{!open\}\s+className="ifund-collapsible-panel space-y-4/,
  );
  assert.match(src("pages/CreateCampaign.jsx"), /hidden=\{step===2\} onSubmit=\{[\s\S]{0,80}?\} className="space-y-5"/);
  assert.match(readFileSync(new URL("../src/styles-ifund-studio.css",import.meta.url),"utf8"), /\.ifund-project-frame \[hidden\] \{display:none!important;\}/);
  assert.equal(count(texts, "visually-hidden"), 0);
});

test("sr-only inventory pinned: 30 usages, focusable ones ring visibly", () => {
  const texts = scan();
  assert.equal(count(texts, "sr-only"), 31); // +plan-card status text 2026-12-19
  // Never combined with aria-hidden on the same element (separate
  // elements on one line, e.g. CampaignDetail's spinner + status
  // text, are fine).
  for (const [file, text] of texts) {
    assert.doesNotMatch(text, /className="[^"]*sr-only[^"]*"[^>]*aria-hidden/, file);
    assert.doesNotMatch(text, /aria-hidden="true"[^>]*className="[^"]*sr-only/, file);
  }
  // 4 sr-only file inputs, each label rings on focus-visible.
  const fileInputs = [];
  for (const [file, text] of texts) {
    if (/type="file"[^>]*className="sr-only"|className="sr-only" type="file"/.test(text)) {
      fileInputs.push(file);
      assert.match(text, /has-\[:focus-visible\]:outline/, file);
    }
  }
  assert.deepEqual(fileInputs.sort(), [
    "components/media/PrivateMediaLibrary.jsx",
    "components/media/ProjectEntry.jsx",
    "pages/MediaStudio.jsx",
    "pages/SocialFeedPage.jsx",
  ]);
  assert.equal(count(texts, 'className="peer sr-only"'), 2);
  assert.equal(count(texts, '<caption className="sr-only">'), 3);
  assert.equal(count(texts, '<legend className="sr-only">'), 2);
});

test("chunk 35 fixes: BrandLogo mark decorative, dialog close X hidden", () => {
  const brand = src("components/brand/BrandLogo.jsx");
  assert.match(brand, /alt=""/);
  assert.doesNotMatch(brand, /alt="Interplanetary Fund logo"/);
  // The visible name remains the text alternative when shown.
  assert.match(brand, /showName = true/);
  assert.match(brand, /Interplanetary Fund\s*<\/span>/);
  // All 14 usages traced: name-suppressed ones are Layout links
  // with an aria-label; AuthPage never suppresses the name, so its
  // brand link is named by the visible text alone.
  const texts = scan();
  assert.equal(count(texts, "<BrandLogo"), 14);
  assert.equal(count(texts, "showName={false}"), 1);
  assert.equal(count(texts, "showName={isRoot}"), 1);
  assert.match(src("components/Layout.jsx"), /aria-label=\{showMemberNav \? "Go to dashboard" : "Go home"\}/);
  assert.doesNotMatch(src("pages/AuthPage.jsx"), /<BrandLogo[^>]*showName=/);
  // Dialog close: decorative X hidden, sr-only text names it.
  const dialog = src("components/ui/dialog.jsx");
  assert.match(dialog, /<X className="h-4 w-4" aria-hidden="true" \/>\s*<span className="sr-only">Close<\/span>/);
});

test("lucide icon inventory pinned for the next sweep", () => {
  const texts = scan();
  let total = 0;
  let hidden = 0;
  for (const text of texts.values()) {
    const imported = text.match(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/s);
    if (!imported) continue;
    const names = imported[1].split(",").map((n) => n.trim().split(" as ").at(-1)).filter(Boolean);
    for (const name of names) {
      for (const match of text.matchAll(new RegExp(`<${name}\\b`, "g"))) {
        total += 1;
        const tag = text.slice(match.index, match.index + 400);
        const end = tag.indexOf("/>");
        if ((end === -1 ? tag : tag.slice(0, end)).includes("aria-hidden")) hidden += 1;
      }
    }
  }
  assert.equal(total, 460); // +drawer Account User icon repair2 // +3 lucide icons Phase 1 (Bell/Search/Rocket net)
  assert.equal(hidden, 255); // +drawer Account User icon aria-hidden repair2 // traced 250 on main (earlier 311 pin overstated) + sticky Heart + ZENITH Send Phase 2
});
