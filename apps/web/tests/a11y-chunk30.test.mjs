import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 30: icon-only buttons/links accessible-name audit.
//
// Trace of all 1,290 JSX controls (691 <button>, 511 <Link>, 81 <a>,
// 5 <Button>, 2 <NavLink>) plus 2 role="button" SVG <g> pins:
// - 25 controls are icon/component-only (no literal text, no
//   text-rendering expression; ternary icon+label and icon+count
//   controls are named by their text and excluded).
// - 22 of the 25 carry aria-label/aria-labelledby directly (Layout
//   menu/back/close/help, ThemeToggle, QuickActions, BackToTop,
//   AgentSidePanel close+send, CampaignGlobe prev/next, dialog close
//   via sr-only "Close", brand home links, ...).
// - The remaining 3 are named by component content: AuthPage's two
//   home links render <BrandLogo> with its default showName, so the
//   link name is the visible "Interplanetary Fund" (mark alt="" since chunk 35)
//   text; FollowedCampaigns' cover link contains only an <Image>
//   whose alt is the campaign title.
// - 0 controls rely on title alone; 0 symbol/emoji-only controls;
//   both role="button" pins carry contextual aria-labels.
// No defect was found, so this chunk pins the invariant with the
// scanner below (self-checked against a synthetic defect so the pin
// cannot pass vacuously).

const CONTROL_TAGS = ["button", "a", "Link", "NavLink", "Button"];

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

function extractControl(text, start, tag) {
  const openEnd = openingTagEnd(text, start);
  if (openEnd < 0) return null;
  const openTag = text.slice(start, openEnd + 1);
  if (openTag.trimEnd().endsWith("/>")) return { openTag, children: "" };
  const pattern = new RegExp(`<(/?)${tag}(?=[\\s>/])`, "g");
  pattern.lastIndex = openEnd + 1;
  let depth = 1;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match[1] === "/") {
      depth -= 1;
      if (depth === 0) return { openTag, children: text.slice(openEnd + 1, match.index) };
    } else {
      const end = openingTagEnd(text, match.index);
      if (end < 0) break;
      if (!text.slice(match.index, end + 1).trimEnd().endsWith("/>")) depth += 1;
      pattern.lastIndex = end + 1;
    }
  }
  return { openTag, children: text.slice(openEnd + 1) };
}

// Classify a control's children: literal text, icon/component tags,
// and whether any top-level expression renders text (a quoted label,
// an identifier/member value) rather than only an icon. Attribute
// expressions inside child tags (size={18}) are not content.
function analyzeChildren(children, lucide) {
  const lit = [];
  const exprs = [];
  const tags = [];
  let i = 0;
  while (i < children.length) {
    const c = children[i];
    if (c === "<") {
      const m = children.slice(i).match(/^<\/?([A-Za-z][\w.]*)/);
      if (m) {
        tags.push(m[1]);
        const end = openingTagEnd(children, i);
        i = end >= 0 ? end + 1 : children.length;
        continue;
      }
      lit.push(c);
      i += 1;
    } else if (c === "{") {
      let depth = 1;
      let quote = null;
      let j = i + 1;
      while (j < children.length && depth > 0) {
        const ch = children[j];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
        else if (ch === "{") depth += 1;
        else if (ch === "}") depth -= 1;
        j += 1;
      }
      exprs.push(children.slice(i + 1, j - 1));
      i = j;
    } else {
      lit.push(c);
      i += 1;
    }
  }
  const icons = tags.filter((t) => lucide.has(t) || t === "svg" || t === "img");
  const components = tags.filter((t) => /^[A-Z]/.test(t) && !lucide.has(t));
  let rendersText = false;
  for (const expr of exprs) {
    const e = expr.trim();
    if (!e || e.startsWith("/*")) continue;
    for (const t of e.matchAll(/<([A-Za-z][\w.]*)/g)) {
      if (lucide.has(t[1]) || t[1] === "svg" || t[1] === "img") icons.push(t[1]);
      else if (/^[A-Z]/.test(t[1])) components.push(t[1]);
    }
    const withoutTags = e.replace(/<[^>]*>/g, "");
    const strings = [...withoutTags.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g)]
      .map((m) => m[1] || m[2] || m[3] || "")
      .join(" ");
    if (/[A-Za-z]{2,}/.test(strings)) rendersText = true;
    else if (/^[\d\s.]+$/.test(e)) continue;
    else if (/[A-Za-z_$]/.test(withoutTags) && !/<[A-Z]/.test(e)) rendersText = true;
    else if (/[A-Za-z_$]/.test(withoutTags.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, ""))
      && /[?:]/.test(withoutTags) && !/<[A-Z]/.test(e)) rendersText = true;
  }
  return {
    lit: lit.join("").replace(/\s+/g, " ").trim(),
    icons,
    components,
    rendersText,
  };
}

function scanControls() {
  const controls = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url, `${prefix}${entry.name}/`);
      else if (entry.name.endsWith(".jsx")) {
        const text = readFileSync(url, "utf8");
        const lucide = new Set();
        for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']lucide-react["']/g)) {
          for (const name of m[1].split(",")) {
            const clean = name.trim().split(" as ").pop().trim();
            if (clean) lucide.add(clean);
          }
        }
        for (const tag of CONTROL_TAGS) {
          const pattern = new RegExp(`<${tag}(?=[\\s>/])`, "g");
          let match;
          while ((match = pattern.exec(text)) !== null) {
            const found = extractControl(text, match.index, tag);
            if (!found) continue;
            const info = analyzeChildren(found.children, lucide);
            controls.push({
              file: `${prefix}${entry.name}`,
              line: text.slice(0, match.index).split("\n").length,
              tag,
              ...info,
              named: /aria-label\s*=|aria-labelledby\s*=/.test(found.openTag),
              titleOnly: /\btitle\s*=/.test(found.openTag),
              srOnly: found.children.includes("sr-only"),
            });
          }
        }
      }
    }
  };
  walk(srcRoot, "");
  return controls;
}

const isIconOnly = (c) =>
  !/[A-Za-z0-9]/.test(c.lit) && !c.rendersText && (c.icons.length > 0 || c.components.length > 0);

test("scanner self-check: synthetic icon-only defects are caught, named ones pass", () => {
  const lucide = new Set(["X", "Send"]);
  const defect = analyzeChildren('<X size={18} />', lucide);
  assert.equal(isIconOnly({ ...defect }), true);
  const withLabel = analyzeChildren('<Send size={17} />{busy ? "Responding…" : "Send message"}', lucide);
  assert.equal(isIconOnly({ ...withLabel }), false);
  const ternaryIconText = analyzeChildren(
    '{busy ? <span><Send />Verifying…</span> : "Save selection"}',
    lucide,
  );
  assert.equal(isIconOnly({ ...ternaryIconText }), false);
});

test("every icon-only control has an accessible name (27 traced, 24 aria-named, 3 component-named)", () => {
  const controls = scanControls();
  assert.equal(controls.length, 1343); // +11 mail drift, +7 visual redesign, +1 drawer Account, +1 gallery enlarge link (aria-labelled, fit pass), +4 Our Story top-nav links (text-named, drawer repair)
  const iconOnly = controls.filter(isIconOnly);
  assert.equal(iconOnly.length, 27); // +MediaKit copy button, +gallery enlarge link (both aria-labelled)
  // Named through component content instead of an aria attribute:
  // AuthPage brand links (BrandLogo visible name; mark alt="" since chunk 35) and the
  // FollowedCampaigns cover link (Image alt = campaign title).
  const componentNamed = new Set([
    "pages/AuthPage.jsx:280",
    "pages/AuthPage.jsx:315",
    "pages/FollowedCampaigns.jsx:137",
  ]);
  for (const c of iconOnly) {
    const where = `${c.file}:${c.line} <${c.tag}> icons=${c.icons} components=${c.components}`;
    assert.ok(c.named || c.srOnly || componentNamed.has(`${c.file}:${c.line}`), `unnamed icon-only control: ${where}`);
  }
  assert.equal(iconOnly.filter((c) => c.named).length, 24);
  // No control relies on title alone for its name.
  assert.equal(iconOnly.filter((c) => c.titleOnly && !c.named).length, 0);
});

test("component-named exceptions really render a name", () => {
  const brand = src("components/brand/BrandLogo.jsx");
  assert.match(brand, /showName = true/);
  assert.match(brand, /alt=""/); // chunk 35: mark decorative, visible name carries it
  assert.match(brand, /Interplanetary Fund\s*<\/span>/);
  // AuthPage must not suppress the visible brand name.
  assert.doesNotMatch(src("pages/AuthPage.jsx"), /<BrandLogo[^>]*showName=\{false\}/);
  assert.match(
    src("pages/FollowedCampaigns.jsx"),
    /<Link to=\{"\/campaign\/"\+encodeURIComponent\(campaign\.id\)\} className="shrink-0">\s*<Image src=\{campaign\.cover_image_url\} alt=\{campaign\.title\}/,
  );
});

test("role=button pins and dialog close are named", () => {
  assert.match(src("components/atlas/CampaignGlobe.jsx"), /role="button"[^>]*aria-label=\{`Select public campaign: \$\{campaign\.title\}`\}/);
  assert.match(src("components/atlas/USCampaignMap.jsx"), /role="button"[\s\S]{0,200}?aria-label=\{"Select "\+items\.length/);
  const dialog = src("components/ui/dialog.jsx");
  assert.match(dialog, /<X className="h-4 w-4" aria-hidden="true" \/>\s*<span className="sr-only">Close<\/span>/); // aria-hidden added chunk 35
});

test("spot-check: header, theme, and send icon buttons keep their labels", () => {
  assert.match(src("components/Layout.jsx"), /aria-label="Open navigation"><Menu/);
  assert.match(src("components/Layout.jsx"), /aria-label="Visit IFund Help Center"><LifeBuoy/);
  assert.match(src("components/agents/AgentSidePanel.jsx"), /aria-label="Send message to ZENITH"[\s\S]{0,300}?<Send size=\{18\} aria-hidden="true"\/><\/button>/);
  assert.match(src("components/ThemeToggle.jsx"), /<button[^>]*aria-label=/);
});
