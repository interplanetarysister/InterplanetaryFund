import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 22: aria-invalid / aria-errormessage + aria-describedby
// hint/error pairing trace across apps/web/src forms.
//
// Already correct (chunk 3, untouched): AuthPage and CreateCampaign
// tie unambiguous field errors to their inputs (aria-invalid +
// aria-errormessage + aria-describedby, hint kept alongside), and
// generic failures stay form-level. Hint-only associations already
// exist in Profile/MemberOnboarding (handle), CampaignEmailAddon,
// MissionBudget, PublishComposer (char count), MemberAgentChat.
//
// Real defects in the member-profile family:
// - MemberOnboarding: its two client validation errors (missing
//   display name, malformed handle) rendered in a role="alert" with
//   no id, and neither input carried aria-invalid/aria-describedby,
//   so the error was never tied to the field it blames. The handle
//   hint association would also have been lost if the error replaced
//   it instead of joining it.
// - Profile: the photo file input's visible hint ("JPEG, PNG, or
//   WebP. Up to 2 MB.") had no id/describedby, and the unambiguous
//   oversize error ("Choose an image under 2 MB.") was not tied to
//   the file input. The shared save error is generic (server/act
//   failures), so it stays form-level like AuthPage: the form points
//   at it with aria-describedby and no profile field is blamed.
//
// Attribute/id-only fix, following the chunk 3 pattern exactly.

test("MemberOnboarding ties its validation errors to their fields", () => {
  const code = src("pages/MemberOnboarding.jsx");
  assert.match(code, /id="onboarding-form-error" role="alert"/);
  // Only the two unambiguous client messages mark a field invalid;
  // generic save failures stay form-level (form describedby).
  assert.match(code, /error === "Add a display name before making your profile public\." \? "onboarding-display-name"/);
  assert.match(code, /error === "Use 3–32 letters, numbers, underscores, or hyphens for your handle\." \? "onboarding-handle"/);
  assert.match(code, /aria-describedby=\{error \? "onboarding-form-error" : undefined\}/);
  for (const id of ["onboarding-display-name", "onboarding-handle"]) {
    assert.ok(code.includes(`id="${id}"`), id);
    assert.ok(code.includes(`errorFieldId === "${id}"`), `${id} invalid wiring`);
  }
  assert.match(code, /aria-errormessage=\{errorFieldId === "onboarding-handle" \? "onboarding-form-error" : undefined\}/);
  // Handle keeps its hint alongside the error reference.
  assert.match(code, /"onboarding-handle-help onboarding-form-error"/);
  assert.match(code, /id="onboarding-handle-help"/);
});

test("Profile ties the photo hint and oversize error to the file input", () => {
  const code = src("pages/Profile.jsx");
  assert.match(code, /id="profile-form-error" role="alert"/);
  // Generic save failures stay form-level, not blamed on a field.
  assert.match(code, /aria-describedby=\{error && !photoSizeError \? "profile-form-error" : undefined\}/);
  // Only the unambiguous oversize message marks the file input invalid.
  assert.match(code, /error === "Choose an image under 2 MB\."/);
  assert.match(code, /id="profile-photo"/);
  assert.match(code, /aria-invalid=\{photoSizeError \|\| undefined\}/);
  assert.match(code, /aria-errormessage=\{photoSizeError \? "profile-form-error" : undefined\}/);
  // Hint is associated always, and kept alongside the error.
  assert.match(code, /id="profile-photo-help"/);
  assert.match(code, /"profile-photo-help profile-form-error"/);
  // Existing handle hint association stays.
  assert.match(code, /aria-describedby="handle-help"/);
  assert.match(code, /id="handle-help"/);
});
