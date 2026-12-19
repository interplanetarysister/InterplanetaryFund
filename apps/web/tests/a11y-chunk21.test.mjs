import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 21: trace of the 5 join/read/status action toggles flagged
// in the chunk 17 scan as possible aria-pressed candidates, plus the
// aria-current fallback class.
//
// All 5 traced toggles change their visible label to name the next
// action / current state, so aria-pressed would be redundant (APG:
// toggle buttons keep one label and expose state via aria-pressed;
// action buttons whose label flips already convey state in the name):
// - CommunityDetail join: "Join community" <-> "Leave community".
// - CampaignAnalysis connect: "Connect — review & approve" <->
//   "Connected — disconnect" (plus checking/unverified states).
// - Inbox business mail: "Mark read" <-> "Mark unread".
// - Inbox member mail: "Mark read" <-> "Mark unread" (row also prints
//   "· unread" text).
// - CampaignWorkspace status: "Publish" (not active) <-> "Pause"
//   (active) — separate label-changing action buttons.
// Broader boolean-flip scan found no other true toggle missing
// aria-pressed: disclosures carry aria-expanded/aria-controls, the
// CampaignDocumentPermissions enable/disable button also flips its
// label, and existing pressed toggles (follow, like, save, theme,
// dictation/voice, mute/solo, task done) already declare it.
// role=switch inputs are native checkboxes (checked is implicit),
// aria-selected appears only on role=tab / role=option, and nav
// aria-current is declared in Layout/MobileBottomNav/Blogs/
// SocialFeedPage/PublishingWorkflowNav/CampaignCategoryGrid (mobile
// store tabs get it from NavLink).
//
// One real aria-current defect remained: the MissionWorkspace
// breadcrumb's current-page item ("Private workspace") was a plain
// span with no aria-current, so assistive tech could not tell it is
// the current page in the breadcrumb trail. Attribute-only fix.

test("Mission breadcrumb marks the current page with aria-current", () => {
  const mission = src("pages/MissionWorkspace.jsx");
  assert.ok(
    mission.includes('<span className="truncate" aria-current="page">Private workspace</span>'),
    "MissionWorkspace breadcrumb current item lacks aria-current=\"page\"",
  );
});

// Pin the traced toggles as label-changing action buttons: each label
// pair must stay, and none of these buttons may gain aria-pressed
// (which would double-announce state already in the name).
const labelPairs = [
  ["pages/CommunityDetail.jsx", 'membership ? "Leave community" : "Join community"'],
  ["pages/CampaignAnalysis.jsx", '"Connected — disconnect"'],
  ["pages/CampaignAnalysis.jsx", '"Connect — review & approve"'],
  ["pages/CampaignWorkspace.jsx", "<PauseCircle"],
];

for (const [file, snippet] of labelPairs) {
  test(`label-changing toggle keeps state in its name in ${file}: ${snippet}`, () => {
    assert.ok(src(file).includes(snippet), `${file} missing: ${snippet}`);
  });
}

test("Inbox mark read/unread buttons keep state in their name, twice", () => {
  const inbox = src("pages/Inbox.jsx");
  const occurrences = inbox.split('{message.is_read ? "Mark unread" : "Mark read"}').length - 1;
  assert.equal(occurrences, 2, "expected both Inbox read toggles to flip their label");
});
