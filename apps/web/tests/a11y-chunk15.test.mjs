import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 15: disclosure toggles missing aria-expanded. These buttons
// flip a boolean that conditionally renders a panel/form/preview directly
// below them, but none declared aria-expanded, so assistive tech got no
// expanded/collapsed state (several keep the same visible label in both
// states, e.g. "Report", "Add item", "Create event"). Each toggle now
// declares aria-expanded={state} bound to the same boolean its handler
// flips. Attribute-only: no handler, copy, layout, or panel change, and
// no aria-controls added because these panels carry no ids (several are
// repeated components, so a static id would duplicate).
// Excluded after manual tracing: membership/status/read toggles
// (CampaignAnalysis toggleJoin, CommunityDetail toggle, CampaignWorkspace
// toggleStatus, Inbox toggleMemberMailRead), tabs, and toggles already
// declaring aria-expanded/aria-pressed.
const cases = [
  ["components/SocialPostList.jsx", "setReportOpen(v => !v)", "reportOpen"],
  ["mobile/MobileStoreCampaign.jsx", "setReporting(x=>!x)", "reporting"],
  ["pages/HackathonTracker.jsx", "setShowReport(x=>!x)", "showReport"],
  ["pages/Events.jsx", "setShowItemForm(!showItemForm)", "showItemForm"],
  ["pages/Events.jsx", "setShowCreator(v=>!v)", "showCreator"],
  ["components/agents/EditorialAgentQueue.jsx", "setOpen(v=>!v)", "open"],
  ["components/campaigns/PrepublicationGate.jsx", "setPreview(v=>!v)", "preview"],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewDuplication(v=>!v)", "previewDuplication"],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewCampaign(v=>!v)", "previewCampaign"],
  ["components/campaigns/PrepublicationGate.jsx", "setPreviewCampaignRedundancy(v=>!v)", "previewCampaignRedundancy"],
  ["components/media/PostAccessibilityEditor.jsx", "setPreview(v=>!v)", "preview"],
  ["pages/SocialFeedPage.jsx", "onClick={toggleLibrary}", "libraryOpen"],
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

for (const [file, handler, state] of cases) {
  test(`${file} ${handler} toggle declares aria-expanded={${state}}`, () => {
    const tag = buttonTags(src(file)).find((candidate) => candidate.includes(handler));
    assert.ok(tag, `toggle button not found in ${file} for ${handler}`);
    assert.ok(
      tag.includes(`aria-expanded={${state}}`),
      `disclosure toggle lacks aria-expanded={${state}}: ${tag}`,
    );
  });
}
