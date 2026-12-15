import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  displayTeamHistoryContent,
  structuredHistoryText,
} from "../src/lib/teamHistoryContent.mjs";
import { groupMemberAgentHistory } from "../src/lib/memberAgentHistory.mjs";

// Pre-existing STORY rows were recorded as raw JSON payloads and rendered
// verbatim in Shared team history (live defect 2026-12-13). The story field
// can also still carry the hosted model's artifact tail.
const rawStoryRow = JSON.stringify({
  titles: ["A Pantry for Paws", "Helping Hands for Hungry Paws"],
  summaries: ["Stock the shelter pantry.", "Nourishment for waiting pets."],
  story:
    "In our community, animals in need find refuge at our local shelter.\n\nTogether, we can bring hope to those waiting for a forever home.','image_prompt':'A heartwarming scene'}HeaderCodeCppMethodIntializedHere is the reformatted JSON",
  image_prompt: "A warm shelter pantry at golden hour",
});

test("raw JSON STORY history entry renders as clean prose, not JSON", () => {
  const shown = displayTeamHistoryContent(rawStoryRow);
  assert.ok(!shown.includes('{"'), "no raw JSON object");
  assert.ok(!shown.includes('"image_prompt"'), "no JSON field syntax");
  assert.ok(!shown.includes("HeaderCode"), "artifact tail stripped");
  assert.ok(!shown.includes("reformatted JSON"), "artifact tail stripped");
  assert.match(shown, /Suggested titles:\n• A Pantry for Paws/);
  assert.match(shown, /Suggested summaries:\n• Stock the shelter pantry\./);
  assert.match(
    shown,
    /Together, we can bring hope to those waiting for a forever home\./,
  );
  assert.match(
    shown,
    /Suggested visual direction: A warm shelter pantry at golden hour$/,
  );
});

test("section, field, and specialist-receipt payloads render as prose", () => {
  assert.equal(
    displayTeamHistoryContent(JSON.stringify({ section: "Rewritten section." })),
    "Rewritten section.",
  );
  assert.equal(
    displayTeamHistoryContent(
      JSON.stringify({ field: "title", text: "A Better Title" }),
    ),
    "A Better Title",
  );
  assert.equal(
    displayTeamHistoryContent(JSON.stringify({ summary: "Actual saved report" })),
    "Actual saved report",
  );
});

test("plain text passes through; unrecognized agent JSON never renders raw", () => {
  assert.equal(displayTeamHistoryContent("Build a small budget."), "Build a small budget.");
  // Audit 2026-12-14: agent history entries that are structured records
  // we cannot reshape (unknown shape or truncated JSON) show a readable
  // placeholder, never raw JSON.
  assert.match(displayTeamHistoryContent('{"unrelated":true}'), /structured agent record/);
  assert.match(displayTeamHistoryContent('{"author":"administrator","content":"truncated'), /structured agent record/);
  assert.equal(displayTeamHistoryContent("{not json"), "{not json");
  assert.equal(structuredHistoryText(null), null);
  assert.equal(structuredHistoryText([1, 2]), null);
});

test("Messaging history reshapes agent JSON rows but not the member's words", () => {
  const grouped = groupMemberAgentHistory([
    {
      event_key: "11111111-1111-4111-8111-111111111111",
      speaker: "agent",
      agent_id: "story",
      content: rawStoryRow,
      recorded_at: "2026-12-13T00:01:00Z",
    },
    {
      event_key: "22222222-2222-4222-8222-222222222222",
      speaker: "user",
      agent_id: "story",
      content: '{"story":"my own pasted json"}',
      recorded_at: "2026-12-13T00:00:00Z",
    },
  ]);
  assert.equal(grouped.story[0].text, '{"story":"my own pasted json"}');
  assert.ok(!grouped.story[1].text.includes('{"'));
  assert.match(grouped.story[1].text, /forever home\./);
});

test("punctuation-only visual direction is omitted, never a dangling label", () => {
  // Live leftovers 2026-12-13: older entries ended "Suggested visual
  // direction: ," and "Suggested visual direction: ...".
  for (const image_prompt of [",", "...", " , ", ""]) {
    const shown = displayTeamHistoryContent(
      JSON.stringify({
        titles: ["A Pantry for Paws"],
        summaries: ["Stock the shelter pantry."],
        story: "Together, we can bring hope to those waiting.",
        image_prompt,
      }),
    );
    assert.doesNotMatch(shown, /Suggested visual direction/, JSON.stringify(image_prompt));
    assert.match(shown, /Together, we can bring hope/);
  }
});

test("chief-of-staff dispatch history entry renders as readable prose", () => {
  // Stored shape from worker/agents/teamQuestion.js + chiefOfStaffDispatch.js.
  const row = JSON.stringify({
    chief_of_staff_dispatch: {
      kind: "chief_of_staff_dispatch",
      status: "prepared",
      specialist: "story",
      tool: "Private AI campaign writing",
      workspace_path: "/agents?agent=story",
      brief: "Draft a story for the shelter pantry campaign",
      request_id: "11111111-1111-4111-8111-111111111111",
      requires_member_launch: true,
      actions_performed: false,
      context_saved: true,
    },
  });
  const shown = displayTeamHistoryContent(row);
  assert.ok(!shown.includes('{"'), "no raw JSON object");
  assert.ok(!shown.includes("chief_of_staff_dispatch"), "no JSON field syntax");
  assert.match(shown, /^Prepared for STORY — Private AI campaign writing/);
  assert.match(shown, /Brief: Draft a story for the shelter pantry campaign/);
  assert.match(shown, /nothing has been sent or published/);
  assert.match(shown, /Workspace: \/agents\?agent=story$/);
  // Unrecognized dispatch-like JSON shows the placeholder, not raw JSON.
  assert.match(
    displayTeamHistoryContent('{"chief_of_staff_dispatch":{"kind":"other"}}'),
    /structured agent record/,
  );
});

test("goal-knowledge refinement history entry renders as readable prose", () => {
  const row = JSON.stringify({
    goal_knowledge_refinement: {
      kind: "goal_knowledge_refinement",
      label: "Refine Knowledge About Your Goal",
      status: "prepared",
      research_questions: ["What is the fastest credible way, step by step?"],
    },
  });
  const shown = displayTeamHistoryContent(row);
  assert.ok(!shown.includes('{"'));
  assert.match(shown, /^Refine Knowledge About Your Goal/);
  assert.match(shown, /• What is the fastest credible way, step by step\?$/);
});

test("Shared team history surface uses the display shaping for agent entries", () => {
  const ui = readFileSync(
    new URL("../src/components/agents/TeamConversationHistory.jsx", import.meta.url),
    "utf8",
  );
  assert.match(ui, /displayTeamHistoryContent\(item\.content\)/);
});
