import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 5 (953rd reduced-motion scan): the Radix dialog overlay and
// content (components/ui/dialog.jsx — the only animate-in/animate-out in
// the app, fade/zoom/slide at duration-200) render through DialogPortal
// to <body>, outside the .ifund-shell/.ifund-public/.ifund-auth scopes
// where styles-ifund-studio.css's broad prefers-reduced-motion rule
// applies, so reduced-motion users still got dialog motion. The fix is
// a global rule in index.css mirroring mobile.css, which also covers
// any other portaled/fixed content outside those scopes. No visual,
// copy, or behaviour change for non-reduced-motion users.

test("dialog premise: portaled overlay/content animate in and out", () => {
  const dialog = src("components/ui/dialog.jsx");
  assert.match(dialog, /<DialogPortal>/);
  assert.match(dialog, /data-\[state=open\]:animate-in data-\[state=closed\]:animate-out/);
  assert.match(dialog, /duration-200/);
});

test("index.css global reduced-motion rule covers portaled dialog", () => {
  const css = src("index.css");
  // Global selector (not scoped to .ifund-shell/.ifund-public/.ifund-auth),
  // so DialogPortal content appended to <body> is covered.
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{[^}]*animation-duration: \.01ms !important;[^}]*animation-iteration-count: 1 !important;[^}]*transition-duration: \.01ms !important;[^}]*scroll-behavior: auto !important;[^}]*\}\s*\}/,
  );
});

test("global rule mirrors mobile.css reduced-motion values", () => {
  const mobile = src("mobile.css");
  assert.match(
    mobile,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{\s*animation-duration: \.01ms !important;\s*animation-iteration-count: 1 !important;\s*transition-duration: \.01ms !important;\s*scroll-behavior: auto !important;\s*\}\s*\}/,
  );
  // The scoped studio rule stays in place for in-shell surfaces.
  const studio = src("styles-ifund-studio.css");
  assert.match(studio, /\.ifund-shell \*, \.ifund-public \*, \.ifund-auth \*/);
});
