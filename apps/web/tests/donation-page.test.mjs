import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  captionWithDonationLink, donationCtaForEntry, draftFromImportedPage,
  draftFromText, pickDonationCampaign, validateImportUrl,
} from "../src/lib/donationPage.mjs";

const ID = "a68d9e32-3077-4d2b-82c4-0555f8da623e";

test("text input generates an editable draft from the user's words only", () => {
  const draft = draftFromText("Help stock the neighborhood pantry with pet food. We need $500 for supplies this winter.");
  assert.ok(draft.title.length > 3);
  assert.equal(draft.goal_amount, "500");
  assert.match(draft.story, /pet food/);
  assert.equal(draftFromText("too short"), null);
});

test("import extracts public metadata with provenance, no invented goal", () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Save the Shelter &amp; Cats">
    <meta property="og:description" content="Our shelter needs food and medicine for rescued cats.">
    <meta property="og:image" content="https://example.org/cover.jpg"></head></html>`;
  const draft = draftFromImportedPage(html, "https://www.gofundme.com/f/example");
  assert.equal(draft.title, "Save the Shelter & Cats");
  assert.equal(draft.goal_amount, "");
  assert.equal(draft.cover_image_url, "https://example.org/cover.jpg");
  assert.match(draft.provenance, /owner's permission/);
});

test("import URL guard rejects private/non-https targets", () => {
  for (const bad of ["http://example.org/x", "https://localhost/x", "https://127.0.0.1/x",
    "https://192.168.1.1/x", "https://user:pass@example.org/x", "not a url"])
    assert.equal(validateImportUrl(bad), null, bad);
  assert.ok(validateImportUrl("https://www.gofundme.com/f/example"));
});

test("generated-content captions carry the donation link exactly once", () => {
  const url = `https://interplanetaryfund.com/campaign/${ID}`;
  const once = captionWithDonationLink("New artwork!", url, "Pantry Fund");
  assert.match(once, /Support Pantry Fund:/);
  assert.equal(captionWithDonationLink(once, url, "Pantry Fund"), once);
  assert.equal(captionWithDonationLink("hi", ""), "hi");
});

test("donation campaign pick prefers active, feed CTA resolves real ids only", () => {
  const picked = pickDonationCampaign([
    { id: ID, status: "draft" },
    { id: "ac68f0a7-5e39-4834-b8c6-a39f2b1a53ca", status: "active" },
    { id: "nope", status: "active" },
  ]);
  assert.equal(picked.status, "active");
  assert.equal(donationCtaForEntry({ type: "campaign-media", id: `campaign-${ID}` }).href, `/campaign/${ID}`);
  assert.equal(donationCtaForEntry({ type: "social-post", body: `see /campaign/${ID}` }).label, "Donate");
  assert.equal(donationCtaForEntry({ type: "social-post", body: "no link" }), null);
  assert.equal(donationCtaForEntry({ type: "campaign-media", id: "campaign-fake" }), null);
});

test("wiring: route, generator, feed Donate, studio caption link", () => {
  const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../src/App.jsx"), /\/donation-page/);
  assert.match(read("../src/pages/GenerateDonationPage.jsx"), /saveOwnerCampaign/);
  assert.match(read("../src/pages/GenerateDonationPage.jsx"), /nothing publishes without you/i);
  assert.match(read("../src/components/SocialPostList.jsx"), />Donate</);
  assert.match(read("../src/pages/MediaStudio.jsx"), /captionWithDonationLink\(caption, donationUrl/);
  assert.match(read("../src/pages/MediaStudio.jsx"), /Generate one/);
  assert.match(read("../../../worker/index.js"), /\/api\/donation-page\/import/);
  assert.match(read("../../../worker/donationPageImport.js"), /authenticatedUser/);
});
