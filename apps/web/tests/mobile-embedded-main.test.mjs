import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const mobile = read("../src/MobileStoreApp.jsx");

// MobileStoreApp's frame renders <main id="mobile-main"> around its
// Routes. The six shared standalone pages it routes must render a
// <section> instead of their own <main> when embedded there, so the
// mobile app never nests main landmarks; the web standalone rendering
// (no embedded prop) keeps <main>.
const pages = ["Terms", "Privacy", "HealthPrivacy", "MemberOnboarding", "AuthPage", "ResetPassword"];

for (const name of pages) {
  test(`${name} renders section when embedded, main standalone`, () => {
    const source = read(`../src/pages/${name}.jsx`);
    assert.match(source, /embedded = false/);
    assert.match(source, /const Wrapper = embedded \? "section" : "main";/);
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.match(source, /<Wrapper className=/);
  });
}

test("MobileStoreApp passes embedded to every shared standalone page", () => {
  assert.match(mobile, /<main id="mobile-main"/);
  for (const usage of [
    "<MemberOnboarding embedded/>",
    '<AuthPage mode="login" embedded/>',
    '<AuthPage mode="register" embedded/>',
    '<AuthPage mode="forgot-password" embedded/>',
    "<ResetPassword embedded/>",
    "<Terms embedded/>",
    "<Privacy embedded/>",
    "<HealthPrivacy embedded/>",
  ]) assert.ok(mobile.includes(usage), usage);
});
