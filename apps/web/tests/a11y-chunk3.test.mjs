import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 3 (928th form-error association + 930th heading promotion):
// errors were announced via role="alert" but never tied to their field,
// and SupportTickets rendered an h2 title on its standalone route while
// CampaignDetail section headings skipped h2 under the campaign h1.

test("AuthPage ties known field errors to their inputs", () => {
  const code = src("pages/AuthPage.jsx");
  assert.match(code, /id="auth-form-error" role="alert"/);
  assert.match(code, /id="auth-guest-error" role="alert"/);
  assert.match(code, /aria-describedby=\{guestError \? "auth-guest-error" : undefined\}/);
  // Only unambiguous messages mark a field invalid; generic credential
  // failures stay form-level (form describedby) rather than blaming a field.
  assert.match(code, /error === "Your passwords do not match\." \? "auth-confirm-password"/);
  assert.match(code, /aria-describedby=\{error \? "auth-form-error" : undefined\}/);
  for (const id of ["auth-email", "auth-password", "auth-confirm-password", "auth-native-code", "auth-recovery-code", "auth-new-password"]) {
    assert.ok(code.includes(`id="${id}"`), id);
    assert.ok(code.includes(`fieldErrorProps("${id}")`) || code.includes(`errorFieldId === "${id}"`), `${id} invalid wiring`);
  }
  assert.match(code, /"aria-errormessage": "auth-form-error"/);
  // Native code keeps its hint alongside the error reference.
  assert.match(code, /"native-confirmation-hint auth-form-error"/);
});

test("CreateCampaign ties validation errors to their fields", () => {
  const code = src("pages/CreateCampaign.jsx");
  assert.match(code, /id="campaign-form-error" role="alert"/);
  for (const id of ["campaign-title", "campaign-goal", "campaign-category", "campaign-story", "campaign-summary", "campaign-cover-url"]) {
    assert.ok(code.includes(`errorFieldId==="${id}"`), `${id} invalid wiring`);
    assert.ok(code.includes(`id="${id}"`), id);
  }
  assert.match(code, /aria-errormessage=\{errorFieldId==="campaign-title"\?"campaign-form-error":undefined\}/);
  // Cover-upload failures are not blamed on the URL field.
  assert.match(code, /cover image link/);
  assert.ok(!/errorFieldId[^;]*could not be uploaded/.test(code));
});

test("SupportTickets is h1 standalone and h2 embedded in Help", () => {
  const code = src("pages/SupportTickets.jsx");
  assert.match(code, /export default function SupportTickets\(\{ embedded = false \}\)/);
  assert.match(code, /const Heading = embedded \? "h2" : "h1";/);
  assert.match(code, /<Heading className="text-3xl font-bold">Support requests<\/Heading>/);
  assert.match(src("pages/Help.jsx"), /<SupportTickets embedded \/>/);
});

test("CampaignDetail section headings are h2 under the campaign h1", () => {
  const code = src("pages/CampaignDetail.jsx");
  assert.ok(!code.includes("<h3"), "no h3 may skip the h2 level");
  assert.equal(code.match(/<h2 className=\{`font-display text-xl mb-3/g)?.length, 7); // +Timeline/Supporters h2 2026-12-19
});

test("already-correct heading outlines stay untouched", () => {
  // Standalone h1 / embedded h3 dynamic headings (930th scan missed these).
  for (const file of ["pages/CampaignEngagement.jsx", "pages/FinanceDashboard.jsx"]) {
    assert.match(src(file), /const Heading = embedded \? "h3" : "h1";/, file);
  }
  // CampaignAnalysis h3s sit under StepCard's h2 stage heading.
  assert.match(src("components/ui/StageKit.jsx"), /headingLevel = 2/);
});
