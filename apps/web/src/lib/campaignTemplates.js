/**
 * Campaign starter templates and visual styles.
 *
 * These templates shape the *creation experience* — the category artwork, the
 * writing outline and the live preview. They never invent donations, totals,
 * supporters, testimonials or achievements, and they never alter the campaign
 * ledger, owner authorization or financial calculations. A published campaign
 * keeps the canonical iFund campaign record and its verified data.
 *
 * Per-category signature designs (CATEGORY_DESIGNS) give every category one
 * default look built on its suggested style: a hero treatment, a section
 * order (a permutation of TEMPLATE_SECTIONS), one category-specific callout
 * block fed only by the owner's per-category parameters, and one small
 * choice (a hero emphasis or a single section toggle). The six generic
 * styles remain as an optional "Choose a look" override; the category
 * signature is the default when no style is deliberately picked. The
 * chosen look is stored on the campaign (template_style) and the
 * parameters in template_params, so the design survives publishing —
 * it is not React state that vanishes at publish time.
 *
 * Category ids are exactly the ids allowed by the campaign schema; expanding
 * them requires a reviewed additive migration, not a UI-only change.
 */

export const TEMPLATE_STYLES = Object.freeze([
  {
    id: "clean",
    name: "Clean & professional",
    short: "Calm, credible, easy to read.",
    description:
      "A restrained layout with clear sections and generous spacing. Good when the cause should speak for itself.",
    surface: "from-slate-50 via-white to-cyan-50",
    // Dark-mode hero surface: the same hue family on dark stops. The
    // global dark-mode remap in src/index.css lightens the hero ink to
    // Lunar Ivory but cannot touch gradient stops (it only maps bg-*
    // background-color classes), so without this the light gradient stays
    // cream under cream ink. Renderers apply it alongside `surface`.
    surfaceDark: "dark:from-slate-900 dark:via-slate-950 dark:to-cyan-950",
    accent: "text-cyan-700",
    accentBg: "bg-cyan-600",
    ring: "border-cyan-200",
    recommendedFor: ["medical", "education", "business", "other"],
  },
  {
    id: "warm",
    name: "Warm & personal",
    short: "Close, human and heartfelt.",
    description:
      "Softer surfaces and an intimate reading rhythm. Good for family, memorial and personal needs.",
    surface: "from-rose-50 via-white to-amber-50",
    surfaceDark: "dark:from-rose-950 dark:via-slate-950 dark:to-amber-950",
    accent: "text-rose-700",
    accentBg: "bg-rose-600",
    ring: "border-rose-200",
    recommendedFor: ["emergency", "memorial", "medical", "animals"],
  },
  {
    id: "cosmic",
    name: "Cosmic geometry",
    short: "The iFund signature look.",
    description:
      "Deep space surfaces, thin fluorescent linework and a sense of possibility. Good for bold ideas and new projects.",
    surface: "from-slate-900 via-slate-950 to-indigo-950",
    surfaceDark: "dark:from-slate-900 dark:via-slate-950 dark:to-indigo-950",
    accent: "text-cyan-300",
    accentBg: "bg-cyan-400",
    ring: "border-cyan-400/40",
    recommendedFor: ["creative", "environment", "business", "other"],
  },
  {
    id: "bold",
    name: "Bold & inspirational",
    short: "Big type, clear momentum.",
    description:
      "Strong headings and a confident first screen. Good for urgent needs and ambitious goals.",
    surface: "from-orange-50 via-white to-rose-50",
    surfaceDark: "dark:from-orange-950 dark:via-slate-950 dark:to-rose-950",
    accent: "text-orange-700",
    accentBg: "bg-orange-600",
    ring: "border-orange-200",
    recommendedFor: ["emergency", "disaster_relief", "community", "education"],
  },
  {
    id: "editorial",
    name: "Editorial story",
    short: "Magazine-like and narrative.",
    description:
      "Serif display type and a story-first flow. Good when the journey matters as much as the goal.",
    surface: "from-stone-50 via-white to-emerald-50",
    surfaceDark: "dark:from-stone-900 dark:via-slate-950 dark:to-emerald-950",
    accent: "text-emerald-800",
    accentBg: "bg-emerald-700",
    ring: "border-emerald-200",
    recommendedFor: ["memorial", "creative", "community", "education"],
  },
  {
    id: "community",
    name: "Community impact",
    short: "Collective and forward-looking.",
    description:
      "A shared-progress layout that emphasizes the people and places involved. Good for neighbourhood and group causes.",
    surface: "from-teal-50 via-white to-blue-50",
    surfaceDark: "dark:from-teal-950 dark:via-slate-950 dark:to-blue-950",
    accent: "text-teal-800",
    accentBg: "bg-teal-700",
    ring: "border-teal-200",
    recommendedFor: ["community", "environment", "disaster_relief", "animals"],
  },
]);

export const TEMPLATE_CATEGORIES = Object.freeze([
  {
    id: "emergency",
    label: "Emergency assistance",
    icon: "life-buoy",
    blurb: "Urgent help with housing, food, safety or an unexpected crisis.",
    style: "bold",
    gradient: "from-orange-500/20 via-rose-500/10 to-amber-400/20",
  },
  {
    id: "medical",
    label: "Medical & wellness",
    icon: "heart-pulse",
    blurb: "Treatment, recovery, caregiving and health-related costs.",
    style: "warm",
    gradient: "from-rose-500/20 via-pink-400/10 to-cyan-400/20",
  },
  {
    id: "community",
    label: "Community projects",
    icon: "users",
    blurb: "Local spaces, shared resources and neighbourhood goals.",
    style: "community",
    gradient: "from-teal-500/20 via-cyan-400/10 to-blue-500/20",
  },
  {
    id: "education",
    label: "Education",
    icon: "graduation-cap",
    blurb: "Tuition, training, classroom needs and learning opportunities.",
    style: "clean",
    gradient: "from-cyan-500/20 via-blue-400/10 to-indigo-400/20",
  },
  {
    id: "animals",
    label: "Animals & wildlife",
    icon: "paw-print",
    blurb: "Rescue, veterinary care and habitat protection.",
    style: "warm",
    gradient: "from-amber-500/20 via-lime-400/10 to-emerald-400/20",
  },
  {
    id: "business",
    label: "Small business",
    icon: "store",
    blurb: "Equipment, space, inventory and a first or next step.",
    style: "cosmic",
    gradient: "from-indigo-500/20 via-violet-400/10 to-cyan-400/20",
  },
  {
    id: "creative",
    label: "Creative projects",
    icon: "palette",
    blurb: "Music, film, art, publishing and independent craft.",
    style: "editorial",
    gradient: "from-fuchsia-500/20 via-violet-400/10 to-cyan-400/20",
  },
  {
    id: "environment",
    label: "Planet & environment",
    icon: "leaf",
    blurb: "Conservation, restoration and climate action.",
    style: "community",
    gradient: "from-emerald-500/20 via-teal-400/10 to-cyan-400/20",
  },
  {
    id: "disaster_relief",
    label: "Disaster relief",
    icon: "shield",
    blurb: "Immediate response and recovery after a disaster.",
    style: "bold",
    gradient: "from-red-500/20 via-orange-400/10 to-amber-400/20",
  },
  {
    id: "memorial",
    label: "Memorial",
    icon: "flower",
    blurb: "Honour a life and support the people who loved them.",
    style: "editorial",
    gradient: "from-slate-500/20 via-stone-400/10 to-emerald-400/20",
  },
  {
    id: "other",
    label: "Something else",
    icon: "sparkles",
    blurb: "A personal goal, an idea or a need that does not fit a box.",
    style: "cosmic",
    gradient: "from-cyan-500/20 via-blue-400/10 to-violet-400/20",
  },
]);

export const TEMPLATE_SECTIONS = Object.freeze([
  { id: "story", label: "Your story" },
  { id: "goal", label: "Funding goal" },
  { id: "progress", label: "Progress" },
  { id: "gallery", label: "Image gallery" },
  { id: "updates", label: "Updates" },
  { id: "spending", label: "Spending explanation" },
  { id: "milestones", label: "Milestones" },
  { id: "supporters", label: "Supporter activity" },
  { id: "sharing", label: "Sharing" },
  { id: "creator", label: "Creator information" },
]);

const SECTION_IDS = TEMPLATE_SECTIONS.map((section) => section.id);

/**
 * One signature design per category. `sectionOrder` is a permutation of
 * TEMPLATE_SECTIONS with the category's most important section first.
 * `callout` is the category's own block: its heading plus the parameter
 * keys that feed it — owner-entered values only, never invented facts.
 * `choice` is the category's single small decision (at most two options);
 * `effect` says what it changes: "hero" (hero treatment), "toggle-callout"
 * (show/hide the callout), "toggle-line" (show/hide one callout line),
 * "toggle-section" (show/hide one page section), "layout" (callout line
 * layout) or "param" (the choice IS one of the category's parameters,
 * answered by that parameter's value).
 */
export const CATEGORY_DESIGNS = Object.freeze({
  emergency: {
    hero: "urgency",
    heroNote: "Urgency first — a large goal and deadline strip up front.",
    sectionOrder: ["goal", "story", "progress", "supporters", "updates", "spending", "milestones", "gallery", "sharing", "creator"],
    callout: { id: "immediate-need", label: "What help is needed right now", paramKeys: ["urgency", "immediate_need", "household_size"] },
    choice: { id: "hero_emphasis", label: "Hero", effect: "hero", options: [
      { id: "photo", label: "Hero photo" },
      { id: "banner", label: "Plain urgent banner" },
    ] },
  },
  medical: {
    hero: "care",
    heroNote: "Care first — a soft hero with a recovery timeline strip.",
    sectionOrder: ["spending", "story", "goal", "progress", "updates", "milestones", "supporters", "gallery", "sharing", "creator"],
    callout: { id: "care-costs", label: "Care & costs", paramKeys: ["care_for", "treatment", "recovery_milestone"] },
    choice: { id: "timeline", label: "Recovery timeline", effect: "toggle-line", target: "recovery_milestone", options: [
      { id: "on", label: "Show timeline" },
      { id: "off", label: "Hide timeline" },
    ] },
  },
  community: {
    hero: "collective",
    heroNote: "Collective first — people and progress lead the page.",
    sectionOrder: ["supporters", "progress", "story", "goal", "updates", "gallery", "spending", "milestones", "sharing", "creator"],
    callout: { id: "who-benefits", label: "Who benefits · How to join", paramKeys: ["place", "beneficiary_group", "volunteers_needed"] },
    choice: { id: "volunteer_callout", label: "Volunteer callout", effect: "toggle-line", target: "volunteers_needed", options: [
      { id: "on", label: "Show volunteer callout" },
      { id: "off", label: "Hide volunteer callout" },
    ] },
  },
  education: {
    hero: "clarity",
    heroNote: "Clarity first — what the funding covers, itemised up front.",
    sectionOrder: ["spending", "story", "goal", "progress", "milestones", "updates", "supporters", "gallery", "sharing", "creator"],
    callout: { id: "funding-covers", label: "What the funding covers", paramKeys: ["program", "institution", "term", "funding_use"] },
    choice: { id: "funding_layout", label: "Funding list layout", effect: "layout", options: [
      { id: "list", label: "Itemised list" },
      { id: "paragraph", label: "Paragraph" },
    ] },
  },
  animals: {
    hero: "rescue",
    heroNote: "Rescue first — the animal's profile card sits at the top.",
    sectionOrder: ["story", "goal", "progress", "supporters", "updates", "gallery", "spending", "milestones", "sharing", "creator"],
    callout: { id: "animal-profile", label: "Animal profile", paramKeys: ["animal_name", "species", "shelter_or_rescue", "care_type"] },
    choice: { id: "profile_card", label: "Animal profile card", effect: "toggle-callout", options: [
      { id: "on", label: "Show profile card" },
      { id: "off", label: "Hide profile card" },
    ] },
  },
  business: {
    hero: "venture",
    heroNote: "Venture first — use of funds and milestones lead.",
    sectionOrder: ["spending", "milestones", "goal", "story", "progress", "updates", "supporters", "gallery", "sharing", "creator"],
    callout: { id: "use-of-funds", label: "Use of funds", paramKeys: ["product_or_service", "business_stage", "use_of_funds"] },
    choice: { id: "milestones", label: "Milestone strip", effect: "toggle-section", target: "milestones", options: [
      { id: "on", label: "Show milestones" },
      { id: "off", label: "Hide milestones" },
    ] },
  },
  creative: {
    hero: "story",
    heroNote: "Story first — vision and timeline, then ways to back it.",
    sectionOrder: ["story", "goal", "updates", "progress", "gallery", "spending", "milestones", "supporters", "sharing", "creator"],
    callout: { id: "rewards", label: "Rewards / ways to back", paramKeys: ["medium", "project_timeline", "rewards_offered"] },
    choice: { id: "rewards", label: "Rewards section", effect: "toggle-callout", options: [
      { id: "on", label: "Show rewards" },
      { id: "off", label: "Hide rewards" },
    ] },
  },
  environment: {
    hero: "impact",
    heroNote: "Impact first — an impact strip with owner-entered numbers only.",
    sectionOrder: ["progress", "story", "goal", "spending", "updates", "supporters", "gallery", "milestones", "sharing", "creator"],
    callout: { id: "impact", label: "Impact", paramKeys: ["project_site", "impact_metric_label", "impact_metric_value", "timeline"] },
    choice: { id: "impact_strip", label: "Impact strip", effect: "toggle-callout", options: [
      { id: "on", label: "Show impact strip" },
      { id: "off", label: "Hide impact strip" },
    ] },
  },
  disaster_relief: {
    hero: "response",
    heroNote: "Response first — immediate needs versus recovery, split clearly.",
    sectionOrder: ["goal", "story", "progress", "supporters", "spending", "updates", "milestones", "gallery", "sharing", "creator"],
    callout: { id: "response-phase", label: "Immediate needs vs recovery", paramKeys: ["disaster_type", "phase", "affected_area"] },
    // The phase choice IS the phase parameter: the editor's phase select
    // answers it, so there is no second control to keep in sync.
    choice: { id: "phase", label: "Phase", effect: "param", paramKey: "phase", options: [
      { id: "Immediate response", label: "Immediate response" },
      { id: "Recovery", label: "Recovery" },
    ] },
  },
  memorial: {
    hero: "remembrance",
    heroNote: "Remembrance first — a restrained tribute block leads.",
    sectionOrder: ["story", "goal", "progress", "updates", "supporters", "gallery", "spending", "milestones", "sharing", "creator"],
    callout: { id: "tribute", label: "Tribute", paramKeys: ["honoree_name", "service_or_costs", "family_support_note"] },
    choice: { id: "tribute_quote", label: "Tribute quote", effect: "toggle-callout", options: [
      { id: "on", label: "Show tribute" },
      { id: "off", label: "Hide tribute" },
    ] },
  },
  other: {
    hero: "open",
    heroNote: "Open first — the goal statement leads, sections stay freeform.",
    sectionOrder: ["goal", "story", "progress", "updates", "supporters", "gallery", "spending", "milestones", "sharing", "creator"],
    callout: { id: "goal-statement", label: "Your goal", paramKeys: ["goal_kind", "success_looks_like"] },
    choice: { id: "hero_style", label: "Hero", effect: "hero", options: [
      { id: "cosmic", label: "Cosmic hero" },
      { id: "clean", label: "Clean hero" },
    ] },
  },
});

/**
 * Per-category parameters: optional, owner-entered, length-capped fields
 * shown only for the current category. No field may invent money, donors
 * or outcomes. `kind` is text | select | number | yesno | list.
 * The grocery list is not a category parameter: it belongs to the support
 * selection ("Groceries (with list)") and is validated alongside these
 * fields as the cross-cutting `grocery_list` key (free text, ≤500 chars).
 */
export const TEMPLATE_PARAM_FIELDS = Object.freeze([
  { id: "urgency", category: "emergency", label: "How urgent is this?", kind: "select", options: ["Today", "This week", "This month"] },
  { id: "immediate_need", category: "emergency", label: "What is needed right now?", kind: "text", maxLength: 100, placeholder: "e.g. Rent for this month" },
  { id: "household_size", category: "emergency", label: "Household size (optional)", kind: "number", placeholder: "e.g. 3" },
  { id: "care_for", category: "medical", label: "Who is this care for?", kind: "text", maxLength: 100, placeholder: "e.g. My mother" },
  { id: "treatment", category: "medical", label: "Treatment or care needed", kind: "text", maxLength: 100, placeholder: "e.g. Surgery and recovery care" },
  { id: "recovery_milestone", category: "medical", label: "Recovery milestone", kind: "text", maxLength: 100, placeholder: "e.g. Walking again by spring" },
  { id: "place", category: "community", label: "Place or neighbourhood", kind: "text", maxLength: 100, placeholder: "e.g. Our street in Everett" },
  { id: "beneficiary_group", category: "community", label: "Who benefits?", kind: "text", maxLength: 100, placeholder: "e.g. Families on our block" },
  { id: "volunteers_needed", category: "community", label: "Are volunteers needed?", kind: "yesno" },
  { id: "program", category: "education", label: "Program or course", kind: "text", maxLength: 100, placeholder: "e.g. Nursing degree" },
  { id: "institution", category: "education", label: "School or institution", kind: "text", maxLength: 100, placeholder: "e.g. Everett Community College" },
  { id: "term", category: "education", label: "Term", kind: "text", maxLength: 40, placeholder: "e.g. Fall 2027" },
  { id: "funding_use", category: "education", label: "What the funding covers", kind: "select", options: ["Tuition", "Supplies", "Training", "Scholarship"] },
  { id: "animal_name", category: "animals", label: "Animal's name", kind: "text", maxLength: 100, placeholder: "e.g. Biscuit" },
  { id: "species", category: "animals", label: "Species", kind: "text", maxLength: 40, placeholder: "e.g. Dog" },
  { id: "shelter_or_rescue", category: "animals", label: "Shelter or rescue", kind: "text", maxLength: 100, placeholder: "e.g. Everett Animal Shelter" },
  { id: "care_type", category: "animals", label: "Type of care", kind: "select", options: ["Veterinary", "Rescue", "Habitat"] },
  { id: "business_stage", category: "business", label: "Business stage", kind: "select", options: ["Idea", "Starting", "Growing"] },
  { id: "use_of_funds", category: "business", label: "Use of funds (up to 3)", kind: "list", maxItems: 3, maxLength: 60, placeholder: "e.g. First month of rent" },
  { id: "product_or_service", category: "business", label: "Product or service", kind: "text", maxLength: 100, placeholder: "e.g. Neighbourhood bakery" },
  { id: "medium", category: "creative", label: "Medium", kind: "select", options: ["Music", "Film", "Art", "Writing", "Craft", "Other"] },
  { id: "project_timeline", category: "creative", label: "Project timeline", kind: "text", maxLength: 100, placeholder: "e.g. Record by summer, release in fall" },
  { id: "rewards_offered", category: "creative", label: "Are rewards offered to backers?", kind: "yesno" },
  { id: "project_site", category: "environment", label: "Project site", kind: "text", maxLength: 100, placeholder: "e.g. The creek behind our school" },
  { id: "impact_metric_label", category: "environment", label: "Impact to measure", kind: "text", maxLength: 100, placeholder: "e.g. Trees to plant" },
  { id: "impact_metric_value", category: "environment", label: "Your number for that impact", kind: "text", maxLength: 40, placeholder: "e.g. 200" },
  { id: "timeline", category: "environment", label: "Timeline", kind: "text", maxLength: 100, placeholder: "e.g. Planting through next spring" },
  { id: "disaster_type", category: "disaster_relief", label: "Disaster type", kind: "select", options: ["Fire", "Flood", "Storm", "Earthquake", "Other"] },
  { id: "phase", category: "disaster_relief", label: "Phase", kind: "select", options: ["Immediate response", "Recovery"] },
  // Broad public label only — reuse the Atlas public-location rules, never
  // a private address.
  { id: "affected_area", category: "disaster_relief", label: "Affected area (broad, public)", kind: "text", maxLength: 100, placeholder: "e.g. North Everett" },
  { id: "honoree_name", category: "memorial", label: "Name of the person being honoured", kind: "text", maxLength: 100, placeholder: "e.g. Margaret Rogers" },
  { id: "service_or_costs", category: "memorial", label: "Service or costs", kind: "text", maxLength: 100, placeholder: "e.g. Memorial service and burial costs" },
  { id: "family_support_note", category: "memorial", label: "Note for the family", kind: "text", maxLength: 150, placeholder: "e.g. In lieu of flowers, help with costs" },
  { id: "goal_kind", category: "other", label: "Kind of goal", kind: "select", options: ["Personal goal", "Idea", "Need"] },
  { id: "success_looks_like", category: "other", label: "What does success look like?", kind: "text", maxLength: 150, placeholder: "e.g. A finished prototype I can show" },
]);

export const GROCERY_LIST_MAX = 500;

const STYLE_MAP = new Map(TEMPLATE_STYLES.map((style) => [style.id, style]));
const CATEGORY_MAP = new Map(TEMPLATE_CATEGORIES.map((category) => [category.id, category]));

export function isTemplateStyle(id) {
  return STYLE_MAP.has(id);
}

export function isTemplateCategory(id) {
  return CATEGORY_MAP.has(id);
}

export function templateStyle(id) {
  return STYLE_MAP.get(id) || STYLE_MAP.get("clean");
}

export function templateCategory(id) {
  return CATEGORY_MAP.get(id) || CATEGORY_MAP.get("other");
}

/** The signature design for a category; unknown ids fail closed to "other". */
export function categoryDesign(categoryId) {
  const category = templateCategory(categoryId);
  return CATEGORY_DESIGNS[category.id] || CATEGORY_DESIGNS.other;
}

/** The 2–4 optional parameter fields for one category, in display order. */
export function templateParams(categoryId) {
  const category = templateCategory(categoryId);
  return TEMPLATE_PARAM_FIELDS.filter((field) => field.category === category.id);
}

export function templateParamField(fieldId) {
  return TEMPLATE_PARAM_FIELDS.find((field) => field.id === fieldId) || null;
}

/** A stored style id, or null when it is not one of the six generic styles. */
export function validateTemplateStyle(styleId) {
  return isTemplateStyle(styleId) ? styleId : null;
}

/** The style that renders: a deliberately picked style, else the category signature. */
export function resolveTemplateStyle(categoryId, styleId) {
  return isTemplateStyle(styleId) ? styleId : templateCategory(categoryId).style;
}

/** The category's chosen design option, from stored params; first option is the default. */
export function resolveDesignChoice(categoryId, params = {}) {
  const design = categoryDesign(categoryId);
  const choice = design.choice;
  const clean = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  if (choice.paramKey) {
    const value = clean[choice.paramKey];
    return choice.options.some((option) => option.id === value) ? value : choice.options[0].id;
  }
  const stored = clean.design_choice && typeof clean.design_choice === "object"
    ? clean.design_choice[choice.id] : undefined;
  return choice.options.some((option) => option.id === stored) ? stored : choice.options[0].id;
}

/** Sections in the category's order, minus any section its choice hides. */
export function visibleTemplateSections(categoryId, params = {}) {
  const design = categoryDesign(categoryId);
  const choice = design.choice;
  const selected = resolveDesignChoice(categoryId, params);
  if (choice.effect === "toggle-section" && selected === "off") {
    return design.sectionOrder.filter((id) => id !== choice.target);
  }
  return [...design.sectionOrder];
}

function formatParamValue(field, value) {
  if (field.kind === "yesno") return value === true ? "Yes" : value === false ? "No" : "";
  if (field.kind === "number") return Number.isSafeInteger(value) ? String(value) : "";
  if (field.kind === "list") {
    return Array.isArray(value)
      ? value.filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim())
      : [];
  }
  return typeof value === "string" ? value.trim() : "";
}

/**
 * The category callout as data: heading plus one line per filled parameter.
 * Returns null when the category's choice hides the callout. When nothing
 * is filled yet, `empty` is true and the caller renders "Ready for your
 * content" — never an invented value. `layout` is "list" or "paragraph"
 * for the education funding-layout choice.
 */
export function templateCallout(categoryId, params = {}) {
  const design = categoryDesign(categoryId);
  const choice = design.choice;
  const selected = resolveDesignChoice(categoryId, params);
  if (choice.effect === "toggle-callout" && selected === "off") return null;
  const clean = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  const lines = [];
  for (const key of design.callout.paramKeys) {
    if (choice.effect === "toggle-line" && choice.target === key && selected === "off") continue;
    const field = templateParamField(key);
    if (!field) continue;
    const value = formatParamValue(field, clean[key]);
    if (field.kind === "list") {
      if (value.length) lines.push({ key, label: field.label, value, list: true });
    } else if (value !== "") {
      lines.push({ key, label: field.label, value });
    }
  }
  return {
    id: design.callout.id,
    heading: design.callout.label,
    lines,
    empty: lines.length === 0,
    layout: choice.effect === "layout" ? selected : "list",
  };
}

const TEMPLATE_FIELD_MAP = new Map(TEMPLATE_PARAM_FIELDS.map((field) => [field.id, field]));
const TEMPLATE_CHOICE_MAP = new Map(
  Object.values(CATEGORY_DESIGNS).map((design) => [design.choice.id, design.choice]),
);

/**
 * Sanitise stored template parameters: unknown keys are dropped, text is
 * trimmed and capped, selects must match an offered option, numbers must
 * be a household-size integer, yes/no must be boolean, lists keep at most
 * their capped items. The cross-cutting grocery list (free text, ≤500
 * chars, owner-typed) and design choices are validated the same way.
 * Returns {} for anything unusable — never a fabricated parameter.
 */
export function validateTemplateParams(params) {
  if (!params || typeof params !== "object" || Array.isArray(params)) return {};
  const clean = {};
  for (const [key, value] of Object.entries(params)) {
    const field = TEMPLATE_FIELD_MAP.get(key);
    if (!field) continue;
    if (field.kind === "text") {
      const text = typeof value === "string" ? value.trim().slice(0, field.maxLength) : "";
      if (text) clean[key] = text;
    } else if (field.kind === "select") {
      if (typeof value === "string" && field.options.includes(value)) clean[key] = value;
    } else if (field.kind === "number") {
      const n = typeof value === "number" ? value : Number(value);
      if (Number.isSafeInteger(n) && n >= 1 && n <= 99) clean[key] = n;
    } else if (field.kind === "yesno") {
      if (typeof value === "boolean") clean[key] = value;
    } else if (field.kind === "list") {
      if (Array.isArray(value)) {
        const items = value
          .filter((item) => typeof item === "string")
          .map((item) => item.trim().slice(0, field.maxLength))
          .filter(Boolean)
          .slice(0, field.maxItems);
        if (items.length) clean[key] = items;
      }
    }
  }
  if (typeof params.grocery_list === "string") {
    const list = params.grocery_list.trim().slice(0, GROCERY_LIST_MAX);
    if (list) clean.grocery_list = list;
  }
  if (params.design_choice && typeof params.design_choice === "object" && !Array.isArray(params.design_choice)) {
    const choices = {};
    for (const [choiceId, optionId] of Object.entries(params.design_choice)) {
      const choice = TEMPLATE_CHOICE_MAP.get(choiceId);
      if (choice && choice.options.some((option) => option.id === optionId)) choices[choiceId] = optionId;
    }
    if (Object.keys(choices).length) clean.design_choice = choices;
  }
  return clean;
}

/**
 * Drop template parameters that no longer belong to the campaign: fields of
 * a previous category, a grocery list kept after "groceries" was unpicked,
 * and design choices of another category. Stale values are invisible (the
 * callout and WaysToHelp only read the current category / selected support)
 * but they persist and resurface if the owner re-selects — so prune them
 * where the record is built, not just where it renders.
 */
export function pruneTemplateParams(params, categoryId, supportTypes = []) {
  const clean = validateTemplateParams(params);
  const category = templateCategory(categoryId);
  const keep = new Set(templateParams(category.id).map((field) => field.id));
  const selected = Array.isArray(supportTypes) ? supportTypes : [];
  for (const key of Object.keys(clean)) {
    if (key === "grocery_list") {
      if (!selected.includes("groceries")) delete clean[key];
      continue;
    }
    if (key === "design_choice") {
      const choice = categoryDesign(category.id).choice;
      const kept = {};
      if (clean.design_choice[choice.id] !== undefined) kept[choice.id] = clean.design_choice[choice.id];
      if (Object.keys(kept).length) clean.design_choice = kept;
      else delete clean.design_choice;
      continue;
    }
    if (!keep.has(key)) delete clean[key];
  }
  return clean;
}

/** Styles that suit a category, best match first. */
export function recommendedTemplates(categoryId) {
  const category = templateCategory(categoryId);
  return [...TEMPLATE_STYLES].sort((a, b) => {
    const score = (style) =>
      (style.id === category.style ? 2 : 0) +
      (style.recommendedFor.includes(category.id) ? 1 : 0);
    return score(b) - score(a);
  });
}

/**
 * A writing outline the owner can use or ignore. It contains prompts rather
 * than invented facts, so it never adds a claim the owner did not make.
 */
export function templateOutline(categoryId) {
  const category = templateCategory(categoryId);
  return [
    { heading: "What this is for", prompt: `Describe the ${category.label.toLowerCase()} need or goal in your own words.` },
    { heading: "Why it matters now", prompt: "Share what has changed, what you have already tried, and why support would help at this moment." },
    { heading: "What the money will do", prompt: "List the specific costs you expect and what happens if the goal is reached." },
    { heading: "Who is involved", prompt: "Introduce yourself or the people and group this supports. Only include information they have agreed to share." },
    { heading: "How supporters can help", prompt: "Explain what a contribution, a share or a connection would make possible." },
  ];
}

export function outlineToStory(categoryId) {
  return templateOutline(categoryId)
    .map((section) => `${section.heading}\n${section.prompt}`)
    .join("\n\n");
}

/**
 * Apply a template link to a campaign form without overwriting anything the
 * owner already typed. Only an empty/new form receives the outline.
 */
export function applyTemplateToForm(form, { category, template, withOutline = false } = {}) {
  const next = { ...form };
  if (isTemplateCategory(category)) next.category = category;
  if (withOutline && !String(next.story || "").trim()) {
    next.story = outlineToStory(next.category);
  }
  return { form: next, style: templateStyle(template).id };
}
