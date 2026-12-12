// Permanent Cloudflare writing service. Native generation stores a private
// suggestion receipt; campaign content changes only when the owner saves it.
import { isStoryField, isStoryAdjustAction } from "../lib/storyFieldAdjust.mjs";

export function makeDraftRequest({ details, beneficiary, need, cause, goal }) {
  const text = String(details || "")
    .trim()
    .slice(0, 1500);
  if (text.length < 12)
    throw new Error("Provide at least 12 characters about your campaign.");
  const tidy = (v) =>
    String(v || "")
      .trim()
      .slice(0, 100);
  const goalAmount = Number(goal);
  return {
    details: text,
    answers: {
      beneficiary: tidy(beneficiary),
      need: tidy(need),
      cause: tidy(cause),
    },
    goal: Number.isFinite(goalAmount) && goalAmount > 0 ? goalAmount : null,
  };
}

export function validateDraftSuggestion(data, section = false) {
  if (section) {
    if (
      data?.assistance !== "assisted" ||
      data.ai_inference !== true ||
      typeof data.section !== "string" ||
      !data.section.trim() ||
      data.section.length > 6000
    )
      throw new Error("Drafting returned an incomplete section.");
    return {
      titles: [],
      summaries: [],
      story: data.section,
      imagePrompt: "",
      assistance: "assisted",
    };
  }
  const strings = (items, count, max) =>
    Array.isArray(items) &&
    items.length === count &&
    items.every(
      (value) =>
        typeof value === "string" && value.trim() && value.length <= max,
    );
  if (
    !data ||
    !strings(data.titles, 5, 160) ||
    !strings(data.summaries, 2, 600) ||
    typeof data.story !== "string" ||
    !data.story.trim() ||
    data.story.length > 15000 ||
    !["outline", "assisted"].includes(data.assistance) ||
    data.ai_inference !== (data.assistance === "assisted") ||
    typeof data.image_prompt !== "string" ||
    !data.image_prompt.trim() ||
    data.image_prompt.length > 2000
  ) {
    throw new Error("Drafting returned an incomplete suggestion.");
  }
  return {
    titles: data.titles,
    summaries: data.summaries,
    story: data.story,
    imagePrompt: typeof data.image_prompt === "string" ? data.image_prompt : "",
    assistance: data.assistance,
  };
}

// One shared POST to the campaign-preview gateway for whole drafts,
// section rewrites and per-field generate/adjust, so all three ride the
// same auth, session-change check, queue handling and error handling.
async function postCampaignPreview(
  client,
  payload,
  { requestId, fetcher = fetch } = {},
) {
  const { data: auth, error: authError } = await client.auth.getSession();
  if (authError || !auth?.session?.access_token)
    throw new Error("Please sign in to prepare campaign suggestions.");
  const id = requestId || crypto.randomUUID();
  const response = await fetcher("/api/services/story_agent/campaign-preview", {
    method: "POST",
    headers: {
      authorization: "Bearer " + auth.session.access_token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...payload, request_id: id }),
    signal: AbortSignal.timeout(90000),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      "Campaign suggestions are unavailable. Your current text was not changed.",
    );
  }
  const { data: current, error: changed } = await client.auth.getSession();
  const actor = auth.session.user?.id;
  if (
    changed ||
    !current?.session ||
    (actor
      ? current.session.user?.id !== actor
      : current.session.access_token !== auth.session.access_token)
  )
    throw new Error(
      "Your account changed. Reopen the writing assistant before continuing.",
    );
  if (response.status === 202) {
    if (data?.state !== "queued" || data.request_id !== id)
      throw new Error(
        "Your saved writing request could not be confirmed. Your current text is unchanged.",
      );
    throw Object.assign(
      new Error(
        "Your writing request is saved. Resume it here or in your writing assistant when capacity is available.",
      ),
      { code: "queued" },
    );
  }
  if (!response.ok)
    throw Object.assign(
      new Error(
        data.error ||
          "Campaign suggestions are unavailable. Your current text was not changed.",
      ),
      { code: data.code },
    );
  return data;
}

export async function requestCampaignDraft(
  client,
  input,
  { requestId, fetcher = fetch } = {},
) {
  const data = await postCampaignPreview(
    client,
    {
      ...makeDraftRequest(input),
      ...(input.section ? { section: input.section } : {}),
      ...(input.writing_preferences ? { writing_preferences: input.writing_preferences } : {}),
      ...(input.campaign_id ? { campaign_id: input.campaign_id } : {}),
    },
    { requestId, fetcher },
  );
  return validateDraftSuggestion(data, Boolean(input.section));
}

export function validateFieldAdjustment(data, field) {
  if (
    !data ||
    typeof data !== "object" ||
    data.field !== field ||
    typeof data.text !== "string" ||
    !data.text.trim()
  )
    throw new Error("The writing assistant returned an incomplete suggestion.");
  return {
    field,
    text: data.text.trim(),
    assistance: data.assistance ?? "assisted",
    ai_inference: data.ai_inference === true,
  };
}

// Per-field generate/adjust through the same gateway as whole drafts.
// input: { details, beneficiary, need, cause, goal, field, adjust,
// currentText, writing_preferences, campaign_id, nonprofit }.
// field is "title" | "summary" | "story"; adjust is "regenerate" |
// "shorten" | "longer" | "moreEmotional" | "moreFactual". currentText is
// the field's current wording (required for every action except
// regenerate). nonprofit, when given, is { name, permissionDocumented,
// descriptor } — the server enforces the generic-descriptor rule on it.
// A fresh request id (the default) charges a brand-new generation,
// matching the whole-draft re-produce semantics.
export async function requestFieldAdjust(
  client,
  input,
  { requestId, fetcher = fetch } = {},
) {
  if (!isStoryField(input?.field))
    throw new Error("Choose a campaign field to generate.");
  if (!isStoryAdjustAction(input?.adjust))
    throw new Error("Choose an adjustment for this field.");
  if (
    input.adjust !== "regenerate" &&
    (typeof input.currentText !== "string" || !input.currentText.trim())
  )
    throw new Error(
      "Keep the current text to adjust it — or choose Regenerate for a fresh version.",
    );
  const data = await postCampaignPreview(
    client,
    {
      ...makeDraftRequest(input),
      field: input.field,
      adjust: input.adjust,
      ...(input.currentText ? { current_text: input.currentText } : {}),
      ...(input.writing_preferences ? { writing_preferences: input.writing_preferences } : {}),
      ...(input.campaign_id ? { campaign_id: input.campaign_id } : {}),
      ...(input.nonprofit ? { nonprofit: input.nonprofit } : {}),
    },
    { requestId, fetcher },
  );
  return validateFieldAdjustment(data, input.field);
}
