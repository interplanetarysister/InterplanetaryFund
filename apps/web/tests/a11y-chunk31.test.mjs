import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 31: clickable non-interactive elements audit.
//
// Trace of all 657 JSX elements carrying a pointer/click handler
// (onClick/onMouseDown/onMouseUp/onDoubleClick/onTouchStart/
// onPointerDown) across apps/web/src:
// - 648 are native/component interactive: 629 <button>, 9 <Link>,
//   4 <a>, 1 <NavLink>, 1 <Button>, and 4 <ChatNewMessagePill>
//   (renders a real <button type="button">).
// - Only 9 handlers sit on non-interactive elements, and none is a
//   keyboard-inaccessible sole action:
//   * Already correct (4): the two SVG map pins (<g role="button"
//     tabIndex={0}> + Enter/Space), ScrollableNav <nav tabIndex={0}>
//     (drag-scroll plus Home/End/Page keys), OrbitShorts <section
//     tabIndex={0}> (touch swipe plus arrow keys and Previous/Next
//     buttons).
//   * Redundant enhancement (5): Layout drawer backdrop and
//     PremiumOpportunity backdrop (dismiss-on-backdrop; both have a
//     real Close button and Escape), the Premium dialog's
//     stopPropagation-only click, SearchableSelect's role="option"
//     <li> (combobox input owns arrows/Enter via
//     aria-activedescendant), and CampaignGlobe's drag-to-rotate
//     <svg> (Rotate west/east buttons do the same).
// - cursor-pointer appears on 100 opening tags: 84 <summary>,
//   13 <label> (every one wraps its radio/checkbox/file input, so
//   the input stays the keyboard target), 2 <Link>, and the
//   SearchableSelect <li> above. No cursor-pointer div/span/img/p.
// - Spread props checked: chat scrollProps (scroll-intent only, no
//   action), postsPanelProps (tabpanel semantics), Badge/Image
//   spreads (no caller passes onClick).
// No defect was found, so this chunk pins the invariant below
// (self-checked against a synthetic defect so the pin cannot pass
// vacuously). Any new non-interactive handler must be classified
// here with its keyboard alternative, or converted to a button/link.

const HANDLERS = /\b(onClick|onMouseDown|onMouseUp|onDoubleClick|onTouchStart|onPointerDown)\s*=/;
const NON_INTERACTIVE = new Set([
  "div", "span", "li", "img", "p", "section", "article", "header",
  "footer", "td", "tr", "label", "ul", "ol", "main", "aside", "nav",
  "figure", "figcaption", "g", "path", "circle", "rect", "svg",
  "h1", "h2", "h3", "h4", "h5", "h6",
]);

// The 9 audited non-interactive handler sites, with the reason each
// is keyboard-safe. Keyed file:line:tag like chunk 30's exceptions.
const AUDITED = new Map([
  ["components/Layout.jsx:310:div", "aria-hidden drawer backdrop; Close button + Escape"],
  ["components/ScrollableNav.jsx:52:nav", "tabIndex=0 + Home/End/Page keys; pointer is drag-scroll"],
  ["components/atlas/CampaignGlobe.jsx:106:svg", "drag-rotate; Rotate west/east buttons"],
  ["components/atlas/CampaignGlobe.jsx:125:g", "role=button tabIndex=0 Enter/Space"],
  ["components/atlas/USCampaignMap.jsx:45:g", "role=button tabIndex=0 Enter/Space"],
  ["components/subscriptions/PremiumOpportunity.jsx:140:div", "role=presentation backdrop; Close button + Escape"],
  ["components/subscriptions/PremiumOpportunity.jsx:142:div", "stopPropagation only, no action"],
  ["components/ui/SearchableSelect.jsx:52:li", "role=option; combobox input arrows/Enter"],
  ["pages/OrbitShorts.jsx:110:section", "tabIndex=0 arrow keys + Previous/Next buttons"],
]);

function openingTagEnd(text, start) {
  let depth = 0;
  let quote = null;
  for (let j = start; j < text.length; j += 1) {
    const c = text[j];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0) return j;
  }
  return -1;
}

function scan() {
  const handlerSites = [];
  const cursorSites = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".jsx")) {
        const text = readFileSync(url, "utf8");
        const file = `${prefix}${entry.name}`;
        for (const match of text.matchAll(/<([A-Za-z][\w.]*)(?=[\s>/])/g)) {
          const end = openingTagEnd(text, match.index);
          if (end < 0) continue;
          const openTag = text.slice(match.index, end + 1);
          const site = {
            file,
            line: text.slice(0, match.index).split("\n").length,
            tag: match[1],
            openTag,
          };
          if (HANDLERS.test(openTag)) handlerSites.push(site);
          if (openTag.includes("cursor-pointer")) cursorSites.push(site);
        }
      }
    }
  };
  walk(srcRoot, "");
  return { handlerSites, cursorSites };
}

// A non-interactive handler is a defect unless it is one of the
// audited sites above (each verified to have a keyboard path).
const isDefect = (site) =>
  NON_INTERACTIVE.has(site.tag) &&
  !AUDITED.has(`${site.file}:${site.line}:${site.tag}`);

test("scanner self-check: synthetic clickable div is a defect, audited pin is not", () => {
  assert.equal(isDefect({ file: "pages/X.jsx", line: 1, tag: "div" }), true);
  assert.equal(isDefect({ file: "pages/X.jsx", line: 1, tag: "span" }), true);
  assert.equal(isDefect({ file: "pages/X.jsx", line: 1, tag: "button" }), false);
  assert.equal(
    isDefect({ file: "components/atlas/USCampaignMap.jsx", line: 45, tag: "g" }),
    false,
  );
});

test("every pointer handler is native-interactive or an audited exception (675 traced, 9 non-interactive)", () => {
  const { handlerSites } = scan();
  assert.equal(handlerSites.length, 677); // +6 mail drift, +2 visual redesign, +1 drawer Account Link onClick repair2, +1 StepLinkCard hash-scroll onClick (native Link, drawer repair)
  const byTag = {};
  for (const site of handlerSites) byTag[site.tag] = (byTag[site.tag] || 0) + 1;
  assert.deepEqual(byTag, {
    // +1 ZENITH pill button Phase 1
    button: 647, Link: 11, div: 3, NavLink: 1, nav: 1, a: 4, // Link +1 StepLinkCard hash-scroll
    ChatNewMessagePill: 4, svg: 1, g: 2, Button: 1, li: 1, section: 1,
  });
  const nonInteractive = handlerSites.filter((s) => NON_INTERACTIVE.has(s.tag));
  assert.equal(nonInteractive.length, 9);
  for (const site of nonInteractive) {
    assert.ok(
      AUDITED.has(`${site.file}:${site.line}:${site.tag}`),
      `unaudited clickable <${site.tag}> at ${site.file}:${site.line} — ` +
        "convert to <button>/<Link> or add role+tabIndex+Enter/Space, " +
        "or classify it in AUDITED with its keyboard alternative",
    );
  }
  assert.deepEqual(handlerSites.filter(isDefect), []);
  // ChatNewMessagePill's onClick lands on a real button.
  assert.match(src("components/chat/ChatNewMessagePill.jsx"), /<button\s+type="button"\s+onClick=\{onClick\}/);
});

test("audited exceptions keep their keyboard alternatives", () => {
  const layout = src("components/Layout.jsx");
  assert.match(layout, /ifund-drawer-backdrop[^>]*onClick=\{\(\) => setOpen\(false\)\} aria-hidden="true"/);
  assert.match(layout, /aria-label="Close navigation"/);
  assert.match(layout, /if \(e\.key === "Escape"\) \{ setOpen\(false\)/);

  const premium = src("components/subscriptions/PremiumOpportunity.jsx");
  assert.match(premium, /role="presentation" onClick=\{onClose\}/);
  assert.match(premium, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(premium, /aria-label="Close payment options"/);
  assert.match(premium, /if \(event\.key === "Escape"\)/);

  const select = src("components/ui/SearchableSelect.jsx");
  assert.match(select, /role="combobox"[^>]*aria-activedescendant=/);
  assert.match(select, /event\.key === "Enter" && open && visible\[active\][\s\S]{0,80}choose\(visible\[active\]\)/);
  assert.match(select, /<li[^>]*role="option"[\s\S]{0,200}onMouseDown=/);

  const globe = src("components/atlas/CampaignGlobe.jsx");
  assert.match(globe, /aria-label="Rotate globe west"/);
  assert.match(globe, /aria-label="Rotate globe east"/);
  assert.match(globe, /<g className="globe-pin"[^>]*tabIndex=\{0\} role="button"[\s\S]{0,300}onKeyDown=/);
  assert.match(
    src("components/atlas/USCampaignMap.jsx"),
    /<g[^>]*role="button" tabIndex=\{0\}[\s\S]{0,300}onKeyDown=/,
  );

  const nav = src("components/ScrollableNav.jsx");
  assert.match(nav, /<nav aria-label="Main navigation" tabIndex=\{0\}/);
  assert.match(nav, /event\.key === "PageDown" \|\| event\.key === "PageUp"/);

  const shorts = src("pages/OrbitShorts.jsx");
  assert.match(shorts, /<section aria-label="Swipeable video shorts"[^>]*tabIndex=\{0\}/);
  assert.match(shorts, /event\.key === "ArrowDown" \|\| event\.key === "ArrowRight"/);
  assert.match(shorts, />Previous<\/button>/);
  assert.match(shorts, />Next<\/button>/);
});

test("cursor-pointer only on summary/label/Link and the audited option (109 traced)", () => {
  const { cursorSites } = scan();
  assert.equal(cursorSites.length, 109); // +Apply preview + dashboard stage-9 summaries 2026-12-18, +2 EclipseGeminiCard summaries 2026-12-20
  const byTag = {};
  for (const site of cursorSites) byTag[site.tag] = (byTag[site.tag] || 0) + 1;
  assert.deepEqual(byTag, { Link: 2, summary: 92, label: 14, li: 1 });
  // Every cursor-pointer label wraps a real input, so the input —
  // not the label — is the keyboard target.
  for (const site of cursorSites.filter((s) => s.tag === "label")) {
    const text = src(site.file);
    const lines = text.split("\n");
    const block = lines.slice(site.line - 1).join("\n");
    const labelBlock = block.slice(0, block.indexOf("</label>"));
    assert.match(labelBlock, /<input/, `cursor-pointer label without wrapped input: ${site.file}:${site.line}`);
  }
});
