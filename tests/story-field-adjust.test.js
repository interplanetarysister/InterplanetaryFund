import test from "node:test";
import assert from "node:assert/strict";
import {
  storyInput,
  storyOutput,
  storyMessages,
  storyResponseFormat,
  enforceNonprofitDescriptor,
} from "../worker/agents/story.js";
import {
  campaignPreviewInput,
  basicFieldOutline,
} from "../worker/services/campaign-preview.js";

const rid = "22222222-2222-4222-8222-222222222222";
const base = {
  details: "Help kids at Riverside Library read.",
  request_id: rid,
};
const fieldBase = {
  ...base,
  field: "title",
  adjust: "shorten",
  current_text: "A very long campaign title about books for kids",
};

test("story input accepts the field/adjust contract", () => {
  const input = storyInput(fieldBase);
  assert.equal(input.field, "title");
  assert.equal(input.adjust, "shorten");
  assert.equal(input.current_text, "A very long campaign title about books for kids");
  // Regenerate needs no current text.
  assert.equal(
    storyInput({ ...base, field: "story", adjust: "regenerate" }).adjust,
    "regenerate",
  );
  // Nonprofit context is carried with its permission flag.
  const withNonprofit = storyInput({
    ...fieldBase,
    nonprofit: {
      name: "Portland Animal Shelter",
      permissionDocumented: false,
    },
  });
  assert.equal(withNonprofit.nonprofit.name, "Portland Animal Shelter");
  assert.equal(withNonprofit.nonprofit.permissionDocumented, false);
  assert.equal(withNonprofit.nonprofit.descriptor, "the nonprofit");
});

test("story input rejects an invalid field/adjust contract", () => {
  assert.throws(() => storyInput({ ...base, field: "category" }), /field/);
  assert.throws(() => storyInput({ ...fieldBase, adjust: "rewrite" }), /adjustment/);
  // An adjust action needs its field.
  assert.throws(() => storyInput({ ...base, adjust: "shorten" }), /field/);
  // Shorten/longer/emotional/factual rewrite current text — without it
  // there is nothing to adjust.
  assert.throws(
    () => storyInput({ ...base, field: "title", adjust: "shorten" }),
    /current text/,
  );
  // One field or one section at a time.
  assert.throws(
    () => storyInput({ ...fieldBase, section: "A section." }),
    /one field or one section/,
  );
  // A nonprofit needs a name.
  assert.throws(
    () => storyInput({ ...fieldBase, nonprofit: { permissionDocumented: false } }),
    /nonprofit/,
  );
  assert.throws(
    () => storyInput({ ...fieldBase, nonprofit: { name: "   " } }),
    /nonprofit/,
  );
});

test("field mode has its own response shape and output validation", () => {
  const format = storyResponseFormat(false, "title");
  assert.deepEqual(format.json_schema.required, ["field", "text"]);
  assert.deepEqual(Object.keys(format.json_schema.properties), ["field", "text"]);
  assert.equal(
    storyOutput(JSON.stringify({ field: "title", text: "Books for Riverside" }), false, "title").text,
    "Books for Riverside",
  );
  // Wrong field or overlong text fails closed.
  assert.throws(() =>
    storyOutput(JSON.stringify({ field: "summary", text: "Books" }), false, "title"),
  );
  assert.throws(() =>
    storyOutput(JSON.stringify({ field: "title", text: "x".repeat(151) }), false, "title"),
  );
  assert.throws(() => storyOutput("not json", false, "title"));
});

test("content rules and the nonprofit rule reach the prompt on regenerate and on adjust", () => {
  const input = storyInput({
    ...fieldBase,
    nonprofit: { name: "Portland Animal Shelter", permissionDocumented: false },
  });
  const messages = storyMessages(input, {});
  assert.equal(messages[0].role, "system");
  // The IFund content-generation rules apply to an adjust, not only to a
  // first generate.
  assert.match(messages[0].content, /never fabricate/i);
  assert.match(messages[0].content, /one campaign, one idea/i);
  assert.match(messages[0].content, /generic descriptor/i);
  // The adjust instruction and the current text travel with the request.
  assert.match(messages[0].content, /half as long/i);
  const user = JSON.parse(messages[1].content);
  assert.equal(user.field, "title");
  assert.match(user.adjustment, /half as long/i);
  assert.equal(user.current_field_text, fieldBase.current_text);
  assert.equal(user.nonprofit.name, "Portland Animal Shelter");
  assert.equal(user.nonprofit.permissionDocumented, false);

  // A fresh regenerate of a field gets the same rules.
  const regen = storyMessages(
    storyInput({ ...base, field: "story", adjust: "regenerate" }),
    {},
  );
  assert.match(regen[0].content, /never fabricate/i);
  assert.match(regen[0].content, /generic descriptor/i);
  assert.match(regen[0].content, /fresh story/i);

  // And so does a whole first draft.
  const full = storyMessages(storyInput(base), {});
  assert.match(full[0].content, /never fabricate/i);
  assert.match(full[0].content, /generic descriptor/i);
});

test("nonprofit names are redacted without documented permission, kept with it", () => {
  const name = "Portland Animal Shelter";
  const descriptor = "an animal shelter in northwest Portland";
  const fieldInput = storyInput({
    ...fieldBase,
    nonprofit: { name, permissionDocumented: false, descriptor },
  });
  const redacted = enforceNonprofitDescriptor(
    { field: "title", text: `${name} needs food` },
    fieldInput,
  );
  assert.equal(redacted.text, `${descriptor} needs food`);

  const allowedInput = storyInput({
    ...fieldBase,
    nonprofit: { name, permissionDocumented: true, descriptor },
  });
  assert.equal(
    enforceNonprofitDescriptor(
      { field: "title", text: `${name} needs food` },
      allowedInput,
    ).text,
    `${name} needs food`,
  );

  // Full drafts: titles, summaries and story are all redacted.
  const fullInput = storyInput({
    ...base,
    nonprofit: { name, permissionDocumented: false, descriptor },
  });
  const full = enforceNonprofitDescriptor(
    {
      titles: [`Help ${name}`],
      summaries: [`${name} is local.`],
      story: `${name} story.`,
      image_prompt: "A shelter.",
    },
    fullInput,
  );
  assert.equal(full.titles[0], `Help ${descriptor}`);
  assert.equal(full.summaries[0], `${descriptor} is local.`);
  assert.equal(full.story, `${descriptor} story.`);
});

test("preview gateway accepts the field/adjust contract", () => {
  const input = campaignPreviewInput({
    details: "Help kids at Riverside Library read.",
    answers: { beneficiary: "Riverside Library", need: "$2,000 for books", cause: "education" },
    goal: 2000,
    request_id: rid,
    field: "summary",
    adjust: "moreFactual",
    current_text: "We need help with books.",
    nonprofit: { name: "Portland Animal Shelter", permissionDocumented: true },
  });
  assert.equal(input.field, "summary");
  assert.equal(input.adjust, "moreFactual");
  assert.equal(input.nonprofit.permissionDocumented, true);
  assert.throws(
    () =>
      campaignPreviewInput({
        details: "Help kids at Riverside Library read.",
        request_id: rid,
        field: "summary",
        adjust: "rewrite",
      }),
    /adjustment/,
  );
  assert.throws(
    () =>
      campaignPreviewInput({
        details: "Help kids at Riverside Library read.",
        request_id: rid,
        field: "summary",
        section: "A section.",
      }),
    /one field or one section/,
  );
});

test("free outline path shapes one field without inventing facts", () => {
  const input = campaignPreviewInput({
    details: "Help kids at Riverside Library read.",
    answers: { beneficiary: "Riverside Library", need: "$2,000 for books", cause: "education" },
    goal: 2000,
    request_id: rid,
    field: "title",
    adjust: "regenerate",
  });
  const outline = basicFieldOutline(input);
  assert.equal(outline.field, "title");
  assert.equal(typeof outline.text, "string");
  assert.ok(outline.text.length > 0);
  assert.equal(outline.assistance, "outline");
  assert.equal(outline.ai_inference, false);
  const summary = basicFieldOutline({ ...input, field: "summary" });
  assert.equal(summary.field, "summary");
  const story = basicFieldOutline({ ...input, field: "story" });
  assert.match(story.text, /Riverside Library/);
});
