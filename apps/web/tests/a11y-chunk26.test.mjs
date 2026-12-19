import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 26: focus-visible coverage for <summary>.
//
// - 107 <summary> disclosure controls across 37 source files are
//   natively keyboard-focusable, but the global focus-visible ring
//   in index.css covered only button/a/[role=button|menuitem|option]
//   (plus entry fields separately). Summaries outside
//   .ifund-stage-card therefore relied on the UA outline alone,
//   inconsistent with every other control's ring (--ring is
//   4.88:1 light / 13.52:1 dark against background). No rule
//   suppressed summary outlines, so this is a consistency/visibility
//   gap, not a missing-outline bug.
// - Fix is CSS-only: add summary:focus-visible to the existing
//   global selector group with the same ring tokens. The more
//   specific .ifund-stage-card > summary rule (3px, dark variant)
//   still wins for stage cards.

test("global focus-visible ring covers summary with the shared tokens", () => {
  const css = src("index.css");
  assert.match(
    css,
    /button:focus-visible, a:focus-visible, \[role="button"\]:focus-visible, \[role="menuitem"\]:focus-visible, \[role="option"\]:focus-visible, summary:focus-visible \{\s*outline: 2px solid hsl\(var\(--ring\)\);\s*outline-offset: 2px;\s*\}/,
  );
});

test("stage-card summary keeps its stronger specific ring", () => {
  const css = src("styles/nav-stage.css");
  assert.match(css, /\.ifund-stage-card > summary:focus-visible \{\s*outline: 3px solid #0e7490;\s*outline-offset: 2px;/);
  assert.match(css, /\.dark \.ifund-stage-card > summary:focus-visible \{ outline-color: #67e8f9; \}/);
});

test("summary disclosure controls remain widespread (coverage is load-bearing)", () => {
  let count = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const url = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, dir);
      if (entry.isDirectory()) walk(url);
      else if (/\.(jsx?|tsx?)$/.test(entry.name)) {
        count += (readFileSync(url, "utf8").match(/<summary[\s>]/g) || []).length;
      }
    }
  };
  walk(srcRoot);
  assert.ok(count >= 100, `expected >=100 <summary> usages, found ${count}`);
});

test("no rule suppresses the summary focus outline", () => {
  for (const path of ["index.css", "styles/nav-stage.css"]) {
    assert.doesNotMatch(src(path), /summary[^{]*\{[^}]*outline:\s*none/);
  }
});
