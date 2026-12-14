import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const analytics = read("../src/pages/AnalyticsCenter.jsx");
const finance = read("../src/pages/FinanceDashboard.jsx");
const engagement = read("../src/pages/CampaignEngagement.jsx");
const app = read("../src/App.jsx");

// AnalyticsCenter only renders inside the Agents page tab panel, whose
// host already provides the page <main> and <h1>. Its own heading is an
// h2, and the finance/engagement panels it embeds must not add a nested
// <main> or a second top-level heading. Standalone /finances and
// /engagement keep main + h1.
test("AnalyticsCenter heading is h2 and panels render embedded", () => {
  assert.match(analytics, /<h2 className="text-3xl font-bold">Campaign Command Center<\/h2>/);
  assert.doesNotMatch(analytics, /<h1/);
  assert.match(analytics, /<CampaignEngagement embedded\/>/);
  assert.match(analytics, /<FinanceDashboard embedded\/>/);
});

for (const [name, source, title] of [
  ["FinanceDashboard", finance, "Financial center"],
  ["CampaignEngagement", engagement, "Supporter engagement"],
]) {
  test(`${name} demotes landmark and heading only when embedded`, () => {
    assert.match(source, new RegExp(`export default function ${name}\\(\\{ embedded = false \\}\\)`));
    assert.match(source, /const Wrapper = embedded \? "section" : "main";/);
    assert.match(source, /const Heading = embedded \? "h3" : "h1";/);
    assert.match(source, new RegExp(`<Heading className="text-3xl font-bold">${title}</Heading>`));
    assert.doesNotMatch(source, /<main[\s>]/);
    assert.doesNotMatch(source, /<h1[\s>]/);
  });
}

test("standalone finance and engagement routes render without embedded", () => {
  assert.match(app, /path="\/finances" element=\{<MemberAccess><FinanceDashboard \/><\/MemberAccess>\}/);
  assert.match(app, /path="\/engagement" element=\{<MemberAccess><CampaignEngagement \/><\/MemberAccess>\}/);
});
