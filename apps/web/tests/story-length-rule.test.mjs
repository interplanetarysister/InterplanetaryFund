import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Repo-audit gap #20 (area 2, #38): the Story Forge length rule —
// AI-generated stories at least two paragraphs and 1,000 characters —
// is an AI-output target only. It is NOT a publish requirement on an
// organizer's own story: publishing requires a nonempty story and
// nothing more. These pins keep the surfaces that state the rule from
// drifting apart again — the wizard copy, the Story Agent prompt and
// schema, the prepublication review, the publish validation, and the
// product contract. The workspace docs that misstated the rule as a
// flat requirement (content-generation-context.md §3,
// live-repo-comparison.md §6 agent table) were corrected alongside.

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

test("wizard copy states publishing has no story-length target", () => {
  const create = read("../src/pages/CreateCampaign.jsx");
  assert.ok(
    create.includes("Publishing does not require an AI review or a story-length target."),
    "CreateCampaign must tell the organizer publishing has no story-length target",
  );
});

test("story agent enforces 1,000–2,500 chars only on generated output", () => {
  const story = read("../../../worker/agents/story.js");
  assert.match(
    story,
    /story:\s*\{\s*type:\s*"string",\s*minLength:\s*1000,\s*maxLength:\s*2500\s*\}/,
    "generated-story schema must keep the 1,000–2,500 char target",
  );
  assert.ok(
    story.includes("This length target applies only to generated complete stories"),
    "Story Agent prompt must scope the length target to generated stories",
  );
  assert.ok(
    story.includes("no minimum story length blocks publishing"),
    "Story Agent prompt must state no minimum blocks publishing",
  );
});

test("prepublication review never blocks on story length", () => {
  const review = read("../src/lib/prepublicationReview.mjs");
  assert.ok(review.includes("const blockers = [];"), "blockers must start empty");
  assert.ok(!review.includes("blockers.push"), "nothing may ever populate blockers");
  assert.ok(
    review.includes("Story length and paragraph structure are optional editorial guidance."),
    "review must label story length as optional guidance",
  );
  assert.ok(
    review.includes('"story_depth"'),
    "a short story surfaces as an optional story_depth finding only",
  );
});

test("publish validation requires a story, not a story length", () => {
  const lifecycle = read("../src/lib/campaignLifecycle.js");
  assert.ok(
    lifecycle.includes('Add your campaign story before publishing.'),
    "publish must require a nonempty story",
  );
  assert.ok(!lifecycle.includes("story.length <"), "no minimum-length story check may exist");
  assert.ok(
    lifecycle.includes("story.length > STORY_MAX"),
    "only the maximum-length cap may remain",
  );
});

test("product contract states no minimum user story length", () => {
  const contract = read("../../../PRODUCT_SYSTEM_CONTRACT.md");
  assert.ok(
    contract.includes("no minimum user story length"),
    "contract must state user stories have no minimum",
  );
  assert.ok(
    contract.includes("AI story target 1,000–2,500 characters"),
    "contract must state the AI story target",
  );
});
