import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextTabIndex } from '../src/lib/tablistKeyboard.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const src = p => read('../src/' + p);

/* B3/B5 (2026-12-12). Measured WCAG ratios for the changed pairs:
   footer dark-tone slate-300 on light .ifund-public #EDF7FF 1.37:1 ->
   default foreground/80 7.31:1; 404 wordmark slate-100 on light pastel
   1.01:1 -> on restored auth island #0B1225 17.00:1; sidebar section
   #64748B on #EDF3F8 4.25:1 -> #52647E 5.39:1; muted-foreground on muted
   4.35:1 -> 5.21:1; cosmic cyan-300 heading on white 1.45:1 -> cyan-700
   5.36:1 (dark card keeps cyan-300, 11.72:1); checkout note stone-400 on
   white 2.52:1 -> stone-600 7.63:1; white on cyan-600 3.68:1 -> cyan-700
   surface 5.36:1; prompt gradient white-on-cyan-500 2.43:1 -> cyan-700
   5.36:1, disabled solid slate-800 on slate-300 (no opacity fade);
   placeholder slate-300 on slate-900 12.02:1. Dark pairs unchanged. */

test('tablist keyboard pattern wraps and jumps', () => {
  assert.equal(nextTabIndex('ArrowRight', 2, 3), 0);
  assert.equal(nextTabIndex('ArrowLeft', 0, 3), 2);
  assert.equal(nextTabIndex('Home', 2, 3), 0);
  assert.equal(nextTabIndex('End', 0, 3), 2);
  assert.equal(nextTabIndex('Tab', 0, 3), -1);
  assert.equal(nextTabIndex('ArrowRight', 0, 0), -1);
});

test('Agents, Social, Admin and Discover tablists share arrow-key handling + roving tabindex', () => {
  for (const page of ['pages/AgentsTeam.jsx', 'pages/SocialFeedPage.jsx', 'pages/AdminHub.jsx', 'pages/Discover.jsx']) {
    const body = src(page);
    assert.match(body, /handleTablistKeyDown\(e,setTab\)/, page + ' wires the shared handler');
    assert.match(body, /data-tab-id=\{item\.id\} tabIndex=\{tab === item\.id \? 0 : -1\}/, page + ' roving tabindex');
  }
});

test('skip link is mounted sitewide and targets main content', () => {
  assert.match(src('components/agents/GlobalAgentCompanion.jsx'), /<SkipLink \/>/);
  assert.match(src('components/SkipLink.jsx'), /href="#main-content"/);
  // Layout's scroll container carries the skip-link target id but is not
  // itself a main landmark; each routed page owns the single <main>.
  assert.match(src('components/Layout.jsx'), /<div id="main-content" tabIndex=\{-1\}/);
  assert.match(src('pages/Home.jsx'), /<main id="main-content" tabIndex=\{-1\}/);
  assert.match(src('lib/PageNotFound.jsx'), /<main id="main-content" tabIndex=\{-1\}/);
  assert.match(src('index.css'), /\.ifund-skip-link:focus-visible/);
});

test('auth island background wins over the light public surface', () => {
  assert.match(src('styles-ifund-studio.css'), /\.ifund-public\.ifund-auth, \.ifund-auth \{/);
});

test('Home has theme toggle + Help parity and default footer tone', () => {
  const home = src('pages/Home.jsx');
  assert.match(home, /<ThemeToggle /);
  assert.match(home, /to="\/help"[^>]*>.*Help Center/s);
  assert.match(home, /<LegalFooter \/>/);
  assert.doesNotMatch(home, /text-white">Disaster relief/);
});

test('contrast tokens and surfaces are deepened', () => {
  assert.match(src('index.css'), /--muted-foreground: 217 18% 42%;/);
  assert.match(src('index.css'), /\[class~="bg-cyan-600"\] \{ background-color: #0e7490; \}/);
  assert.match(src('styles-ifund-studio.css'), /color: #52647e !important/);
  assert.match(src('pages/CampaignDetail.jsx'), /text-cyan-700 dark:text-cyan-300/);
  assert.match(src('components/campaigns/CampaignFundingCard.jsx'), /text-stone-600 mt-3/);
  assert.match(src('components/ui/progress.jsx'), /bg-primary\/25 ring-1 ring-inset ring-primary\/40/);
  const prompt = src('components/prompt/PromptComposer.jsx');
  assert.match(prompt, /from-cyan-700 to-blue-700/);
  assert.match(prompt, /disabled:bg-slate-300 disabled:text-slate-800/);
  assert.doesNotMatch(prompt, /disabled:opacity-50/);
});

test('gating sign-in links are button affordances', () => {
  assert.match(src('pages/AgentsTeam.jsx'), /rounded-xl bg-primary px-5 font-semibold text-primary-foreground[^>]*>Sign in<\/Link>/);
  for (const f of ['components/auth/AdminAccess.jsx', 'components/auth/SuperAdminAccess.jsx']) {
    assert.match(src(f), /bg-primary px-5 font-semibold text-primary-foreground[^>]*>Sign in to continue<\/Link>/, f);
  }
});

test('Discover chips expose pressed state; Clear returns focus with a live region', () => {
  const d = src('pages/Discover.jsx');
  assert.match(d, /aria-pressed=\{category === c\}/);
  assert.match(d, /clearCompare/);
  assert.match(d, /role="status" aria-live="polite"/);
  assert.match(d, /compareStatusRef\.current\?\.focus\(\)/);
});

test('quick-actions menu dismisses on Escape/outside and manages focus', () => {
  const q = src('components/QuickActions.jsx');
  assert.match(q, /event\.key==="Escape"/);
  assert.match(q, /pointerdown/);
  assert.match(q, /triggerRef\.current\?\.focus\(\)/);
  assert.match(q, /aria-controls="ifund-quick-actions-menu"/);
});

test('Support button accessible name contains its visible label', () => {
  const b = src('components/payments/PlatformSupportHostedButton.jsx');
  assert.match(b, /aria-label="Support IFund — Interplanetary Fund, with secure embedded checkout"/);
  assert.match(b, /<span>Support IFund<\/span>/);
});

test('Link copied is announced and reverts', () => {
  // B7+B8+B9 superseded the inline BlogArticle share button with the shared
  // ArticleShare component; same contract: polite live-region announcement
  // and a reverting label.
  const a = src('components/ArticleShare.jsx');
  assert.match(a, /role="status" aria-live="polite"/);
  assert.match(a, /setNotice\("Link copied to your clipboard\."\)/);
  assert.match(a, /setTimeout\(\(\) => \{ if \(alive\.current\) \{ setCopied\(false\); setNotice\(""\); \} \}, 2500\)/);
  assert.match(src('pages/BlogArticle.jsx'), /<ArticleShare /);
});
