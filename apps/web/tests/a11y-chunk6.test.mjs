import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 6 (956th tab-pattern scan): 13 role="tablist" surfaces exist.
// Nine use the shared WAI-ARIA keyboard pattern (lib/tablistKeyboard.mjs:
// ArrowRight/ArrowLeft/Home/End, automatic activation, roving tabindex)
// and AnalyticsCenter implements its own equivalent. Help, Institutions
// (Grants & Opportunities) and CampaignWorkspace promised the tab pattern
// (role="tab", aria-selected, aria-controls, tabpanels) but had no arrow-key
// handler, no roving tabindex and no data-tab-id, so keyboard users had to
// Tab through every tab and arrow keys did nothing. Fix mirrors the nine:
// shared handler on the tablist, data-tab-id + roving tabIndex on each tab.
// No copy, layout, or click behaviour change; CampaignWorkspace arrow
// selection goes through the same switchTab save-on-switch guard as click.

const PAGES = [
  ["pages/Help.jsx", "Help Center sections", "help-tab-"],
  ["pages/Institutions.jsx", "Grants and opportunities sections", "grants-tab-"],
  ["pages/CampaignWorkspace.jsx", "Campaign workspace sections", "workspace-tab-"],
];

for (const [path, label, idPrefix] of PAGES) {
  test(`${path} tablist uses shared keyboard pattern`, () => {
    const page = src(path);
    assert.match(page, /import \{ handleTablistKeyDown \} from "@\/lib\/tablistKeyboard\.mjs";/);
    assert.match(
      page,
      new RegExp(`role="tablist" aria-label="${label}"[^>]*onKeyDown=\\{`),
    );
    assert.match(page, /data-tab-id=\{item\.id\}/);
    assert.match(page, /tabIndex=\{tab === item\.id \? 0 : -1\}/);
    // Existing tab semantics stay intact.
    assert.match(page, new RegExp(`role="tab" id=\\{\`${idPrefix}`));
    assert.match(page, /aria-selected=\{tab === item\.id\}/);
  });
}

test("CampaignWorkspace arrow selection keeps the save-on-switch guard", () => {
  const page = src("pages/CampaignWorkspace.jsx");
  assert.match(page, /onKeyDown=\{\(e\) => handleTablistKeyDown\(e, \(id\) => void switchTab\(id\)\)\}/);
  assert.match(page, /onClick=\{\(\) => void switchTab\(item\.id\)\}/);
});

test("shared helper premise: arrows/Home/End, focus follows selection", () => {
  const helper = src("lib/tablistKeyboard.mjs");
  assert.match(helper, /"ArrowRight", "ArrowLeft", "Home", "End"/);
  assert.match(helper, /target\.dataset\.tabId/);
  assert.match(helper, /target\.focus\(\)/);
});
