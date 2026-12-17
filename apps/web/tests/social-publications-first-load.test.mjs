import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const blogs = readFileSync(new URL("../src/pages/Blogs.jsx", import.meta.url), "utf8");

// Regression (2026-12-17): a cold direct load of /social?tab=publications
// showed the route error card / no Official publications section, while a
// refresh or second in-app navigation worked. Two compounding causes:
//  1. The fetch fires right after the publications -> news redirect, while
//     the persisted Supabase session is still initializing, so the first
//     request can reject; the section was gated on a fulfilled fetch, so
//     that rejection erased the section (and its #publications anchor).
//  2. Unguarded row dereferences (entry.blog.type, non-string titles)
//     could throw into the route error boundary, which only resets on a
//     pathname change — the redirect keeps pathname "/social", so the
//     error latched until a manual refresh.
test("Official publications section renders in News mode regardless of fetch outcome", () => {
  assert.match(blogs, /\{news && <section id="publications"/);
  assert.doesNotMatch(blogs, /news && result\.publications\?\.status === "fulfilled" && <section id="publications"/);
  // Loading and empty states live inside the always-rendered section.
  assert.match(blogs, /Loading official publications…/);
  assert.match(blogs, /No approved announcements or reports are available yet\./);
});

test("a rejected first fetch is retried exactly once before surfacing the error", () => {
  assert.match(blogs, /const attempt = \(isRetry\) =>/);
  assert.match(blogs, /if \(rejected && !isRetry\)/);
  assert.match(blogs, /timer = setTimeout\(\(\) => \{ if \(active\) attempt\(true\); \}, 700\)/);
  assert.match(blogs, /attempt\(false\)/);
  // The pending retry is cancelled on unmount / revision change.
  assert.match(blogs, /return \(\) => \{ active = false; clearTimeout\(timer\); \}/);
  // A load() rejection lands in the handled rejected shape, never a
  // permanently stuck loading state.
  assert.match(blogs, /\.catch\(\(\) => \{[\s\S]*?status: "rejected"[\s\S]*?loading: false/);
});

test("malformed editorial rows degrade instead of throwing to the error boundary", () => {
  assert.match(blogs, /entry\?\.blog\?\.type === "official"/);
  assert.doesNotMatch(blogs, /entry\.blog\.type/);
  assert.doesNotMatch(blogs, /entry\.blog\.title/);
  assert.doesNotMatch(blogs, /entry\.blog\.cover_image_url/);
  assert.match(blogs, /Array\.isArray\(result\.stories\?\.value\)/);
  assert.match(blogs, /Array\.isArray\(result\.publications\?\.value\)/);
  assert.match(blogs, /\.filter\(item => item && typeof item\.title === "string"\)/);
  assert.match(blogs, /typeof item\.summary === "string"/);
  assert.match(blogs, /typeof entry\.title === "string"/);
});
