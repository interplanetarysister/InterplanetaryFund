import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  captionWithDonationLink, donationCtaForEntry, draftFromImportedPage,
  draftFromText, inferCategory, pickDonationCampaign, stripSiteSuffix,
  validateImportUrl,
} from "../src/lib/donationPage.mjs";
import { injectShareMeta, parseShareRoute, shareMetaForRow } from "../src/lib/shareMetaServer.mjs";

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

test("category inferred from supplied words, editable classification only", () => {
  assert.equal(draftFromText("Help our neighborhood animal shelter pantry stock pet food for local families. Goal $500.").category, "animals");
  assert.equal(inferCategory("Launch our small business bakery shop"), "business");
  assert.equal(inferCategory("something entirely unspecified here"), "other");
});

test("import carries goal/category, strips site suffix (proof defects)", () => {
  const html = `<html><head>
    <meta property="og:site_name" content="Interplanetary Fund">
    <meta property="og:title" content="Help Our Bakery Grow — Interplanetary Fund">
    <meta property="og:description" content="A neighborhood bakery expanding its kitchen.">
    <meta property="ifund:goal_amount" content="5000">
    <meta property="ifund:category" content="business">
    </head><body></body></html>`;
  const draft = draftFromImportedPage(html, "https://interplanetaryfund.com/campaign/x");
  assert.equal(draft.title, "Help Our Bakery Grow");
  assert.equal(draft.goal_amount, "5000");
  assert.equal(draft.category, "business");
  assert.equal(stripSiteSuffix("Save Cats | GoFundMe"), "Save Cats");
  const ld = draftFromImportedPage(`<html><head><meta property="og:title" content="Shelter Fund">
    <meta property="og:description" content="Food for rescued cats.">
    <script type="application/ld+json">{"@type":"WebPage","goalAmount":2500,"category":"animals"}</script>
    </head></html>`, "https://example.org/fund");
  assert.equal(ld.goal_amount, "2500");
  assert.equal(ld.category, "animals");
  const bodyGoal = draftFromImportedPage(`<html><head><meta property="og:title" content="Bakery Fund">
    <meta property="og:description" content="Our business needs a new oven.">
    </head><body><p>We are raising toward a $5,000 goal this spring.</p></body></html>`,
    "https://example.org/bakery");
  assert.equal(bodyGoal.goal_amount, "5000");
  assert.equal(bodyGoal.category, "business");
});

test("IFund share meta carries public goal/category for import", () => {
  const route = parseShareRoute(`/campaign/${ID}`);
  const meta = shareMetaForRow(route, {
    id: ID, status: "active", title: "Bakery Fund", summary: "Grow.",
    goal_amount: 5000, category: "business",
  });
  const html = injectShareMeta("<html><head><title>x</title></head><body></body></html>", meta);
  assert.match(html, /ifund:goal_amount" content="5000"/);
  assert.match(html, /ifund:category" content="business"/);
  assert.equal(shareMetaForRow(route, { id: ID, status: "draft", title: "Secret" }), null);
});

test("owner draft preview + visible caption + composer prefill wiring", () => {
  const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
  const detail = read("../src/pages/CampaignDetail.jsx");
  assert.match(detail, /loadOwnerCampaign\(authClient\(\), id\)/);
  assert.match(detail, /Private \{campaign\.status\} preview — only you can see this/);
  assert.match(detail, /preview_only: own\.status !== "active"/);
  const gen = read("../src/pages/GenerateDonationPage.jsx");
  assert.match(gen, /aria-label="Share caption" readOnly/);
  assert.match(gen, /Share caption copied/);
  const studio = read("../src/pages/MediaStudio.jsx");
  assert.match(studio, /captionLinkApplied/);
  assert.match(studio, /setCaption\(\(current\) => captionWithDonationLink\(current, donationUrl/);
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
