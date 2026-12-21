import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const download = read('../src/pages/DownloadApp.jsx');
const footer = read('../src/components/LegalFooter.jsx');
const bottomNav = read('../src/components/MobileBottomNav.jsx');
const companionCss = read('../src/styles/agent-companion.css');
const backToTop = read('../src/components/BackToTop.jsx');
const campaignDetail = read('../src/pages/CampaignDetail.jsx');
const layout = read('../src/components/Layout.jsx');
const home = read('../src/pages/Home.jsx');
const stageKit = read('../src/components/ui/StageKit.jsx');
const indexCss = read('../src/index.css');
const studioCss = read('../src/styles-ifund-studio.css');
const navStageCss = read('../src/styles/nav-stage.css');

/* Contrast + floating-UI fixes (2026-11-26, live-site audit gaps 1-2).
   Measured ratios (WCAG 2.2 AA normal text needs 4.5:1):
   - BrandLogo default name colour slate-100 #F1F5F9 on white = 1.10:1
     (invisible); text-foreground #1F2937 on white = 14.68:1.
   - Footer links muted-foreground #65738B on white = 4.80:1 (passes, but
     faint at 11px); text-foreground/80 = 7.66:1 on white, 7.46:1 on #F8FAFC.
     Review 2026-11-27: the footer also renders on Home, whose root is a
     hardcoded dark #080c18 — foreground/80 is 1.23:1 there in light mode, so
     Home uses a dark footer tone instead (slate-300 links 13.14:1, slate-400
     body 7.61:1 on #080c18). Signed-out audit 2026-12-16: the magic-offset
     pills and the <=390px icon-only collapse are gone — one fixed flex rail
     holds both labelled pills and stacks vertically when tight, so the
     Log in label is never hidden.
   - Bottom-nav effective colours (were only in the studio stylesheet):
     inactive #60677B on #F9F9FF = 5.38:1, active #6844C4 = 6.23:1;
     dark #B5C1D2 on #101B34 = 9.38:1, active #72E0F3 = 11.13:1.
     The component itself used text-slate-400 (2.56:1) / text-cyan-400.
   Floating geometry on mobile (<768px): the Account / Ask IFund pills sit
   at bottom 82px + safe-area, 46px tall, so their top edge is 128px above
   the viewport bottom. The old content padding (72-96px) left the bottom
   32-56px of scrollable content — the footer links — under the pills.
   9rem (144px) clears the pill band with margin. */

test('Download page wordmark uses the foreground token, not slate-100', () => {
  assert.match(download, /<BrandLogo size="lg" nameClassName="text-foreground" \/>/,
    '/download wordmark must use text-foreground on its light page');
  assert.doesNotMatch(download, /text-slate-100/, 'no white-on-light wordmark on /download');
});

test('Legal footer links are readable: 12px and foreground/80', () => {
  assert.match(footer, /text-center text-xs \$\{bodyClass\}/,
    'footer body text is 12px and tone-aware');
  assert.doesNotMatch(footer, /text-\[11px\]/, 'no 11px footer text');
  assert.match(footer, /"text-muted-foreground"/,
    'light tone keeps muted body text');
  assert.match(footer, /"text-foreground\/80 hover:text-foreground"/,
    'light-tone footer links use foreground/80 (7.66:1 on white) instead of muted (4.80:1)');
  assert.match(footer, /`inline-flex min-h-11 items-center \$\{linkClass\}/,
    'footer links render through the tone-aware linkClass');
});

test('Legal footer dark tone stays readable on a hardcoded dark background', () => {
  assert.match(footer, /tone === "dark"/, 'dark tone exists');
  assert.match(footer, /"text-slate-300 hover:text-white"/,
    'dark-tone links are light (13.14:1 on #080c18), not foreground/80 (1.23:1)');
  assert.match(footer, /"text-slate-400"/,
    'dark-tone body text is light (7.61:1 on #080c18)');
  // B3 (2026-12-12): Home's effective root background is the theme-aware
  // .ifund-public surface (light pastel in light mode), which overrides
  // bg-[#080c18]; only the hero keeps its own dark gradient. The dark
  // tone's slate-300 links measured 1.37:1 on that light surface, so Home
  // uses the default theme-token tone (7.31:1 light, ivory-on-dark in dark).
  assert.match(home, /<LegalFooter \/>/,
    'Home uses the default theme-token footer tone on its theme-aware root');
  assert.doesNotMatch(home, /<LegalFooter tone="dark" \/>/,
    'no dark-tone footer on Home (slate-300 was 1.37:1 on the light surface)');
});

test('Mobile bottom nav carries its real contrast colours (Slice 3 stylesheet)', () => {
  assert.doesNotMatch(bottomNav, /text-slate-400/, 'inactive tabs must not use slate-400 (2.56:1)');
  assert.doesNotMatch(bottomNav, /text-cyan-400/, 'active tab must not use cyan-400');
  // Slice 3: bottom-bar colours live in styles/nav-stage.css (imported
  // last, wins the cascade) as a filled active pill: light inactive
  // #334155 on white (10.35:1), active white on #6d28d9 (7.10:1);
  // dark inactive #cbd5e1 on #080c19 (13.13:1), active #080c19 on
  // #c4b5fd (10.56:1). Ratios computed in nav-stage-kit.test.mjs.
  assert.match(navStageCss, /\.ifund-mobile-nav a\.ifund-bottom-tab \{[^}]*color: #334155 !important;/s);
  assert.match(navStageCss, /\.ifund-mobile-nav a\.ifund-bottom-tab\[aria-current="page"\] \{[^}]*background: #6d28d9;[^}]*color: #ffffff !important;/s);
  assert.match(navStageCss, /\.dark \.ifund-mobile-nav a\.ifund-bottom-tab \{ color: #cbd5e1 !important; \}/);
  assert.match(navStageCss, /\.dark \.ifund-mobile-nav a\.ifund-bottom-tab\[aria-current="page"\] \{[^}]*background: #c4b5fd;[^}]*color: #080c19 !important;/s);
});

test('One flex rail holds both labelled pills; no magic offsets, no icon-only collapse', () => {
  assert.match(companionCss, /\.ifund-global-pill-rail \{[^}]*position:fixed;[^}]*display:flex;[^}]*gap:10px;/s,
    'a single fixed flex rail owns pill position and gap');
  assert.match(companionCss, /\.ifund-global-pill-rail \{[^}]*right:max\(18px,env\(safe-area-inset-right\)\);[^}]*bottom:max\(26px,env\(safe-area-inset-bottom\)\);/s,
    'rail anchors bottom/right with safe-area insets');
  assert.doesNotMatch(companionCss, /right:(177|151|92)px/,
    'magic pill offsets are deleted');
  assert.doesNotMatch(companionCss, /\.ifund-global-(agent|account)-launcher span[^}]*display:none/,
    'pill labels are never hidden (Log in stays visible at 320-390px)');
  assert.doesNotMatch(companionCss, /\.ifund-global-agent-launcher \{[^}]*position:fixed/s);
  assert.doesNotMatch(companionCss, /\.ifund-global-account-launcher \{[^}]*position:fixed/s);
  assert.match(companionCss, /\.ifund-global-agent-launcher \{[^}]*background:#101b37; color:#e9faff;/s);
  assert.match(companionCss, /\.ifund-global-account-launcher \{[^}]*background:#121c32; color:#f0f8ff;/s);
});

test('Tight widths stack the rail vertically with labels and 46px targets intact', () => {
  const narrowAt = companionCss.indexOf('@media(max-width:480px)');
  assert.notEqual(narrowAt, -1, 'stacking rule exists');
  const narrow = companionCss.slice(narrowAt);
  assert.match(narrow, /\.ifund-global-pill-rail \{ flex-direction:column; align-items:flex-end; \}/,
    'rail stacks vertically instead of hiding labels');
  assert.match(companionCss, /\.ifund-global-agent-launcher \{ min-height:46px;/,
    'Ask ZENITH keeps a 46px target on mobile');
  assert.match(companionCss, /\.ifund-global-account-launcher \{ min-height:46px;/,
    'Log in/Account keeps a 46px target on mobile');
});

test('QuickActions trigger is a labelled glass pill; Our Story mounts it signed-in only', () => {
  const quick = read('../src/components/QuickActions.jsx');
  assert.match(quick, /<span>Launch<\/span>/, 'visible "+ Launch" text, never icon-only');
  assert.match(quick, /aria-label=\{open\?"Close quick actions":"Launch — open quick actions"\}/,
    'accessible name contains the visible label');
  assert.match(quick, /min-h-12[^"]*bg-cyan-400\/90 backdrop-blur/,
    'glass pill, 48px target');
  assert.doesNotMatch(quick, /w-12 h-12 rounded-full/, 'old icon-only circle is gone');
  const story = read('../src/pages/OurStory.jsx');
  assert.match(story, /\{isAuthenticated && <QuickActions user=\{user\} \/>\}/,
    'Our Story does not mount QuickActions signed-out (its own CTAs stand)');
});

test('Back to top is hidden below lg so it cannot obscure mobile content', () => {
  // 2026-12-20 signed-in portrait recheck: the floating button overlaid
  // left-edge text/controls (Planet leaderboard heading, dashboard/agents
  // card icons, campaign Watch button). Bottom nav + native scroll
  // suffice on mobile; desktop keeps the right-edge button.
  assert.match(backToTop, /className="hidden lg:flex fixed right-4 bottom-\[6\.25rem\]/,
    'Back to top renders only at lg+, anchored right clear of content');
  assert.doesNotMatch(backToTop, /left-4/, 'no left-edge mobile position remains');
  assert.doesNotMatch(backToTop, /bottom-\[calc\(9\.5rem/, 'old mobile pill-band position is gone');
  assert.doesNotMatch(backToTop, /(?<!lg:)flex fixed/, 'button is not flex-visible below lg');
});

test('Campaign Donate button is inline and clears the floating launcher rail on mobile', () => {
  assert.match(campaignDetail, /className="ifund-campaign-fuel lg:hidden mt-4 min-h-11/,
    'mobile Donate remains a labelled target inside the in-flow summary');
  assert.match(campaignDetail, /onClick=\{campaignCanDonate \? \(\) => setDonationOpen\(true\) : scrollToFunding\}/,
    'inline Donate still opens the checkout dialog');
  assert.doesNotMatch(campaignDetail, /bottom-\[calc\((?:5\.5|9\.5)rem\+env\(safe-area-inset-bottom\)\)\] z-/,
    'old fixed Donate positions are removed');
});

test('Mobile content reserves 9rem above the viewport bottom, clearing the 128px pill band', () => {
  assert.match(layout, /pb-\[calc\(9rem\+env\(safe-area-inset-bottom\)\)\] md:pb-28/,
    'Layout main padding clears the pill band');
  assert.match(home, /pb-\[calc\(9rem\+env\(safe-area-inset-bottom\)\)\] md:pb-28/,
    'Home padding clears the pill band');
  assert.match(indexCss, /\.ifund-experience \{\s*padding-bottom: calc\(9rem \+ env\(safe-area-inset-bottom\)\);/,
    'index.css mobile .ifund-experience padding matches');
  assert.match(indexCss, /\.ifund-global-companion-main \.ifund-public \{\s*padding-bottom: calc\(9rem \+ env\(safe-area-inset-bottom\)\);/,
    'standalone public pages get the same clearance');
  assert.match(studioCss, /\.ifund-shell \[data-page-scroll\] \{ padding-bottom: calc\(9rem \+ env\(safe-area-inset-bottom\)\); \}/,
    'studio stylesheet scroll padding matches');
  assert.ok(9 * 16 > 82 + 46, '9rem (144px) clears the pill band top (82px + 46px = 128px)');
});

test('Home "How IFund helps" fix from PR #387 is still intact', () => {
  const sectionStart = home.indexOf('aria-label="How IFund helps"');
  const sectionEnd = home.indexOf('<LegalFooter', sectionStart);
  const belowHero = home.slice(sectionStart, sectionEnd);
  assert.notEqual(sectionStart, -1, 'the section still exists');
  // Cards were extracted into StepLinkCard (2026-12-17 interactive steps);
  // the token contract now lives in StageKit, Home must use that component.
  assert.match(belowHero, /<StepLinkCard /, 'section renders StepLinkCard step cards');
  assert.match(stageKit, /ifund-night-card group block rounded-2xl border border-border bg-card p-6/, 'cards still use the card/border tokens');
  assert.match(stageKit, /text-lg font-semibold text-foreground/, 'headings still use the foreground token');
  assert.doesNotMatch(belowHero, /text-slate-300/, 'no hardcoded dark body text below the hero');
  assert.doesNotMatch(stageKit, /text-slate-300/, 'step card has no hardcoded dark body text');
});
