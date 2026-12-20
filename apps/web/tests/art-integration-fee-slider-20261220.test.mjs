import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sliderCoverCents, paymentQuoteCents } from '../src/lib/paymentQuote.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../src/styles/visual-redesign.css');

/* Mikki 2026-12-20: (1) background/artwork was rendering as an
   additional image card instead of the intended integration space;
   (2) fee cover must be slide-to-choose, not typing. */

test('no Hubble placement is a bare separate image card', () => {
  const files = [
    '../src/pages/Home.jsx', '../src/components/home/HomeCampaignCards.jsx',
    '../src/pages/Dashboard.jsx', '../src/pages/Discover.jsx',
    '../src/pages/SocialFeedPage.jsx', '../src/pages/AgentsTeam.jsx',
    '../src/components/agents/AgentSidePanel.jsx', '../src/pages/AuthPage.jsx',
    '../src/pages/CampaignWorkspace.jsx', '../src/components/Layout.jsx',
  ];
  for (const f of files) {
    const src = read(f);
    // Self-closing HubbleArt = art with no integrated content.
    assert.doesNotMatch(src, /<HubbleArt[^>]*\/>/, f);
    assert.match(src, /ifund-art-integrated/, f);
  }
});

test('integrated frame sizes to content; overlay glass well inside', () => {
  assert.match(css, /\.ifund-art-integrated \.ifund-hubble-art-frame,[\s\S]*?height: auto; min-height: 7rem/);
  assert.match(css, /\.ifund-art-overlay \{[\s\S]*?position: relative; z-index: 1/);
  assert.match(css, /backdrop-filter: blur\(8px\)/);
  assert.match(css, /prefers-reduced-transparency/);
  // Credit remains a small visible line below the frame.
  const art = read('../src/components/cosmic/HubbleArt.jsx');
  assert.ok(art.indexOf('ifund-hubble-art-frame') < art.indexOf('ifund-hubble-credit'));
  assert.match(css, /\.ifund-hubble-credit \{[^}]*font-size: \.6875rem/);
});

test('fueling nature is a background layer, cover thumb unobstructed', () => {
  assert.match(css, /\.ifund-fueling-integrated \.ifund-fueling-backdrop \{[\s\S]*?position: absolute; inset: 0/);
  for (const f of ['../src/pages/Donate.jsx', '../src/components/payments/CampaignDonationDialog.jsx']) {
    const src = read(f);
    assert.match(src, /ifund-fueling-integrated/, f);
    assert.match(src, /ifund-fueling-overlay/, f);
    assert.doesNotMatch(src, /fueling-backdrop" style=\{\{[^}]*height: 128/, f);
    assert.match(src, /object-contain/, f); // cover whole, never cropped/altered
  }
});

function lum(hex) {
  const c = hex.replace('#', '').match(/../g).map(h => parseInt(h, 16) / 255)
    .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('overlay wells AA both themes (near-opaque over any art)', () => {
  // Light well hsl(var(--card)/.94) ~ white, dark rgb(19 28 48/.94),
  // dark-overlay rgb(11 18 38/.88); worst case art behind is pure
  // white/black, blended at the stated alpha.
  const blend = (fg, alpha, bg) => '#' + [0, 2, 4].map(i =>
    Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha +
      parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('');
  assert.ok(ratio('#1e293b', blend('ffffff', .94, '000000')) >= 4.5, 'light well ink');
  assert.ok(ratio('#eef4ff', blend('131c30', .94, 'ffffff')) >= 4.5, 'dark well ink');
  assert.ok(ratio('#e8eef6', blend('0b1226', .88, 'ffffff')) >= 4.5, 'dark overlay ink');
  assert.ok(ratio('#dbeafe', blend('0b1226', .88, 'ffffff')) >= 4.5, 'dark overlay muted');
});

test('fee cover: slider only, no typing anywhere', () => {
  for (const f of [
    '../src/components/payments/CampaignDonationDialog.jsx',
    '../src/components/payments/PlatformSupportDonationDialog.jsx',
    '../src/components/subscriptions/PremiumOneTimeCheckout.jsx',
  ]) {
    const src = read(f);
    assert.match(src, /<FeeCoverSlider/, f);
    assert.doesNotMatch(src, /Cover amount \(USD/, f);
    assert.doesNotMatch(src, /coverInput|Leave blank to cover/, f);
    assert.match(src, /sliderCoverCents\(coverChoice, ?suggestedFee\)/, f);
    assert.match(src, /PayPal fees &amp; handling/, f); // itemized line stays
  }
  const slider = read('../src/components/payments/FeeCoverSlider.jsx');
  assert.match(slider, /type="range" min="0" max=\{suggestedFee\} step="1"/);
  assert.match(slider, /aria-valuetext=\{`\$.*of \$/);
  assert.match(slider, /Slide to choose fee cover/);
  assert.match(css, /\.ifund-fueling-slider \{ min-height: 44px; \}/);
});

test('slider cover math: full pre-selected, capped, total follows', () => {
  const fee = 101; // e.g. 2.89% + $0.29 on ~$25
  assert.equal(sliderCoverCents(null, fee), fee);
  assert.equal(sliderCoverCents(0, fee), 0);
  assert.equal(sliderCoverCents(50, fee), 50);
  assert.equal(sliderCoverCents(9999, fee), fee, 'never above full fee');
  assert.equal(sliderCoverCents(-5, fee), 0);
  assert.equal(sliderCoverCents(null, null), null, 'schedule unknown');
  const sched = { percent: 2.89, fixedCents: 29 };
  const full = paymentQuoteCents(2500, 0, 'paypal', sched, sliderCoverCents(null, 101));
  const half = paymentQuoteCents(2500, 0, 'paypal', sched, sliderCoverCents(50, 101));
  const zero = paymentQuoteCents(2500, 0, 'paypal', sched, sliderCoverCents(0, 101));
  assert.equal(full.totalCents, 2601);
  assert.equal(half.totalCents, 2550);
  assert.equal(zero.totalCents, 2500);
  // Optional 10% support stays separate and unchecked by default.
  const dialog = read('../src/components/payments/CampaignDonationDialog.jsx');
  assert.match(dialog, /const \[support,setSupport\]=useState\(false\)/);
  assert.doesNotMatch(dialog, /IFUND_PAYOUT_EXECUTION_ENABLED/);
});
