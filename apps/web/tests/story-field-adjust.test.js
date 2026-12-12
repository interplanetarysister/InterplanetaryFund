import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STORY_FIELDS,
  STORY_ADJUST_ACTIONS,
  isStoryField,
  isStoryAdjustAction,
  adjustInstruction,
  nonprofitDescriptor,
  redactNonprofitName,
  missingFieldQuestions,
  nextMissingFieldQuestion,
} from "../src/lib/storyFieldAdjust.mjs";
import {
  validateFieldAdjustment,
  requestFieldAdjust,
} from "../src/api/campaignDraft.js";

const createSource = readFileSync(
  new URL("../src/pages/CreateCampaign.jsx", import.meta.url),
  "utf8",
);
const controlsSource = readFileSync(
  new URL("../src/components/campaigns/FieldAiControls.jsx", import.meta.url),
  "utf8",
);
const voiceSource = readFileSync(
  new URL("../src/components/campaigns/CampaignVoiceGuide.jsx", import.meta.url),
  "utf8",
);

test("the three fields carry their length limits", () => {
  assert.deepEqual(Object.keys(STORY_FIELDS), ["title", "summary", "story"]);
  assert.equal(STORY_FIELDS.title.maxLength, 150);
  assert.equal(STORY_FIELDS.summary.maxLength, 600);
  assert.equal(STORY_FIELDS.story.maxLength, 15000);
  assert.ok(isStoryField("title") && isStoryField("summary") && isStoryField("story"));
  assert.equal(isStoryField("category"), false);
});

test("the adjust set is regenerate plus the four slight edits", () => {
  assert.deepEqual(
    STORY_ADJUST_ACTIONS.map((action) => action.id),
    ["regenerate", "shorten", "longer", "moreEmotional", "moreFactual"],
  );
  assert.deepEqual(
    STORY_ADJUST_ACTIONS.map((action) => action.label),
    ["Regenerate", "Shorten", "Make longer", "More emotional", "More factual"],
  );
  assert.ok(isStoryAdjustAction("shorten"));
  assert.equal(isStoryAdjustAction("rewrite"), false);
});

test("each adjust action changes only what it should", () => {
  // Shorten/longer change length only and keep the facts.
  assert.match(adjustInstruction("story", "shorten"), /half as long/i);
  assert.match(adjustInstruction("story", "shorten"), /facts/i);
  assert.match(adjustInstruction("story", "longer"), /one and a half times as long/i);
  // More emotional changes tone only — real stakes, never guilt or
  // manufactured pressure, and never invented hardship.
  assert.match(adjustInstruction("story", "moreEmotional"), /tone/i);
  assert.match(adjustInstruction("story", "moreEmotional"), /guilt/i);
  assert.match(adjustInstruction("story", "moreEmotional"), /never invent/i);
  // More factual tightens to concrete numbers and real proof.
  assert.match(adjustInstruction("story", "moreFactual"), /concrete numbers/i);
  assert.match(adjustInstruction("story", "moreFactual"), /vague/i);
  // Regenerate is a fresh version from context.
  assert.match(adjustInstruction("title", "regenerate"), /fresh title/i);
  assert.throws(() => adjustInstruction("title", "rewrite"));
  assert.throws(() => adjustInstruction("category", "shorten"));
});

test("nonprofit names are replaced by a generic descriptor", () => {
  assert.match(
    nonprofitDescriptor("Portland Animal Shelter", "animals", "Portland, Oregon"),
    /animal shelter/i,
  );
  assert.equal(
    nonprofitDescriptor("Portland Animal Shelter", "animals", "Portland, Oregon"),
    "an animal shelter in Portland, Oregon",
  );
  assert.equal(nonprofitDescriptor("", "animals", ""), "an animal shelter");
  assert.equal(nonprofitDescriptor("", "", ""), "the nonprofit");
  const text =
    "Portland Animal Shelter needs food. portland animal shelter is local.";
  const redacted = redactNonprofitName(
    text,
    "Portland Animal Shelter",
    "an animal shelter in northwest Portland",
  );
  assert.equal(
    redacted,
    "an animal shelter in northwest Portland needs food. an animal shelter in northwest Portland is local.",
  );
  assert.equal(redactNonprofitName(text, "", "the nonprofit"), text);
  assert.equal(redactNonprofitName(text, null, "the nonprofit"), text);
});

test("voice asks only for missing parameters, in order, and stops when complete", () => {
  // Story field, nothing filled: the four required parameters, in order.
  assert.deepEqual(
    missingFieldQuestions({}, "story").map((q) => q.key),
    ["details", "beneficiary", "need", "goalAmount"],
  );
  // Detailed mode adds story, tone, audience, deadline, location.
  assert.deepEqual(
    missingFieldQuestions({}, "story", { detailed: true }).map((q) => q.key),
    [
      "details",
      "beneficiary",
      "need",
      "goalAmount",
      "story",
      "tone",
      "audience",
      "deadline",
      "location",
    ],
  );
  // Title and short description need no goal amount.
  assert.deepEqual(
    missingFieldQuestions({}, "title").map((q) => q.key),
    ["details", "beneficiary", "need"],
  );
  // A filled parameter is never asked for.
  assert.equal(
    nextMissingFieldQuestion({ details: "Help kids read." }, "story")?.key,
    "beneficiary",
  );
  // A skipped parameter is never asked again.
  assert.deepEqual(
    missingFieldQuestions(
      { details: "Help kids read." },
      "story",
      { skipped: new Set(["beneficiary"]) },
    ).map((q) => q.key),
    ["need", "goalAmount"],
  );
  // Everything filled: nothing left to ask.
  assert.deepEqual(
    missingFieldQuestions(
      {
        details: "Help kids read.",
        beneficiary: "Riverside Library",
        need: "$2,000 for books",
        goalAmount: 2000,
        story: "The library flooded.",
        tone: "hopeful",
        audience: "local parents",
        deadline: "2026-12-15",
        location: "Everett, Washington",
      },
      "story",
      { detailed: true },
    ),
    [],
  );
  assert.equal(
    nextMissingFieldQuestion(
      { details: "x", beneficiary: "y", need: "z" },
      "title",
    ),
    null,
  );
});

test("all three fields expose Generate + Regenerate + the four adjusts in the creator", () => {
  for (const field of ["title", "summary", "story"]) {
    assert.ok(
      createSource.includes(`field="${field}"`),
      `CreateCampaign wires FieldAiControls for ${field}`,
    );
  }
  assert.ok(createSource.includes("async function adjustField(field, action"));
  assert.ok(createSource.includes("requestFieldAdjust"));
  // The nonprofit control rides the same generation calls.
  assert.ok(createSource.includes("nonprofitName"));
  assert.ok(createSource.includes("permissionDocumented"));
  assert.ok(createSource.includes("Fundraising for a named nonprofit?"));
});

test("field controls propose, never silently overwrite, and surface errors", () => {
  assert.ok(controlsSource.includes("Generate with AI"));
  assert.ok(controlsSource.includes("Use this version"));
  assert.ok(controlsSource.includes("Discard"));
  assert.ok(controlsSource.includes('role="alert"'));
  assert.ok(
    controlsSource.includes("Your current text stays as it is until you choose"),
  );
});

test("voice guide asks from the shared missing-fields logic", () => {
  assert.ok(voiceSource.includes("nextMissingFieldQuestion"));
  assert.ok(voiceSource.includes("targetField"));
  assert.ok(voiceSource.includes("onAudience"));
  assert.ok(voiceSource.includes("onDeadline"));
  assert.ok(voiceSource.includes("onLocation"));
});

test("field adjust posts through the shared gateway and validates the result", async () => {
  const seen = [];
  const client = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: "token-1",
            user: { id: "user-1" },
          },
        },
        error: null,
      }),
    },
  };
  const fetcher = async (url, options) => {
    seen.push({ url, body: JSON.parse(options.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        field: "title",
        text: "Books for Riverside Library",
        assistance: "assisted",
        ai_inference: true,
      }),
    };
  };
  const result = await requestFieldAdjust(
    client,
    {
      details: "Help kids at Riverside Library read.",
      beneficiary: "Riverside Library",
      need: "$2,000 for books",
      cause: "education",
      goal: 2000,
      field: "title",
      adjust: "shorten",
      currentText: "A very long campaign title about books for kids",
      nonprofit: {
        name: "Portland Animal Shelter",
        permissionDocumented: false,
        descriptor: "an animal shelter in northwest Portland",
      },
    },
    { requestId: "33333333-3333-4333-8333-333333333333", fetcher },
  );
  assert.equal(result.field, "title");
  assert.equal(result.text, "Books for Riverside Library");
  assert.equal(result.ai_inference, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/api/services/story_agent/campaign-preview");
  assert.equal(seen[0].body.field, "title");
  assert.equal(seen[0].body.adjust, "shorten");
  assert.equal(
    seen[0].body.current_text,
    "A very long campaign title about books for kids",
  );
  assert.equal(seen[0].body.nonprofit.name, "Portland Animal Shelter");
  assert.equal(seen[0].body.nonprofit.permissionDocumented, false);

  // An adjust without current text fails before any request is sent.
  await assert.rejects(
    () =>
      requestFieldAdjust(
        client,
        {
          details: "Help kids at Riverside Library read.",
          field: "title",
          adjust: "shorten",
          currentText: "",
        },
        { fetcher },
      ),
    /Keep the current text/,
  );
  assert.equal(seen.length, 1);
});

test("field adjustment validation rejects mismatched or empty results", () => {
  assert.throws(
    () => validateFieldAdjustment({ field: "summary", text: "x" }, "title"),
    /incomplete suggestion/,
  );
  assert.throws(
    () => validateFieldAdjustment({ field: "title", text: "   " }, "title"),
    /incomplete suggestion/,
  );
  assert.deepEqual(
    validateFieldAdjustment(
      { field: "title", text: "  Books  ", assistance: "outline" },
      "title",
    ),
    { field: "title", text: "Books", assistance: "outline", ai_inference: false },
  );
});
