import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// Queued a11y repairs from the audit-repair loop scans (921st-943rd):
// unlabeled videos, silent loading/not-found states, missing link focus
// ring, table header scope, payment small text, and form-input semantics
// (search type, URL autocorrect guards, number inputMode, recipient
// autoComplete). Each assertion pins one repaired site.

test("Inbox recipient input opts out of autoComplete", () => {
  assert.match(src("pages/Inbox.jsx"), /type="email"[^>]*autoComplete="off"/);
});

test("CampaignDetail videos are labeled and loading/not-found announce", () => {
  const code = src("pages/CampaignDetail.jsx");
  const visual = src("components/campaigns/CampaignVisual.jsx");
  assert.match(visual, /playsInline[^>]*aria-label=\{`Video for \$\{campaign\.title\}`\}/);
  assert.match(code, /<video key=\{i\}[^>]*aria-label=\{`\$\{displayed\.title\} video \$\{i \+ 1\}`\}/);
  assert.match(code, /role="status"[^>]*>Campaign not found\./);
  assert.match(code, /role="status"[^>]*><Loader2[^>]*\/><span className="sr-only">Loading campaign…<\/span>/);
  assert.match(visual, /loading=\{compact \? "lazy" : "eager"\} fetchpriority=\{compact \? undefined : "high"\}/);
});

test("MediaStudio selected-video preview is labeled", () => {
  assert.match(src("pages/MediaStudio.jsx"), /<VideoWithSoundtrack externalVideoRef=\{videoRef\}[^>]*label=\{`Preview of \$\{selected\.name\}`\}/);
});

test("plain links get the branded focus-visible ring", () => {
  assert.match(src("index.css"), /button:focus-visible, a:focus-visible,/);
});

test("data tables carry scope=col headers and sr-only captions", () => {
  const cases = [
    ["components/agents/OwnerRefundTrends.jsx", 5, "Monthly captures and referenced refunds by campaign"],
    ["pages/AdminFinance.jsx", 7, "PayPal platform donations and merchant receipts"],
    ["pages/Discover.jsx", 5, "Campaign comparison"],
  ];
  for (const [file, cols, caption] of cases) {
    const code = src(file);
    assert.equal(code.match(/<th scope="col"/g)?.length, cols, file);
    assert.ok(code.includes(`<caption className="sr-only">${caption}</caption>`), file);
  }
});

test("mobile campaign hero names the campaign and loads eagerly", () => {
  assert.match(src("mobile/MobileStoreCampaign.jsx"), /alt=\{campaign\.title\} loading="eager" fetchpriority="high"/);
});

test("payment trust and warning lines render at text-xs minimum", () => {
  for (const file of [
    "components/payments/CampaignDonationDialog.jsx",
    "components/payments/PlatformSupportDonationDialog.jsx",
    "components/payments/PayPalDonateButton.jsx",
    "components/payments/PlatformSupportHostedButton.jsx",
    "components/campaigns/CampaignFundingCard.jsx",
  ]) {
    assert.ok(!src(file).includes("text-[11px]"), file);
  }
});

test("search fields use type=search", () => {
  assert.match(src("pages/Atlas.jsx"), /<input type="search" value=\{query\}/);
  assert.match(src("mobile/MobileStoreEvents.jsx"), /<input type="search" value=\{search\}/);
});

test("URL inputs guard against mobile autocorrect", () => {
  const files = [
    "components/connections/ConnectionDetailPanel.jsx",
    "components/connections/PublishComposer.jsx",
    "pages/AdminStudio.jsx",
    "pages/CampaignWorkspace.jsx",
    "pages/CreateCampaign.jsx",
    "pages/ExternalFundingHub.jsx",
    "pages/SponsorWithIFund.jsx",
    "pages/AIVideoStudio.jsx",
    "pages/Events.jsx",
    "pages/MediaStudio.jsx",
  ];
  for (const file of files) {
    const code = src(file);
    const urlInputs = code.match(/type="url"/g)?.length ?? 0;
    // Chunk 10: ConnectionDetailPanel's own-page-link field declares
    // autoComplete="url" (once; it was a duplicate prop) — the exact
    // autoComplete per file is pinned in a11y-chunk10.test.mjs.
    const guarded = code.match(/autoComplete="(?:off|url)" autoCapitalize="off" spellCheck=\{false\}/g)?.length ?? 0;
    assert.equal(guarded, urlInputs, `${file}: every type=url input needs the autocorrect guard`);
  }
});

test("number inputs declare their inputMode", () => {
  assert.match(src("pages/WithdrawalVerification.jsx"), /<input type="number" inputMode="decimal"/);
  assert.match(src("components/subscriptions/EditorialFeaturing.jsx"), /<input type="number" inputMode="numeric"/);
});
