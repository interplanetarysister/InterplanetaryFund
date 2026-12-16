/** Support is broader than cash fundraising. Used by Missions and campaign preparation.
 * Money remains separate from in-kind quantity; no invented USD valuation.
 *
 * A campaign or Mission may name up to three kinds of support
 * (SUPPORT_TYPES_MAX). The options are grouped so the choice reads as a
 * short list, not a wall: Cash / Financial, Social Networking, and
 * Material / Items. "Not sure yet" is exclusive: picking it clears every
 * other selection, and it is the fail-closed value for unknown input.
 *
 * Legacy ids keep working: the old single-select "transport" resolves to
 * the new "vehicle" option, and any unknown value resolves to
 * "unspecified". The stored single support_type is the first selected id
 * (or "unspecified"); the stored array is support_types.
 *
 * Crypto and investment are labels only. Crypto is not currently
 * accepted — no provider, no wallet is invented — and
 * investment means introductions / expressions of interest only: no
 * investment is promised or arranged by IFund, and no live financial
 * transaction is created by choosing either option. */
export const SUPPORT_TYPES_MAX = 3;

export const SUPPORT_NEED_GROUPS = Object.freeze([
  { id: "cash", label: "Cash / Financial" },
  { id: "social", label: "Social Networking" },
  { id: "material", label: "Material / Items" },
]);

export const SUPPORT_NEEDS = Object.freeze([
  // Group A — Cash / Financial
  { id: "money", label: "Money, donations or investors", examples: "Donations, grants, sponsors, capital, financial aid", cash: true, group: "cash" },
  { id: "crypto", label: "Crypto (label only — not currently accepted)", examples: "Naming crypto interest only; crypto gifts are not currently accepted", cash: true, group: "cash" },
  { id: "investment", label: "Investment / equity interest", examples: "Investor introductions and expressions of interest only. No investment is promised or arranged by IFund.", cash: false, group: "cash" },
  { id: "financial_help", label: "Financial guidance", examples: "Budgeting, grants research, fundraising coaching", cash: false, group: "cash" },
  // Group B — Social Networking
  { id: "encouragement", label: "Encouragement & moral support", examples: "Kind words, check-ins, someone in your corner", cash: false, group: "social" },
  { id: "social_outreach", label: "Social outreach & sharing", examples: "Sharing the campaign, spreading the word, reaching new people", cash: false, group: "social" },
  { id: "networking", label: "Networking connections", examples: "Introductions to people, groups and organisations that can help", cash: false, group: "social" },
  { id: "professional_resources", label: "Someone to dedicate professional resources", examples: "A professional offering their time, skills or resources", cash: false, group: "social" },
  { id: "people", label: "Emotional support and connections", examples: "Mentors, friends, networking, peer support, advocacy", cash: false, group: "social" },
  { id: "skills", label: "Volunteers and professional help", examples: "Teaching, legal help, training, labor, technical expertise", cash: false, group: "social" },
  // Group C — Material / Items
  { id: "vehicle", label: "A car / vehicle", examples: "A car or vehicle, repairs, replacement parts, transit passes, rides", cash: false, group: "material" },
  { id: "toiletries", label: "Toiletries & personal care", examples: "Soap, shampoo, toothpaste, diapers, personal care items", cash: false, group: "material" },
  { id: "furniture", label: "Furniture & household goods", examples: "Beds, tables, chairs, appliances, household goods", cash: false, group: "material" },
  { id: "groceries", label: "Groceries (with list)", examples: "Food and household groceries — add your list below", cash: false, group: "material" },
  { id: "clothing", label: "Clothing & shoes", examples: "Clothes, shoes, coats, everyday wear", cash: false, group: "material" },
  { id: "equipment", label: "Equipment, tools and materials", examples: "Business equipment, computers, construction or art supplies", cash: false, group: "material" },
  { id: "essentials", label: "Everyday essentials", examples: "Groceries, diapers, clothes, cleaners, cookware, school supplies", cash: false, group: "material" },
  { id: "home", label: "Housing and household needs", examples: "Rent, safe shelter, utilities, repairs", cash: false, group: "material" },
  { id: "care", label: "Health, accessibility and care", examples: "Caregiving, appointments, medical equipment, mobility aids", cash: false, group: "material" },
  { id: "learning", label: "Education and opportunities", examples: "Tutoring, courses, scholarships, apprenticeships", cash: false, group: "material" },
  { id: "community", label: "Community, animals and environmental needs", examples: "Community projects, rescue, supplies, conservation", cash: false, group: "material" },
  { id: "other", label: "Something else", examples: "Describe what would help you achieve your goal", cash: false, group: "material" },
  { id: "unspecified", label: "Not sure yet", examples: "Describe what would help in your own words", cash: false, group: "material" },
]);

// Legacy single-select ids that were split or renamed. An old stored value
// resolves to its replacement instead of failing or inventing a new need.
const LEGACY_SUPPORT_NEED_IDS = Object.freeze({ transport: "vehicle" });

const NEED_MAP = new Map(SUPPORT_NEEDS.map((item) => [item.id, item]));

export function supportNeed(value) {
  const id = LEGACY_SUPPORT_NEED_IDS[String(value || "")] || String(value || "");
  return NEED_MAP.get(id) || NEED_MAP.get("unspecified");
}

/** Grouped options for a checkbox group: each group with its items, in order. */
export function groupedSupportNeeds() {
  return SUPPORT_NEED_GROUPS.map((group) => ({
    ...group,
    items: SUPPORT_NEEDS.filter((item) => item.group === group.id),
  }));
}

function rawSupportTypeList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value) return [value];
  return [];
}

/**
 * Normalise any stored or submitted support selection to at most
 * SUPPORT_TYPES_MAX ids. Unknown ids are dropped (a lone unknown value
 * fails closed to "unspecified", as the old single-select did); duplicates
 * collapse; "unspecified" clears every other selection; an empty input
 * stays empty (unanswered), it is never upgraded to a claim.
 */
export function normalizeSupportTypes(value) {
  const raw = rawSupportTypeList(value);
  // Only an explicit "Not sure yet" clears the rest. An unknown id merely
  // resolves to unspecified for a single lookup; inside a list it is dropped.
  if (raw.includes("unspecified")) return ["unspecified"];
  const seen = [];
  for (const item of raw) {
    const need = supportNeed(item);
    if (need.id === "unspecified") continue;
    if (!seen.includes(need.id)) seen.push(need.id);
    if (seen.length >= SUPPORT_TYPES_MAX) break;
  }
  // A non-empty input with no usable id fails closed to "unspecified", as
  // the old single-select did; an empty input stays unanswered.
  if (seen.length === 0 && raw.length > 0) return ["unspecified"];
  return seen;
}

/** The need records for a single id or an array of ids, normalised. */
export function supportTypes(value) {
  return normalizeSupportTypes(value).map((id) => supportNeed(id));
}

/** The legacy single value for a selection: first selected id, or "unspecified". */
export function firstSupportType(value) {
  return normalizeSupportTypes(value)[0] || "unspecified";
}

function chosenSupportLabels(value) {
  return supportTypes(value)
    .filter((need) => need.id !== "unspecified")
    .map((need) => need.label);
}

// An unanswered optional selector is not a classification. Never write a
// fabricated "Support wanted" summary or investigation prompt for it.
export function missionSupportSummary(value) {
  const labels = chosenSupportLabels(value);
  return labels.length ? "Support wanted: " + labels.join(", ") : "";
}
export function missionSupportPrompt(value) {
  const labels = chosenSupportLabels(value);
  return labels.length ? "\nType of support to investigate: " + labels.join(", ") : "";
}
export function missionSupportFields(value) {
  const summary = missionSupportSummary(value);
  return summary ? { summary } : {};
}
export function missionGoalTypeForSupport(value) {
  const first = supportTypes(value)[0];
  const id = first ? first.id : "unspecified";
  return ({
    money: "personal", crypto: "personal", investment: "business",
    financial_help: "personal", encouragement: "personal",
    social_outreach: "community", networking: "personal",
    professional_resources: "business", people: "personal",
    skills: "education", vehicle: "personal", toiletries: "personal",
    furniture: "personal", groceries: "emergency", clothing: "personal",
    essentials: "emergency", home: "personal", care: "personal",
    equipment: "business", learning: "education", community: "community",
    other: "other",
  })[id] || "other";
}
