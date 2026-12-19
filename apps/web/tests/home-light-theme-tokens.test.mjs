import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const home = read('../src/pages/Home.jsx');
const stageKit = read('../src/components/ui/StageKit.jsx');

/* Homepage invisible-text defect (2026-11-25, found by a wide-desktop live
   check): the "How IFund helps" headings rendered white on white in light
   mode, the default. Root cause: the Home wrapper sets text-white, while
   .ifund-public paints a LIGHT pastel background in light mode
   (styles/ifund-next-cosmic.css) that overrides the wrapper's bg-[#080c18].
   The hero stays dark through its own inline gradient, but the section below
   it sits on the light background while inheriting white text and using
   hardcoded dark classes. These tests pin the token-based surfaces so the
   section stays readable in both themes. Only the section below the hero is
   scoped here — the hero's own cyan/slate classes are correct on its dark
   gradient and must not be swept up in the ban. */

const sectionStart = home.indexOf('aria-label="How IFund helps"');
const sectionEnd = home.indexOf('<LegalFooter', sectionStart);
const belowHero = home.slice(sectionStart, sectionEnd);

test('Home "How IFund helps" section uses theme tokens, not hardcoded dark classes', () => {
  assert.notEqual(sectionStart, -1, 'the How IFund helps section exists');
  assert.notEqual(sectionEnd, -1, 'the section ends before LegalFooter');
  for (const banned of ['bg-white/[.04]', 'border-white/10', 'text-slate-300', 'text-cyan-300', 'text-cyan-200']) {
    assert.doesNotMatch(belowHero, new RegExp(banned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `section below the hero must not use ${banned}`);
  }
  // Cards extracted into StepLinkCard (StageKit, 2026-12-17): token
  // contract follows the component; Home slice keeps the banned-class ban.
  assert.match(belowHero, /<StepLinkCard /, 'section renders StepLinkCard step cards');
  assert.match(stageKit, /border border-border bg-card/, 'cards use the card/border tokens');
  assert.match(stageKit, /text-lg font-semibold text-foreground/, 'headings use the foreground token');
  assert.match(stageKit, /text-sm leading-relaxed text-muted-foreground/, 'body uses the muted token');
  assert.match(belowHero, /text-primary/, 'primary link uses the theme primary');
  assert.doesNotMatch(stageKit, /bg-white\/\[\.04\]|border-white\/10|text-slate-300/, 'step card has no hardcoded dark surface/text');
});

test('Home hero keeps its dark treatment and copy', () => {
  assert.match(home, /ifund-public ifund-eclipse-deck relative min-h-dvh bg-\[#080c18\] text-white/, 'wrapper keeps the dark Eclipse Deck treatment');
  assert.match(home, /ifund-eclipse/, 'hero keeps its own dark eclipse backdrop');
  assert.match(home, /What if <span className="brand-gradient-text">anything<\/span> were possible\?/, 'hero headline is preserved');
  assert.match(home, /Start with an idea/, 'section heading copy is preserved');
  assert.match(home, /Make it your own/, 'section heading copy is preserved');
  assert.match(home, /Grow with support/, 'section heading copy is preserved');
  assert.match(home, />Our story </, 'story link copy is preserved');
  assert.match(home, /Fundraising partners/, 'partners link copy is preserved');
  assert.match(home, />Warp Plans<\/Link>/, 'Warp Plans link copy is preserved');
});
