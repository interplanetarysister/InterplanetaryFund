import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const src = p => read('../src/' + p);

/* Slice B (2026-12-15): entry-field borders styled with decorative
   --border measured 1.19:1 light / 1.50:1 dark against background
   (WCAG 1.4.11 needs >=3:1). --input measures 4.51/4.72 light and
   4.13/3.60 dark (background/card); --ring focus 4.88 light / 13.52
   dark against background. Mobile --input 1.78/1.56 -> 3.88/3.40. */

function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
function luminance([r, g, b]) {
  const f = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function token(css, name, from = 0) {
  const m = css.slice(from).match(new RegExp(name + ':\\s*(\\d+(?:\\.\\d+)?) (\\d+(?:\\.\\d+)?)% (\\d+(?:\\.\\d+)?)%'));
  assert.ok(m, name + ' token present');
  return hslToRgb(+m[1], +m[2], +m[3]);
}

test('entry-field --input and focus --ring clear 3:1 in both themes', () => {
  const css = src('index.css');
  const darkAt = css.indexOf('.dark {');
  assert.ok(darkAt > 0);
  for (const [label, from] of [['light', 0], ['dark', darkAt]]) {
    const bg = token(css, '--background', from);
    const card = token(css, '--card', from);
    const input = token(css, '--input', from);
    const ring = token(css, '--ring', from);
    assert.ok(ratio(input, bg) >= 3, label + ' input vs background ' + ratio(input, bg).toFixed(2));
    assert.ok(ratio(input, card) >= 3, label + ' input vs card ' + ratio(input, card).toFixed(2));
    assert.ok(ratio(ring, bg) >= 3, label + ' ring vs background ' + ratio(ring, bg).toFixed(2));
    assert.ok(ratio(ring, card) >= 3, label + ' ring vs card ' + ratio(ring, card).toFixed(2));
  }
  // Fields that use the decorative border token get the input boundary.
  assert.match(css, /textarea\[class~="border-border"\],\nselect\[class~="border-border"\] \{\n  border-color: hsl\(var\(--input\)\);/);
  assert.match(css, /textarea:focus-visible,\nselect:focus-visible \{\n  outline: 2px solid hsl\(var\(--ring\)\);/);
});

test('mobile entry-field --input clears 3:1', () => {
  const css = src('mobile.css');
  const bg = token(css, '--background');
  const card = token(css, '--card');
  const input = token(css, '--input');
  assert.ok(ratio(input, bg) >= 3, 'mobile input vs background ' + ratio(input, bg).toFixed(2));
  assert.ok(ratio(input, card) >= 3, 'mobile input vs card ' + ratio(input, card).toFixed(2));
});

test('noscript shell copy matches live plans', () => {
  const html = read('../index.html');
  assert.doesNotMatch(html, /24-hour free trial/);
  assert.match(html, /Free: \$0/);
  assert.match(html, /Premium: \$4\.99\/month, \$49\.99\/year, or \$4\.99 once/);
  assert.match(html, /14-day free trial for new users on the monthly plan — payment method saved at PayPal, charged after the trial unless cancelled/);
  assert.match(html, /Unlimited: \$9\.99\/month or \$99\.99\/year/);
});

test('team history copy says context is on, not being connected', () => {
  const body = src('components/agents/TeamConversationHistory.jsx');
  assert.doesNotMatch(body, /being connected to your private shared team context/);
  assert.match(body, /Your private shared team context is on\./);
});
