import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles/visual-redesign.css');
const dialog = read('../src/components/payments/CampaignDonationDialog.jsx');
const panel = read('../src/components/agents/AgentSidePanel.jsx');

/* Donate/Fueling sheet contrast repair 2026-12-20.
   Signed-in portrait: dark theme mixed a white header with dark
   controls (selected $25 dark-blue on dark navy, secure pill dark
   on dark, close X pale yellow on white); light theme readable.
   Root cause: global .dark remaps named surfaces/text but not the
   sheet's arbitrary hex colors. The sheet now carries one scoped
   plain-money-well token set; every pair below must be AA >= 4.5:1
   in both themes. Amounts/fees truth unchanged. */

function tokens(selector) {
  const start = css.indexOf(selector + ' {');
  assert.notEqual(start, -1, selector + ' block exists');
  const block = css.slice(start, css.indexOf('}', start));
  const out = {};
  for (const m of block.matchAll(/(--donate-[a-z-]+):\s*(#[0-9a-f]{6});/gi)) {
    out[m[1]] = m[2].toLowerCase();
  }
  return out;
}
function luminance(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS = [
  ['--donate-ink', '--donate-surface', 'body/title text on sheet'],
  ['--donate-muted', '--donate-surface', 'muted text on sheet'],
  ['--donate-accent', '--donate-surface', 'accent/headings on sheet'],
  ['--donate-ink', '--donate-well', 'summary/details text on well'],
  ['--donate-accent', '--donate-well', 'summary accent on well'],
  ['--donate-chip-ink', '--donate-chip-bg', 'unselected amount chip'],
  ['--donate-chip-selected-ink', '--donate-chip-selected-bg', 'selected amount chip ($25)'],
  ['--donate-pill-ink', '--donate-pill-bg', 'secure checkout pill'],
  ['--donate-close-ink', '--donate-close-bg', 'close X'],
  ['--donate-ink', '--donate-input-bg', 'amount/cover input text'],
  ['--donate-muted', '--donate-input-bg', 'input placeholder'],
];

for (const [name, selector] of [['light', '.ifund-donate-sheet'], ['dark', '.dark .ifund-donate-sheet']]) {
  test(`donate sheet tokens are AA >=4.5:1 in ${name} theme`, () => {
    const t = tokens(selector);
    for (const [fg, bg, label] of PAIRS) {
      assert.ok(t[fg] && t[bg], `${label}: tokens present (${fg} on ${bg})`);
      const r = ratio(t[fg], t[bg]);
      assert.ok(r >= 4.5, `${name} ${label}: ${t[fg]} on ${t[bg]} = ${r.toFixed(2)}:1 >= 4.5`);
    }
  });
}

test('sheet, header, pill and chips carry the scoped token classes', () => {
  assert.match(dialog, /className="ifund-donate-sheet flex max-h-/);
  assert.match(dialog, /className="ifund-donate-header space-y-3/);
  assert.match(dialog, /className="ifund-donate-secure-pill /);
  assert.match(dialog, /"ifund-donate-chip-selected min-h-11/);
  assert.match(dialog, /"ifund-donate-chip min-h-11/);
  // Dark header gradient never goes white; arbitrary hexes remapped.
  assert.match(css, /\.dark \.ifund-donate-sheet \.ifund-donate-header \{\s*background-image: linear-gradient\(to bottom, #16233c, #101a2e\);/);
  assert.match(css, /\.dark \.ifund-donate-sheet \[class~="text-\[#003087\]"\]/);
  assert.match(css, /\.dark \.ifund-donate-sheet \[class~="bg-\[#f9fbff\]"\]/);
  assert.match(css, /\.ifund-donate-sheet > button \{[^}]*opacity: 1;/s);
});

test('amounts/fees truth and payment logic are untouched by the repair', () => {
  assert.match(dialog, /useState\("25"\)/, 'default $25 chip unchanged');
  assert.match(dialog, /paymentQuoteCents\(gift, tip, "paypal", feeSchedule, coverCents\)/);
  assert.match(dialog, /Cover PayPal fees &amp; handling \(optional\)/);
  assert.match(dialog, /Station Support — Add 10% optional support/);
  assert.match(dialog, /checked=\{!sandboxMode&&support\}/, '10% support still unchecked by default');
});

test('ZENITH panel intro cannot be clipped by specialist chips', () => {
  // Flex column panel: only the messages region may shrink.
  assert.match(css, /\.ifund-agent-side-panel > \* \{ flex-shrink: 0; \}/);
  assert.match(css, /\.ifund-agent-side-panel > \.relative \{\s*flex-shrink: 1; min-height: 0;\s*\}/);
  assert.match(panel, /ifund-art-overlay-dark ifund-agent-panel-intro text-sm leading-relaxed/); // integrated over art 2026-12-20
  assert.match(panel, /<div className="shrink-0 px-4 pb-2"><AgentTeamRoster compact onDark\/><\/div>/);
});
