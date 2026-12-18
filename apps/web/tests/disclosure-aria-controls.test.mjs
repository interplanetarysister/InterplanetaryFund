import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// Disclosure toggles that announce aria-expanded must also name the panel
// they control (aria-controls), and that panel must carry the matching id,
// so assistive tech can move from the toggle to the revealed content.
// Repeated components scope the id with useId or the row's own id so two
// mounted instances never duplicate an id.
const cases = [
  ["components/agents/PulseApplicationPreparation.jsx", /aria-controls=\{panelId\}/, /id=\{panelId\}/],
  ["components/campaigns/ExternalCampaignHandoff.jsx", /aria-controls=\{panelId\}/, /id=\{panelId\}/],
  ["components/community/CommunityDirectory.jsx", /aria-controls="community-group-create-form"/, /id="community-group-create-form"/],
  ["components/planets/PlanetButton.jsx", /aria-controls=\{panelId\}/, /id=\{panelId\}/],
  ["components/support/SupportConversation.jsx", /aria-controls=\{"support-conversation-" \+ ticketId\}/, /id=\{"support-conversation-" \+ ticketId\}/],
  ["pages/AgentsTeam.jsx", /aria-controls="agents-specialist-workspace"/, /id="agents-specialist-workspace"/],
  ["pages/AgentsTeam.jsx", /aria-controls="agents-writing-workspace"/, /id="agents-writing-workspace"/],
  ["pages/FinanceDashboard.jsx", /aria-controls=\{"finance-documents-"\+c\.campaign_id\}/, /id=\{"finance-documents-"\+c\.campaign_id\}/],
  ["pages/MyCampaigns.jsx", /aria-controls=\{"campaign-documents-"\+campaign\.id\}/, /id=\{"campaign-documents-"\+campaign\.id\}/],
  ["components/Layout.jsx", /aria-controls="ifund-desktop-sidebar"/, /id="ifund-desktop-sidebar"/],
];

for (const [file, controls, panel] of cases) {
  test(`${file} pairs its disclosure toggle with its panel (${controls})`, () => {
    const code = src(file);
    assert.match(code, controls, "toggle must carry aria-controls");
    assert.match(code, panel, "panel must carry the matching id");
  });
}

test("CommunityDirectory both create-group toggles control the same form", () => {
  const code = src("components/community/CommunityDirectory.jsx");
  assert.equal(code.match(/aria-controls="community-group-create-form"/g)?.length, 2);
});

test("PlanetButton both planet toggles control their panels", () => {
  const code = src("components/planets/PlanetButton.jsx");
  assert.equal(code.match(/aria-controls=\{panelId\}/g)?.length, 2);
});

test("PlanetPurchase inline panel is a region, not a modal dialog", () => {
  const code = src("components/planets/PlanetButton.jsx");
  // The buy panel renders inline with no focus trap or aria-modal, so
  // role="dialog" would promise modal behaviour it does not provide.
  assert.doesNotMatch(code, /role="dialog"/);
  assert.match(code, /role="region" aria-label="Buy planets"/);
});
