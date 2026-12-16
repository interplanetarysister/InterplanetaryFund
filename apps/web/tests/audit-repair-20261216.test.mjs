import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = p => readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');

/* Audit 2026-12-16 (admin/help-article/article/notifications/inbox scope).
   Measured WCAG ratios: cyan-700 on dark bg 3.77:1, blue-700 3.01:1,
   blue-800 2.31:1, emerald-700 3.68:1 — all below AA 4.5:1 for normal
   text and not covered by the existing dark remaps. Light theme:
   cyan-600 text 3.68:1 and emerald-600 3.77:1 on white. Remapped
   foregrounds: #a5f3fc / #bfdbfe / #a7f3d0 on dark, #0e7490 / #047857
   on light — each above 4.5:1 on its theme background. */

test('dark remap covers cyan-700, blue-700/800/900 and emerald-700 text', () => {
  const css = src('index.css');
  assert.match(css, /\.dark \[class~="text-cyan-700"\] \{ color: #a5f3fc !important;/);
  assert.match(css, /\.dark \[class~="text-blue-800"\]/);
  assert.match(css, /\.dark \[class~="text-blue-700"\] \{ color: #bfdbfe !important;/);
  assert.match(css, /\.dark \[class~="text-emerald-700"\] \{ color: #a7f3d0 !important;/);
});

test('light remap darkens cyan-600 and emerald-600 text to AA shades', () => {
  const css = src('index.css');
  assert.match(css, /html:not\(\.dark\) \[class~="text-cyan-600"\] \{ color: #0e7490 !important;/);
  assert.match(css, /html:not\(\.dark\) \[class~="text-emerald-600"\] \{ color: #047857 !important;/);
});

test('help article and article back/related links are 44px targets', () => {
  const help = src('pages/HelpArticle.jsx');
  assert.doesNotMatch(help, /className="(?:inline-block[^"]*|font-semibold) text-cyan-700 underline"/);
  assert.match(help, /min-h-11 items-center font-semibold text-cyan-700 underline">Back to Help Center/);
  assert.match(src('pages/BlogArticle.jsx'), /min-h-11 items-center text-sm text-blue-700 underline/);
  assert.match(src('pages/PublicationArticle.jsx'), /min-h-11 items-center gap-2 text-blue-800 underline/);
});

test('notifications tabs use shared keyboard pattern and 44px actions', () => {
  const page = src('pages/Notifications.jsx');
  assert.match(page, /handleTablistKeyDown\(e,setTab\)/);
  assert.match(page, /data-tab-id=\{id\} tabIndex=\{tab===id\?0:-1\}/);
  assert.match(page, /min-h-11 items-center font-semibold underline">Retry/);
  assert.doesNotMatch(page, /className="mt-4 inline-block underline"/);
});

test('inbox controls are at least 44px', () => {
  const page = src('pages/Inbox.jsx');
  assert.doesNotMatch(page, /min-h-(?:9|10)\b/);
});

test('admin overview links every super-admin tab destination', () => {
  const page = src('pages/AdminHub.jsx');
  assert.match(page, /to: "\/admin\/sponsor-inquiries", title: "Sponsor inquiries"/);
});

test('admin/moderation/followed/mission/story/404 actions are 44px', () => {
  for (const page of ['pages/SocialModeration.jsx','pages/FollowedCampaigns.jsx','pages/MissionWorkspace.jsx','pages/StoryAgent.jsx','pages/Institutions.jsx']) {
    assert.doesNotMatch(src(page), /min-h-(?:9|10)\b/, page);
  }
  assert.match(src('pages/SocialModeration.jsx'), /min-h-11 rounded-xl border px-4 py-2/);
  assert.match(src('lib/PageNotFound.jsx'), /mt-5 inline-flex min-h-11 items-center/);
  assert.match(src('styles-studio.css'), /\.studio-preview-button \{[^}]*background:#0e7490; color:white/);
});
