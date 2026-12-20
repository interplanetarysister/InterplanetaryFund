import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const src = p => read('../src/' + p);

/* B15 (2026-12-12): wording simplification + glass/game-feel.
   Night-card contrast on #0B1230: cream #F7F3EC 15.9:1, muted #A9B8CE
   8.6:1, link #72E8F3 11.4:1 (WCAG relative-luminance, AA normal text). */

function layerDepthAt(css, index) {
  // Count unclosed @layer blocks before index (brace tracking).
  let depth = 0; const stack = [];
  for (const m of css.slice(0, index).matchAll(/@layer[^{]*\{|[{}]/g)) {
    if (m[0].startsWith('@layer')) { stack.push('layer'); depth++; }
    else if (m[0] === '{') stack.push('block');
    else if (stack.pop() === 'layer') depth--;
  }
  return depth;
}

test('night-card repair is unlayered, after Tailwind utilities, bg-card-qualified', () => {
  const css = src('index.css');
  const at = css.lastIndexOf('html:not(.dark) body .ifund-night-card[class~="bg-card"]');
  assert.ok(at > css.indexOf('@tailwind utilities'), 'after utilities directive');
  assert.equal(layerDepthAt(css, at), 0, 'unlayered beats @layer utilities bg-card');
  assert.match(css.slice(at), /background-color: #0B1230;/);
  assert.match(css, /html\.dark body \.ifund-night-card/);
  assert.match(css, /html body \.ifund-night-card \.ifund-card-title \{ color: #F7F3EC; \}/);
  assert.match(css, /html body \.ifund-cosmic-panel:not\(\.ifund-night-card\)/);
});

test('glass cards/sidebar opaque nav, supports + reduced-transparency fallbacks', () => {
  const css = src('styles-connected-interactions.css');
  assert.match(css, /\.ifund-glass-sidebar/);
  assert.match(css, /\.ifund-glass-card/);
  assert.match(css, /@supports \(backdrop-filter: blur\(1px\)\)/);
  assert.match(css, /prefers-reduced-transparency: reduce/);
  // 2026-12-20 readability refit: nav chrome + glass card carry no
  // backdrop blur; sidebar reuses the reduced-transparency solid
  // gradient, mobile/workspace bars the solid --card token fill.
  assert.doesNotMatch(css, /(?:ifund-glass-sidebar|ifund-glass-card|ifund-mobile-nav|ifund-workspace-bar)[^}]*backdrop-filter:\s*blur/);
  assert.match(css, /html body \.ifund-glass-sidebar \{[^}]*linear-gradient\(158deg, #fafbff, #f0f5ff\)/s);
  assert.match(css, /html\.dark body \.ifund-glass-sidebar \{[^}]*linear-gradient\(167deg, #111c36, #0e1529\)/s);
  assert.match(css, /html body :is\(\.ifund-mobile-nav, \.ifund-mobile-header, \.ifund-workspace-bar\) \{[^}]*background: hsl\(var\(--card\)\);[^}]*backdrop-filter: none;/s);
  assert.match(css, /\.ifund-glass-card \{[^}]*linear-gradient\(160deg, #131C30, #0B1230\)/s);
  // Social card: solid bg-card, radial wash only, no blur.
  assert.doesNotMatch(src('styles-sacred-social.css'), /backdrop-filter\s*:/);
  // Campaign pages no longer tint nav surfaces (border/active only).
  const theme = src('styles/campaign-theme.css');
  assert.doesNotMatch(theme, /:is\(\.ifund-sidebar, \.ifund-drawer\) \{[^}]*background-image/s);
  assert.doesNotMatch(theme, /:is\(\.ifund-workspace-bar, \.ifund-mobile-header, \.ifund-mobile-nav\) \{[^}]*background-image/s);
  assert.match(theme, /ifund-nav-link\[aria-current="page"\][^}]*box-shadow: inset 3px 0/s);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(src('components/Layout.jsx'), /ifund-glass-sidebar/);
  assert.match(src('components/campaigns/CampaignCard.jsx'), /ifund-glass-card/);
});

test('sidebar collapses to icon rail, remembered, links keep names', () => {
  const l = src('components/Layout.jsx');
  assert.match(l, /ifund-sidebar-rail/);
  assert.match(l, /aria-expanded=\{!rail\}/);
  assert.match(l, /aria-label=\{accessible\}/);
  assert.match(src('styles-connected-interactions.css'), /\.ifund-rail \.ifund-nav-label/);
});

test('collapsible: remembered, hash opens, expand-all, content mounted', () => {
  const c = src('components/ui/CollapsibleSection.jsx');
  assert.match(c, /ifund-collapsible:/);
  assert.match(c, /hashchange/);
  assert.match(c, /ifund-collapsible-all/);
  assert.match(c, /aria-expanded=\{open\}/);
  assert.match(c, /hidden=\{!open\}/);
  assert.match(src('pages/MediaStudio.jsx'), /Expand all/);
});

test('game-feel timings: press 120ms, tabbar snap, sticky actions, bottom pill', () => {
  const css = src('styles-connected-interactions.css');
  assert.match(css, /transition: transform 120ms/);
  assert.match(css, /\.ifund-tabbar \{[^}]*overflow-x: auto;[^}]*scroll-snap-type: x proximity;/s);
  assert.match(css, /\.ifund-sticky-actions \{[^}]*position: sticky;/s);
  assert.match(css, /\.ifund-bottom-tab\[aria-current="page"\]/);
  assert.match(src('components/MobileBottomNav.jsx'), /ifund-bottom-tab/);
  assert.match(src('pages/CreateCampaign.jsx'), /ifund-sticky-actions/);
});

test('wording cuts landed; disclosures preserved in substance', () => {
  assert.match(src('pages/Home.jsx'), /Start with an idea\. Shape it into something real\./);
  assert.doesNotMatch(src('pages/Home.jsx'), /Start a campaign without a prompt/);
  // Disaster-relief honesty disclosure untouched.
  assert.match(src('pages/Home.jsx'), /not independently verified/);
  // Partner honesty: not confirmed partners.
  assert.match(src('pages/FundraisingPartners.jsx'), /not confirmed IFund partners/);
  assert.match(src('pages/ExternalFundingHub.jsx'), /donations stay on the original site/);
  // Finance disclosure substance kept.
  assert.match(src('pages/FinanceDashboard.jsx'), /Sandbox\/pending excluded/);
  assert.match(src('pages/PublicSubscriptionPlans.jsx'), /verified PayPal payment/);
});
