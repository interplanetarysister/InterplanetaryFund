import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 24: Inbox compose + CampaignEmailAddon error association.
//
// - Inbox: memberMailError is shared by read-toggle, compose and
//   cancel-queued failures. Only the server compose validation
//   message ("Check the recipient, subject, message, and retry
//   key", from ifund_member_mail_compose) blames fields, and it is
//   combined, so blame is split by mirroring the SQL ranges against
//   current field values. The retry key is not a user field: when
//   every field is in range the error stays section-level, as do
//   all generic/toggle/cancel failures.
// - CampaignEmailAddon: the shared error covers status load, save,
//   recurring-checkout start and campaign-link failures and is
//   payment-adjacent, so it stays section-level only. No field —
//   payment or otherwise — is marked invalid, and the handle hint
//   association is preserved. The campaign-load error stays
//   form-level on the connect form.

test("Inbox compose splits validation blame and keeps generic errors section-level", () => {
  const code = src("pages/Inbox.jsx");
  assert.match(code, /const composeValidationError = memberMailError === "Check the recipient, subject, message, and retry key";/);
  assert.match(code, /const recipientInvalid = composeValidationError && \(!\/\^\[a-z0-9\]\[a-z0-9\._%\+-\]\*@\[a-z0-9\]\[a-z0-9\.-\]\*\\\.\[a-z\]\{2,\}\$\/\.test\(compose\.to\.trim\(\)\.toLowerCase\(\)\) \|\| compose\.to\.trim\(\)\.length > 254\);/);
  assert.match(code, /const subjectInvalid = composeValidationError && compose\.subject\.trim\(\)\.length > 240;/);
  assert.match(code, /const bodyInvalid = composeValidationError && \(compose\.body\.trim\(\)\.length < 1 \|\| compose\.body\.length > 12000\);/);
  assert.match(code, /<section aria-label="Your IFund mailbox" aria-describedby=\{memberMailError && !recipientInvalid && !subjectInvalid && !bodyInvalid \? "member-mail-error" : undefined\}/);
  assert.match(code, /\{memberMailError && <p id="member-mail-error" role="alert"/);
  assert.match(code, /aria-label="Recipient"[\s\S]*?aria-invalid=\{recipientInvalid \|\| undefined\} aria-errormessage=\{recipientInvalid \? "member-mail-error" : undefined\} aria-describedby=\{recipientInvalid \? "member-mail-error" : undefined\}/);
  assert.match(code, /aria-label="Subject"[\s\S]*?aria-invalid=\{subjectInvalid \|\| undefined\} aria-errormessage=\{subjectInvalid \? "member-mail-error" : undefined\} aria-describedby=\{subjectInvalid \? "member-mail-error" : undefined\}/);
  assert.match(code, /aria-label="Message"[\s\S]*?aria-invalid=\{bodyInvalid \|\| undefined\} aria-errormessage=\{bodyInvalid \? "member-mail-error" : undefined\} aria-describedby=\{bodyInvalid \? "member-mail-error" : undefined\}/);
});

test("CampaignEmailAddon keeps shared payment-adjacent error section-level", () => {
  const code = src("components/subscriptions/CampaignEmailAddon.jsx");
  assert.match(code, /<section aria-label="Campaign email add-on" aria-describedby=\{error\?"campaign-email-addon-error":undefined\}/);
  assert.match(code, /\{error&&<p id="campaign-email-addon-error" role="alert"/);
  assert.match(code, /<form onSubmit=\{connectCampaign\} aria-describedby=\{campaignError\?"campaign-email-campaign-error":undefined\}/);
  assert.match(code, /\{campaignError&&<p id="campaign-email-campaign-error" role="alert"/);
  // No field is blamed for load/save/checkout/link failures.
  assert.doesNotMatch(code, /aria-invalid|aria-errormessage/);
  // Existing handle hint association stays.
  assert.match(code, /aria-describedby="ifund-email-name-help"/);
  assert.match(code, /id="ifund-email-name-help"/);
});
