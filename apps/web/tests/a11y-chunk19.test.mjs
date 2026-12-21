import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 19: open-only buttons that open a modal dialog declared no
// aria-haspopup, so assistive tech did not announce that activating them
// opens a dialog. Each button below was traced to its target: a Radix
// Dialog (ui/dialog, role=dialog aria-modal via DialogPrimitive.Content),
// the Premium payment dialog (role="dialog" aria-modal="true"), or the
// mobile navigation drawer (role="dialog" aria-modal="true"). None of
// them uses DialogTrigger (which would add the attribute itself); all
// are plain buttons setting controlled open state. They now declare
// aria-haspopup="dialog" — conditionally where the same button does
// something else when checkout/donations are unavailable.
// Attribute-only: handlers, labels, and layout are unchanged.
// Inline expanding forms/panels are disclosures, not dialogs, and were
// deliberately left without aria-haspopup (Events creator/item forms,
// connection disconnect confirm, saved-card form, agent workspaces,
// media library, community create form); the Ask NEXUS panel is a
// dialog only in compact mode, so its launcher gets none either.

const cases = [
  // [file, exact opener snippet including the new attribute]
  ["components/Layout.jsx",
    '<button ref={menuButtonRef} onClick={(event) => { if (isTactileActivation(event)) hapticSurface(); setOpen(true); }} aria-haspopup="dialog" aria-expanded={open} aria-controls="mobile-menu"'],
  ["components/coach/PageTips.jsx",
    'onClick={() => setOpen(true)}\n        aria-haspopup="dialog"'],
  ["components/payments/PayPalDonateButton.jsx",
    '<button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}'],
  ["components/payments/PayPalDonateButton.jsx",
    'aria-haspopup="dialog"\n            onClick={() => { setOpen(false); setCheckoutOpen(true); }}'],
  ["components/payments/PlatformSupportHostedButton.jsx",
    '<button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}'],
  ["components/subscriptions/PremiumOpportunity.jsx",
    '<button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}'],
  ["pages/Donate.jsx",
    '<button type="button" aria-haspopup="dialog" onClick={() => setCampaignDialogOpen(true)}'],
  ["pages/Donate.jsx",
    '<button type="button" aria-haspopup="dialog" onClick={() => setSupportDialogOpen(true)}'],
  // Conditional: only a dialog opener while checkout is enabled / the
  // campaign can accept donations; otherwise it is disabled / scrolls.
  ["components/campaigns/CampaignFundingCard.jsx",
    'aria-haspopup={checkoutDisabled ? undefined : "dialog"}'],
  ["pages/CampaignDetail.jsx",
    'aria-haspopup={campaignCanDonate ? "dialog" : undefined}'],
];

for (const [file, snippet] of cases) {
  test(`dialog opener declares aria-haspopup in ${file}: ${snippet.slice(0, 60)}…`, () => {
    assert.ok(src(file).includes(snippet), `${file} missing: ${snippet}`);
  });
}

test("dialog targets really are modal dialogs", () => {
  assert.match(src("components/Layout.jsx"), /id="mobile-menu" role="dialog" aria-modal="true"/);
  assert.match(src("components/subscriptions/PremiumOpportunity.jsx"), /role="dialog" aria-modal="true" aria-labelledby="premium-payment-title"/);
  // Radix DialogContent renders DialogPrimitive.Content (role=dialog).
  assert.match(src("components/ui/dialog.jsx"), /<DialogPrimitive\.Content/);
  for (const file of [
    "components/coach/PageTips.jsx",
    "components/payments/PayPalDonateButton.jsx",
    "components/payments/PlatformSupportHostedButton.jsx",
    "pages/Donate.jsx",
    "pages/CampaignDetail.jsx",
  ]) {
    assert.match(src(file), /Dialog|DonationDialog/, `${file} no longer renders a dialog`);
  }
});

test("inline disclosures and the compact-only panel got no aria-haspopup", () => {
  for (const file of [
    "pages/Events.jsx",
    "components/connections/ConnectionDetailPanel.jsx",
    "components/subscriptions/SavedPaymentMethods.jsx",
    "pages/AgentsTeam.jsx",
    "pages/SocialFeedPage.jsx",
    "components/community/CommunityDirectory.jsx",
    "components/agents/GlobalAgentCompanion.jsx",
  ]) {
    assert.ok(!src(file).includes("aria-haspopup"), `${file} must not declare aria-haspopup`);
  }
});
