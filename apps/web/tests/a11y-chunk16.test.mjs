import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 16: aria-controls pairing for the 12 disclosure toggles
// chunk 15 gave aria-expanded. Their panels carried no ids, so assistive
// tech could announce expanded/collapsed but not which element the toggle
// controls. Each panel now carries an id derived from React useId (these
// components repeat or may mount more than once, so a static id would
// duplicate; SocialPostList and PostAccessibilityEditor reuse the useId
// they already had) and its toggle declares aria-controls with the same
// expression. Attribute/id-only except two wrapper divs where the panel
// had no single root element: HackathonTracker (fragment) and
// SocialFeedPage (three-way ternary, wrapper rendered only while open so
// the closed layout gains no empty spacing child). Events reuses
// creatorPanelId for the create section and the owner edit section: the
// two views return early and never render together.
// Excluded after manual tracing: the Events "Edit event details" open-only
// button (no aria-expanded yet; separate candidate class).
const cases = [
  ["components/SocialPostList.jsx", "setReportOpen(v => !v)", 'descriptionId+"-report"'],
  ["mobile/MobileStoreCampaign.jsx", "setReporting(x=>!x)", "reportPanelId"],
  ["pages/HackathonTracker.jsx", "setShowReport(x=>!x)", "reportPanelId"],
  ["pages/Events.jsx", "setShowItemForm(!showItemForm)", "itemFormPanelId"],
  ["pages/Events.jsx", "setShowCreator(v=>!v)", "creatorPanelId"],
  ["components/agents/EditorialAgentQueue.jsx", "setOpen(v=>!v)", "reviewsPanelId"],
  ["components/campaigns/PrepublicationGate.jsx", "setPreview(v=>!v)", 'panelId+"-punctuation"'],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewDuplication(v=>!v)", 'panelId+"-duplication"'],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewCampaign(v=>!v)", 'panelId+"-campaign-punctuation"'],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewCampaignRedundancy(v=>!v)", 'panelId+"-campaign-redundancy"'],
  ["components/media/PostAccessibilityEditor.jsx", "setPreview(v=>!v)", "uid+'-preview'"],
  ["pages/SocialFeedPage.jsx", "onClick={toggleLibrary}", "libraryPanelId"],
];

// Opening tag of every <button> in the source, respecting {} nesting so
// a ">" inside an onClick arrow body does not end the tag early.
function buttonTags(code) {
  const tags = [];
  for (const match of code.matchAll(/<button\b/g)) {
    let depth = 0;
    let end = match.index;
    while (end < code.length) {
      const char = code[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
      end += 1;
    }
    tags.push(code.slice(match.index, end + 1));
  }
  return tags;
}

for (const [file, handler, idExpr] of cases) {
  test(`${file} ${handler} toggle aria-controls its panel id`, () => {
    const code = src(file);
    const tag = buttonTags(code).find((candidate) => candidate.includes(handler));
    assert.ok(tag, `toggle button not found in ${file} for ${handler}`);
    assert.ok(
      tag.includes(`aria-controls={${idExpr}}`),
      `disclosure toggle lacks aria-controls={${idExpr}}: ${tag}`,
    );
    assert.ok(
      code.includes(`id={${idExpr}}`),
      `panel lacks id={${idExpr}} in ${file}`,
    );
  });
}
