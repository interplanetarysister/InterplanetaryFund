import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const srcRoot = new URL("../src/", import.meta.url);
const src = (path) => readFileSync(new URL(path, srcRoot), "utf8");

// A11y chunk 23: form-error association for the generic/multi-field
// forms deferred by chunk 22.
//
// - SupportTickets: one shared error state covers load/queue/submit/
//   close failures plus a combined subject+message length validation.
//   The validation message blames whichever field(s) are actually out
//   of range (split by current trimmed lengths); every other failure
//   stays form-level. The component is embedded in Help and also
//   routed standalone, so ids come from useId and cannot collide.
// - PublishComposer: errors are target-load, publish, schedule
//   (multi-field: campaign + text + future time) and cancel failures.
//   None blames one field, so the error stays form-level; the post
//   text keeps its existing char-count describedby.
// - SpecialistServiceWorkspace: each workspace's validation error
//   comes from selectedRevisions over a checkbox group, so it is
//   tied to the workspace section, never to one checkbox. The shared
//   ServiceStatus error is a generic load/mutation failure with no
//   form or field to tie to; role="alert" alone is correct there.
// - WhatIfStart / MissionBudget: generic explore/save and
//   load/add/remove failures stay form-/section-level respectively.
// CampaignEmailAddon is payment-adjacent and Inbox compose is a
// larger surface; both are deferred untouched.

test("SupportTickets splits validation blame and keeps generic errors form-level", () => {
  const code = src("pages/SupportTickets.jsx");
  assert.match(code, /import \{ useCallback, useEffect, useId, useState \}/);
  assert.match(code, /const uid = useId\(\)\.replaceAll\(":", ""\);/);
  assert.match(code, /const subjectId = uid \+ "-subject", messageId = uid \+ "-message", errorId = uid \+ "-error";/);
  assert.match(code, /const validationError = error === "Enter a subject of 4–160 characters and a message of 10–4000 characters\.";/);
  assert.match(code, /const subjectInvalid = validationError && \(subject\.trim\(\)\.length < 4 \|\| subject\.trim\(\)\.length > 160\);/);
  assert.match(code, /const messageInvalid = validationError && \(message\.trim\(\)\.length < 10 \|\| message\.trim\(\)\.length > 4000\);/);
  assert.match(code, /<p id=\{errorId\} role="alert"/);
  assert.match(code, /aria-describedby=\{error && !subjectInvalid && !messageInvalid \? errorId : undefined\}/);
  assert.match(code, /htmlFor=\{subjectId\}/);
  assert.match(code, /<input id=\{subjectId\}/);
  assert.match(code, /aria-invalid=\{subjectInvalid \|\| undefined\}/);
  assert.match(code, /aria-errormessage=\{subjectInvalid \? errorId : undefined\}/);
  assert.match(code, /aria-describedby=\{subjectInvalid \? errorId : undefined\}/);
  assert.match(code, /htmlFor=\{messageId\}/);
  assert.match(code, /<textarea id=\{messageId\}/);
  assert.match(code, /aria-invalid=\{messageInvalid \|\| undefined\}/);
  assert.match(code, /aria-errormessage=\{messageInvalid \? errorId : undefined\}/);
  assert.match(code, /aria-describedby=\{messageInvalid \? errorId : undefined\}/);
  // Static ids are gone so the Help-embedded and standalone mounts
  // can never collide.
  assert.doesNotMatch(code, /ticket-subject|ticket-message/);
});

test("PublishComposer keeps generic/multi-field errors form-level", () => {
  const code = src("components/connections/PublishComposer.jsx");
  assert.match(code, /<p id="publish-composer-error" role="alert"/);
  assert.match(code, /<form className="space-y-3" onSubmit=\{postNow\} aria-describedby=\{error \? "publish-composer-error" : undefined\}>/);
  // No single field is blamed for load/publish/schedule/cancel errors.
  assert.doesNotMatch(code, /aria-invalid/);
  // Existing char-count association stays.
  assert.match(code, /aria-describedby="publish-char-count"/);
  assert.match(code, /id="publish-char-count"/);
});

test("SpecialistServiceWorkspace ties group validation to each section", () => {
  const code = src("components/agents/SpecialistServiceWorkspace.jsx");
  for (const id of ["planning-validation-error", "communications-validation-error", "connections-validation-error"]) {
    assert.ok(code.includes(`<p id="${id}" role="alert">{validation}</p>`), id);
    assert.ok(code.includes(`aria-describedby={validation ? "${id}" : undefined}`), `${id} section wiring`);
  }
  // Group selection errors never blame one checkbox.
  assert.doesNotMatch(code, /aria-invalid/);
});

test("WhatIfStart and MissionBudget keep generic errors form-/section-level", () => {
  const whatIf = src("pages/WhatIfStart.jsx");
  assert.match(whatIf, /<p id="what-if-form-error" role="alert"/);
  assert.match(whatIf, /aria-describedby=\{error \? "what-if-form-error" : undefined\}/);
  assert.doesNotMatch(whatIf, /aria-invalid/);

  const budget = src("components/missions/MissionBudget.jsx");
  assert.match(budget, /<p id="mission-budget-error" role="alert"/);
  assert.match(budget, /<section aria-label="Private Mission estimates" aria-describedby=\{error \? "mission-budget-error" : undefined\}/);
  assert.doesNotMatch(budget, /aria-invalid/);
  // Existing caution hint association stays.
  assert.match(budget, /aria-describedby="whatif-budget-caution"/);
});
