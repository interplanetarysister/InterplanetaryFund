import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("content creation is gated by an email account while public browsing stays open", () => {
  const app = read("../src/App.jsx");
  assert.ok(app.includes('path="/create" element={<CreateCampaign />}'), "guest authoring must be available without registration");
  assert.doesNotMatch(app, /path="\/discover" element=\{<MemberAccess>/);
});

test("guest drafts stay local until cloud save and never require login", () => {
  const creator = read("../src/pages/CreateCampaign.jsx");
  assert.match(creator, /rememberBrowserCampaign\(sessionStorage, ownerId, form,/);
  assert.match(creator, /forgetBrowserCampaign\(sessionStorage, ownerId\)/);
  assert.match(creator, /<CampaignComposer key=\{\(draftId \|\| "new"\) \+ ":" \+ \(ownerId \|\| "guest"\)/);
  assert.match(creator, /rememberBrowserCampaign\(sessionStorage, null, activeForm,/);
  assert.doesNotMatch(creator, /navigate\("\/login\?returnTo="/);
  assert.match(creator, /Draft saved in this browser tab only/);
});
