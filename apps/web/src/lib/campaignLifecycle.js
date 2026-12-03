import { reviewCampaignPublication } from "./prepublicationReview.mjs";
import { isBroadPublicLocationLabel } from "./atlasLocations.mjs";
import { SUPPORT_TYPES_MAX, normalizeSupportTypes, supportNeed } from "./supportNeeds.mjs";
import { isTemplateStyle, pruneTemplateParams, validateTemplateParams, validateTemplateStyle } from "./campaignTemplates.js";

// Owner campaign lifecycle rules for the independent IFund frontend.
//
// The database is authoritative, not this file:
//   * public.ifund_campaigns.status is constrained to draft | active | paused
//   * constraint ifund_publish_complete requires a non-empty title, summary and
//     story plus goal_amount > 0 before status can be 'active'
//   * row level security restricts every write to owner_id = auth.uid()
//
// These helpers only mirror that contract so the UI can explain what is
// missing before a save is attempted. They never publish or charge anything.

export const CAMPAIGN_STATUSES = Object.freeze(["draft", "active", "paused"]);

export const CAMPAIGN_CATEGORIES = Object.freeze([
  "medical", "emergency", "education", "community", "animals",
  "business", "creative", "memorial", "disaster_relief", "environment", "other",
]);

export const TITLE_MAX = 150;
export const SUMMARY_MAX = 600;
export const STORY_MAX = 15000;
export const COVER_URL_MAX = 2000;

// The canonical campaign table has no cover_image_is_ai column. Private setup
// metadata records the flag; the public cover URL carries a non-networked
// fragment so public disclosure survives without a new SQL dependency.
const AI_COVER_FRAGMENT = "ifund-ai-artwork";

export function coverIsAI(value) {
  try {
    const parsed = new URL(String(value || ""));
    return parsed.hash.slice(1).split("&").includes(AI_COVER_FRAGMENT);
  } catch { return false; }
}

export function coverImageUrl(value) {
  const original = String(value || "").trim();
  try {
    const parsed = new URL(original);
    if (!parsed.hash.slice(1).split("&").includes(AI_COVER_FRAGMENT)) return original;
    const flags = parsed.hash.slice(1).split("&").filter(flag => flag && flag !== AI_COVER_FRAGMENT);
    parsed.hash = flags.length ? flags.join("&") : "";
    return parsed.href;
  } catch { return original; }
}

export function withCoverProvenance(value, isAI) {
  const clean = coverImageUrl(value);
  if (!clean || isAI !== true) return clean;
  try {
    const parsed = new URL(clean);
    const flags = parsed.hash.slice(1).split("&").filter(Boolean);
    if (!flags.includes(AI_COVER_FRAGMENT)) flags.push(AI_COVER_FRAGMENT);
    parsed.hash = flags.join("&");
    return parsed.href;
  } catch { return clean; }
}

const GOAL_PATTERN = /^\d+(?:\.\d{1,2})?$/;

// draft may be published; active may be paused; paused may be resumed.
// A published campaign is never silently deleted.
const TRANSITIONS = Object.freeze({
  draft: Object.freeze(["draft", "active"]),
  active: Object.freeze(["active", "paused"]),
  paused: Object.freeze(["paused", "active"]),
});

const text = (value) =>
  typeof value === "string" ? value.trim()
    : value === null || value === undefined ? ""
      : String(value).trim();

export function emptyCampaignForm() {
  return {
    title: "", summary: "", story: "",
    category: "community", goal_amount: "", cover_image_url: "", cover_image_is_ai: false,
    map_opt_in: false, public_location_label: "", map_latitude: "", map_longitude: "",
    // Per-category design + support choices. Defaults mean "not chosen":
    // the category signature renders and no support type is claimed.
    support_types: [], template_style: "", template_params: {},
  };
}

export function isCampaignStatus(status) {
  return CAMPAIGN_STATUSES.includes(status);
}

export function canTransition(from, to) {
  if (!isCampaignStatus(to)) return false;
  // No stored record yet: a create may start as a draft or publish directly.
  if (from === null || from === undefined) return to === "draft" || to === "active";
  return (TRANSITIONS[from] || []).includes(to);
}

function coverUrlError(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return true;
    return Boolean(url.username) || Boolean(url.password);
  } catch {
    return true;
  }
}

/**
 * Returns a list of human-readable problems. Empty means the form is usable.
 * `publish: true` adds exactly the conditions the database enforces for
 * status = 'active' so a publish attempt is never sent when it must fail.
 */
export function validateCampaignForm(form, { publish = false } = {}) {
  const value = form || {};
  const errors = [];
  const title = text(value.title);
  const summary = text(value.summary);
  const story = text(value.story);
  const goal = text(value.goal_amount);
  const cover = text(value.cover_image_url);

  if (!title) errors.push("Add a campaign title.");
  else if (title.length > TITLE_MAX) errors.push(`Keep the title to ${TITLE_MAX} characters or fewer.`);
  if (summary.length > SUMMARY_MAX) errors.push(`Keep the short description to ${SUMMARY_MAX} characters or fewer.`);
  if (story.length > STORY_MAX) errors.push(`Keep the story to ${STORY_MAX} characters or fewer.`);
  if (cover.length > COVER_URL_MAX) errors.push("The cover image link is too long.");
  if (!CAMPAIGN_CATEGORIES.includes(value.category)) errors.push("Choose a valid campaign category.");
  if (goal && !GOAL_PATTERN.test(goal)) {
    errors.push("Enter the fundraising goal in USD with up to two decimal places.");
  } else if (goal && (!Number.isFinite(Number(goal)) || !(Number(goal) > 0))) {
    errors.push("Enter a fundraising goal greater than zero.");
  }
  if (cover && coverUrlError(cover)) errors.push("Enter a valid http or https cover image link.");
  // Support and template choices are optional, but a value that reaches
  // this form must be usable: the payload builder would otherwise silently
  // truncate extra picks or drop unknown ones.
  const rawSupport = Array.isArray(value.support_types) ? value.support_types : [];
  if (rawSupport.length > SUPPORT_TYPES_MAX) errors.push("Choose up to three kinds of support.");
  if (rawSupport.some((id) => typeof id !== "string" || supportNeed(id).id !== id)) errors.push("Choose support from the offered list.");
  if (value.template_style && !isTemplateStyle(value.template_style)) errors.push("Choose a valid template look.");
  if (value.template_params !== undefined && (typeof value.template_params !== "object" || value.template_params === null || Array.isArray(value.template_params))) errors.push("Template details must be a list of choices.");

  if (value.map_opt_in === true) {
    const label = text(value.public_location_label);
    if (!isBroadPublicLocationLabel(label)) errors.push("For public Atlas placement, use a broad city or region name (2–80 characters), never an address, unit, or ZIP code.");
    for (const [field, range] of [["map_latitude", 90], ["map_longitude", 180]]) {
      const input = text(value[field]);
      const n = Number(input);
      if (!/^-?\d{1,3}(?:\.\d)?$/.test(input) || !Number.isFinite(n) || Math.abs(n) > range) {
        errors.push("Use approximate public latitude and longitude with at most one decimal place. Never use an exact home address.");
        break;
      }
    }
  }
  if (publish) {
    if (!story) errors.push("Add your campaign story before publishing.");
    if (story) errors.push(...reviewCampaignPublication(value).blockers);
    if (!goal) errors.push("Set a fundraising goal before publishing.");
  }
  return errors;
}

/** Prepublication checklist; database transition trigger is authoritative. */
export function publishReadiness(form) {
  const missing = validateCampaignForm(form, { publish: true });
  const editorial = reviewCampaignPublication(form);
  return { ready: missing.length === 0, missing, editorial, improvements: editorial.findings };
}

/** Normalized column values. Never includes owner_id or server-owned fields. */
export function buildCampaignPayload(form, status) {
  if (!isCampaignStatus(status)) throw new Error("Invalid campaign status.");
  const value = form || {};
  const goal = text(value.goal_amount);
  const cover = text(value.cover_image_url);
  const aiCover = value.cover_image_is_ai === true || coverIsAI(cover);
  return {
    title: text(value.title),
    summary: text(value.summary),
    story: text(value.story),
    category: value.category,
    goal_amount: goal ? Number(goal) : 0,
    cover_image_url: withCoverProvenance(cover, aiCover),
    map_opt_in: value.map_opt_in === true,
    public_location_label: value.map_opt_in === true ? text(value.public_location_label) : null,
    map_latitude: value.map_opt_in === true ? Number(value.map_latitude) : null,
    map_longitude: value.map_opt_in === true ? Number(value.map_longitude) : null,
    // Template + support choices, validated the same way as the draft
    // payload: at most three known support ids, a known style or null,
    // and only known, capped template parameters. These are what make the
    // chosen design survive publishing onto the public campaign record.
    // Parameters are pruned to the current category and selected support,
    // so a changed category or an unpicked "groceries" never leaves stale
    // values that resurface later.
    support_types: normalizeSupportTypes(value.support_types),
    template_style: validateTemplateStyle(value.template_style),
    template_params: pruneTemplateParams(value.template_params, value.category, normalizeSupportTypes(value.support_types)),
    status,
  };
}

export function campaignStatusLabel(status) {
  if (status === "active") return "Published";
  if (status === "paused") return "Paused";
  if (status === "draft") return "Draft";
  return "Unknown";
}

export function campaignStatusTone(status) {
  if (status === "active") return "border-emerald-300 bg-emerald-50 text-emerald-800";
  if (status === "paused") return "border-amber-300 bg-amber-50 text-amber-900";
  return "border-stone-300 bg-stone-100 text-stone-700";
}
