import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const host = read("../src/pages/AgentsTeam.jsx");
const source = read("../src/pages/StoryAgent.jsx");

// StoryAgent has no standalone route — it renders only inside AgentsTeam
// (/agents writing view), under the host page's <h1> "Your mission.
// Your AI Team." It must therefore be a <section> with an <h2> title and
// subsections one level deeper, never a second h1 (same class as the
// embedded image-studio/social/admin panels).
test("StoryAgent is an embedded section with h2 title, no main/h1", () => {
  assert.doesNotMatch(source, /<main[\s>]/);
  assert.doesNotMatch(source, /<h1[\s>]/);
  assert.match(source, /<section aria-label="Your writing assistant"/);
  assert.match(source, /<h2 className="text-3xl font-semibold">Your writing assistant<\/h2>/);
});

test("StoryAgent subsections sit below the panel h2", () => {
  assert.match(source, /<h3 className="text-lg font-semibold">Free Story briefing checklist<\/h3>/);
  assert.match(source, /<h3 className="font-semibold">Saved writing requests<\/h3>/);
  assert.match(source, /<h3 className="text-2xl font-semibold">Your saved suggestions<\/h3>/);
  assert.match(source, /<h3 className="text-xl font-semibold">Writing preferences<\/h3>/);
});

test("StoryAgent stays embedded-only (no standalone route)", () => {
  // If a standalone route is ever added, the demotion must be revisited.
  assert.doesNotMatch(app, /StoryAgent/);
  assert.match(host, /import StoryAgent from "\.\/StoryAgent";/);
  assert.match(host, /<StoryAgent /);
  assert.match(host, /<h1 className="ifund-agents-headline">/);
});
