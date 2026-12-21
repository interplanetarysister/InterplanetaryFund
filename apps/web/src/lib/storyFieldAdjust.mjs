// Shared AI story-generation / adjustment contract for IFund campaign copy.
//
// One path for every generation of a campaign title, short description or
// story — the "Generate with AI" button in campaign creation, the per-field
// Regenerate / Shorten / Make longer / More emotional / More factual
// choices, and ZENITH voice generation. The server (worker/agents/story.js)
// and the preview gateway (worker/services/campaign-preview.js) import
// this module, as does the frontend, so the rules, the action set and the
// voice question order cannot drift apart between surfaces.
//
// Free tier: these options are NOT gated behind Premium. They ride the same
// trial-allowance generation path as the existing whole-draft suggestion.
// Premium gates only marketing-visual AI generation, premium editorial
// publishing, and the inbox.

export const STORY_FIELDS = Object.freeze({
  title: Object.freeze({ id: "title", label: "Title", maxLength: 150 }),
  summary: Object.freeze({ id: "summary", label: "Short description", maxLength: 600 }),
  story: Object.freeze({ id: "story", label: "Story", maxLength: 15000 }),
});
export const STORY_FIELD_IDS = Object.freeze(["title", "summary", "story"]);

export const STORY_ADJUST_ACTIONS = Object.freeze([
  Object.freeze({ id: "regenerate", label: "Regenerate" }),
  Object.freeze({ id: "shorten", label: "Shorten" }),
  Object.freeze({ id: "longer", label: "Make longer" }),
  Object.freeze({ id: "moreEmotional", label: "More emotional" }),
  Object.freeze({ id: "moreFactual", label: "More factual" }),
]);
export const STORY_ADJUST_ACTION_IDS = Object.freeze(
  STORY_ADJUST_ACTIONS.map((action) => action.id),
);
export function isStoryField(value) {
  return typeof value === "string" && Object.hasOwn(STORY_FIELDS, value);
}
export function isStoryAdjustAction(value) {
  return typeof value === "string" && STORY_ADJUST_ACTION_IDS.includes(value);
}

// The twelve core rules from the IFund content-generation training
// (ifund_stitch_exports/content-generation-context.md), in compact form so
// they can ride every generation prompt. They are applied silently — the
// model is never told to narrate or cite them, and neither is the user.
export const IFUND_CONTENT_RULES = Object.freeze([
  "One campaign, one idea, one specific ask; end with a single low-effort action.",
  "Hook first, context second; never open on a greeting, an intro, or background.",
  "One real named person, not a statistic; lead with the person, numbers in support.",
  "Concrete numbers over vague claims; use the campaign's real goal, progress and costs.",
  "Show, don't tell; keep words short and let the scene carry the idea.",
  "Real social proof only, and only from the campaign's own figures; never invent a count.",
  "Urgency from real stakes only — a real deadline or concrete next step; never guilt, shame, catastrophe framing, or manufactured pressure.",
  "Make the donor the hero of a concrete outcome: what one gift does, in one sentence.",
  "Reciprocity before the ask: give the reader something real first, then ask.",
  "Match the platform's shape: one line that survives alone on a feed for titles and short descriptions.",
  "Preserve the organizer's voice, words, names and tone; polish structure, not personality.",
  "Never fabricate donors, amounts, quotes, deadlines, outcomes or endorsements; if a fact is missing, do not fill it in.",
]);

// Owner decision 2026-11-28: AI story generation refers to a named
// nonprofit by a generic descriptor (for example "an animal shelter in
// northwest Portland") instead of the nonprofit's name, unless the creator
// has uploaded documentation of association or permission from that
// nonprofit. This rule is enforced in the generation path itself (prompt
// + deterministic redaction), not only in UI copy.
export const NONPROFIT_DESCRIPTOR_RULE =
  "If the organizer is fundraising for a named nonprofit, refer to it only by a generic descriptor (for example \"an animal shelter in northwest Portland\") — never use the nonprofit's name, logo, or endorsement language — unless the organizer's supplied context states they have documented association or permission from that nonprofit.";
export const DEFAULT_NONPROFIT_DESCRIPTOR = "the nonprofit";

// Campaign categories mapped to a readable generic noun phrase, so the
// descriptor reads like "an animal shelter in northwest Portland" rather
// than "a animals in Portland". Unknown kinds fall back to the raw kind
// word; no kind at all falls back to "the nonprofit".
const NONPROFIT_KIND_DESCRIPTORS = Object.freeze({
  animals: "an animal shelter",
  medical: "a medical charity",
  education: "an education nonprofit",
  community: "a community nonprofit",
  environment: "an environmental nonprofit",
  disaster_relief: "a disaster-relief nonprofit",
  memorial: "a memorial fund",
  creative: "a creative nonprofit",
  business: "a small-business support nonprofit",
  emergency: "an emergency-relief nonprofit",
  other: "a nonprofit",
});

export function nonprofitDescriptor(name, kind, location) {
  const kindText = String(kind || "").trim().toLowerCase();
  const locationText = String(location || "").trim();
  const noun =
    NONPROFIT_KIND_DESCRIPTORS[kindText] ||
    (kindText ? `a ${kindText}` : null);
  if (noun && locationText) return `${noun} in ${locationText}`;
  if (noun) return noun;
  return DEFAULT_NONPROFIT_DESCRIPTOR;
}

// Deterministic enforcement: replace exact occurrences of a nonprofit's
// name in generated text with its generic descriptor. Word-boundary,
// case-insensitive, and only when a name was actually supplied — it never
// invents a descriptor for text that never named the nonprofit.
export function redactNonprofitName(text, name, descriptor) {
  const source = String(text || "");
  const target = String(name || "").trim();
  if (!source || !target) return source;
  const replacement = String(descriptor || "").trim() || DEFAULT_NONPROFIT_DESCRIPTOR;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return source.replace(new RegExp(`\\b${escaped}\\b`, "gi"), replacement);
}

// Deterministic instruction for one adjust action on one field. Shorten /
// longer change length only; more emotional changes tone only (still real
// stakes — never guilt or manufactured pressure); more factual tightens to
// concrete numbers and real proof and removes vague claims. Every action
// keeps the supplied facts, names and figures and adds none.
export function adjustInstruction(field, action) {
  if (!isStoryField(field)) throw new TypeError("Choose a campaign field to adjust.");
  if (!isStoryAdjustAction(action)) throw new TypeError("Choose an adjustment for this field.");
  const label = STORY_FIELDS[field].label.toLowerCase();
  const keepFacts =
    " Keep every supplied fact, name and figure exactly as given, and add no new facts, donors, amounts, quotes, deadlines or endorsements.";
  switch (action) {
    case "regenerate":
      return (
        `Write a fresh ${label} for this campaign from the supplied context, in the organizer's voice.` +
        keepFacts
      );
    case "shorten":
      return (
        `Rewrite the current ${label} to be roughly half as long, keeping the same facts, the same single ask, and the strongest hook.` +
        keepFacts
      );
    case "longer":
      return (
        `Rewrite the current ${label} to be roughly one and a half times as long, expanding only with detail already supplied by the organizer — more of their own story, facts and concrete numbers — and keeping the same single ask.` +
        keepFacts
      );
    case "moreEmotional":
      return (
        `Rewrite the current ${label} with more warmth and feeling — a more human, hopeful tone that still rests on the organizer's real stakes and supplied facts. Never use guilt, shame, catastrophe framing, or manufactured urgency, and never invent hardship that was not supplied.` +
        keepFacts
      );
    case "moreFactual":
      return (
        `Rewrite the current ${label} to be more factual: lead with concrete numbers, real proof and the specific thing a gift does, and remove vague claims, generic praise and any statement the supplied facts do not support.` +
        keepFacts
      );
    default:
      throw new TypeError("Choose an adjustment for this field.");
  }
}

// --- ZENITH voice: missing-field questions ---------------------------------
//
// The voice guide must decide for itself what to ask, from what the
// organizer has already supplied. Each parameter has one natural question.
// Required parameters come first, in the order a person would answer them;
// optional context is asked only in detailed mode, after the required ones.
// A parameter the organizer already supplied — or explicitly skipped — is
// never asked again. Generation must not start from thin air while a
// required parameter is still unanswered.
const FIELD_QUESTIONS = Object.freeze({
  details: Object.freeze({
    key: "details",
    required: true,
    question: "Tell me what you would like to make possible.",
  }),
  beneficiary: Object.freeze({
    key: "beneficiary",
    required: true,
    question: "Who or what will benefit from this goal?",
  }),
  need: Object.freeze({
    key: "need",
    required: true,
    question: "What funding, supplies, connections, or help would make the biggest difference?",
  }),
  goalAmount: Object.freeze({
    key: "goalAmount",
    required: true,
    question: "What dollar amount would you like to raise? Say a number, or skip if you are still exploring.",
  }),
  story: Object.freeze({
    key: "story",
    required: false,
    question: "What happened or inspired this goal? Tell me in your own words.",
  }),
  tone: Object.freeze({
    key: "tone",
    required: false,
    question: "How would you like the story to feel: hopeful, practical, warm, bold, or something else?",
  }),
  audience: Object.freeze({
    key: "audience",
    required: false,
    question: "Who are you mainly speaking to — friends and family, your local community, or strangers on a feed?",
  }),
  deadline: Object.freeze({
    key: "deadline",
    required: false,
    question: "Is there a real deadline for this campaign? Say the date, or skip if there isn't one.",
  }),
  location: Object.freeze({
    key: "location",
    required: false,
    question: "Where is this happening? A place name helps supporters picture it.",
  }),
});

// What each field needs before it can be generated. The story is the only
// field that needs a goal amount up front — a title or short description
// can be written from the idea, beneficiary and ask alone.
const FIELD_REQUIREMENTS = Object.freeze({
  title: Object.freeze(["details", "beneficiary", "need"]),
  summary: Object.freeze(["details", "beneficiary", "need"]),
  story: Object.freeze(["details", "beneficiary", "need", "goalAmount"]),
});
const DETAILED_EXTRAS = Object.freeze(["story", "tone", "audience", "deadline", "location"]);

function hasValue(values, key) {
  if (key === "goalAmount") return Number(values?.goalAmount) > 0;
  const value = values?.[key];
  return typeof value === "string" && value.trim().length > 0;
}

// Ordered list of parameters still missing for `field`, given what the
// organizer has supplied (and what they already skipped — pass skipped keys
// in `skipped`). Detailed mode adds the optional context questions after
// the required ones; quick mode asks only what is required.
export function missingFieldQuestions(values, field, { detailed = false, skipped = [] } = {}) {
  const target = isStoryField(field) ? field : "story";
  // Accept a Set or an array of skipped keys (the voice guide keeps a Set).
  const skippedSet =
    skipped instanceof Set
      ? skipped
      : new Set(Array.isArray(skipped) ? skipped : []);
  const wanted = [...FIELD_REQUIREMENTS[target]];
  if (detailed) {
    for (const key of DETAILED_EXTRAS) if (!wanted.includes(key)) wanted.push(key);
  }
  return wanted
    .filter((key) => !hasValue(values, key) && !skippedSet.has(key))
    .map((key) => FIELD_QUESTIONS[key]);
}

// The single next question ZENITH should ask, or null when there is nothing
// left to ask for this field — generation may proceed. Never returns a
// question for a parameter that is already supplied or already skipped.
export function nextMissingFieldQuestion(values, field, options = {}) {
  return missingFieldQuestions(values, field, options)[0] || null;
}
