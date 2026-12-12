import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// Owner decision 2026-12-01: creation requires an account. Guests are sent
// to the login screen (which links on to registration) with returnTo, and
// public browsing stays open. This supersedes the old guest-drafting policy.
test("content creation is gated by an email account while public browsing stays open", () => {
  const app = read("../src/App.jsx");
  assert.match(app, /path="\/create" element=\{<MemberAccess><CreateCampaign \/>/);
  assert.match(app, /path="\/templates" element=\{<MemberAccess><CampaignTemplates \/>/);
  assert.match(app, /path="\/what-if" element=\{<MemberAccess><WhatIfStart\/>/);
  assert.doesNotMatch(app, /path="\/discover" element=\{<MemberAccess>/);
});

test("guests are sent to the login screen for creation; member drafts stay local until cloud save", () => {
  const gate = read("../src/components/auth/MemberAccess.jsx");
  assert.match(gate, /<Navigate\s+to=\{"\/login\?returnTo=" \+ encodeURIComponent\(safeReturnTo\(requested\)\)\}/);
  assert.doesNotMatch(gate, /Register an email account to create content/);
  const creator = read("../src/pages/CreateCampaign.jsx");
  assert.doesNotMatch(creator, /ownerId \|\| draftId \? <MemberAccess>/);
  assert.match(creator, /return <MemberAccess><CampaignEntry/);
  assert.match(creator, /rememberBrowserCampaign\(sessionStorage, ownerId, \{ \.\.\.form, support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue \},/);
  assert.match(creator, /forgetBrowserCampaign\(sessionStorage, ownerId\)/);
  assert.match(creator, /<CampaignComposer key=\{\(draftId \|\| "new"\) \+ ":" \+ \(ownerId \|\| "guest"\)/);
  assert.match(creator, /rememberBrowserCampaign\(sessionStorage, null, activeForm,/);
  assert.doesNotMatch(creator, /navigate\("\/login\?returnTo="/);
  assert.match(creator, /Draft saved in this browser tab only/);
});
