// One-click campaign/goal analysis report assembly (UX Slice 2).
// Pure and deterministic: reuses the readiness scorer, goal channels and
// editorial review. No AI inference, no invented funding, eligibility or
// group-join capability. Readiness is editorial completeness, never a
// success probability (the scorer's disclosure is carried through).
import { calculateCampaignReadiness } from "./campaignReadinessScore.mjs";
import { analyzeGoalSuccess } from "./goalSuccessAnalysis.mjs";
import { reviewCampaignPublication } from "./prepublicationReview.mjs";
import { reviewCampaignWideEditorial, proposeCampaignWidePunctuation, proposeCampaignWideRedundancy } from "./campaignEditorialImprovements.mjs";

export const ANALYSIS_STAGES = Object.freeze([
  { n: 1, id: "ratings", name: "Ratings", hint: "How complete your write-up is" },
  { n: 2, id: "fix-first", name: "Fix first", hint: "Quick wins, linked to the field" },
  { n: 3, id: "funding", name: "Funding options", hint: "Channels + checked opportunities" },
  { n: 4, id: "next-steps", name: "Your next steps", hint: "One numbered checklist" },
  { n: 5, id: "groups", name: "Groups & accounts", hint: "Join here, or connect + approve" },
  { n: 6, id: "ask-nexus", name: "Ask NEXUS", hint: "Optional AI summary" },
]);

const STRATEGY_CHECKS = Object.freeze([
  ["has_clear_title", "A specific, descriptive title", "campaign-title"],
  ["has_summary", "An understandable short summary", "campaign-summary"],
  ["has_story", "A detailed campaign story", "campaign-story"],
  ["has_goal", "A fundraising target", "campaign-goal"],
  ["has_cover_reference", "A campaign cover reference", "campaign-cover"],
]);

const findingField = finding =>
  finding.field === "title" || finding.id === "title_repetition" ? "campaign-title"
  : finding.field === "summary" || finding.id === "summary_repeated" ? "campaign-summary"
  : finding.id === "budget_clarity" ? "campaign-goal" : "campaign-story";

// Mission (goal) subjects have no cover image or cash goal of their own, so
// those two readiness categories are excluded rather than scored as zero.
const MISSION_RATING_KEYS = Object.freeze(["title", "summary", "story", "purpose", "category"]);

export function missionToAnalysisSubject(mission = {}) {
  return {
    id: mission.id || "",
    title: mission.title || "",
    summary: mission.summary || mission.desired_outcome || "",
    story: [mission.desired_outcome, mission.original_prompt].filter(Boolean).join("\n\n"),
    category: mission.goal_type || "other",
    goal_amount: null,
    cover_image_url: "",
  };
}

/**
 * Assemble the full report for one owned campaign (or mission subject).
 * strategyRow: the owner's row from ifund_owner_campaign_strategy_readiness,
 * or null when unavailable (reported honestly, never fabricated).
 */
export function buildAnalysisReport(subject = {}, { kind = "campaign", strategyRow = null, sharingPlan = false } = {}) {
  const readiness = calculateCampaignReadiness(subject, { sharingPlan });
  const rows = kind === "mission"
    ? readiness.rows.filter(row => MISSION_RATING_KEYS.includes(row.key))
    : readiness.rows;
  const ratings = {
    rows: rows.map(row => ({ ...row, pct: row.max ? Math.round((row.earned / row.max) * 100) : 0 })),
    total: rows.reduce((sum, row) => sum + row.earned, 0),
    max: rows.reduce((sum, row) => sum + row.max, 0),
    disclosure: readiness.disclosure,
    tips: rows.filter(row => row.earned < row.max)
      .sort((a, b) => (b.max - b.earned) - (a.max - a.earned)),
  };

  const editorial = reviewCampaignPublication(subject);
  const wide = reviewCampaignWideEditorial(subject);
  // Concrete suggested values for the deterministic fixes: punctuation and
  // exact-duplicate removal propose a full replacement value the owner can
  // Apply (groundedAnalysisApply.mjs validates it against the backend
  // limits). Every other finding keeps only its Open-field link — no value
  // is invented for advice that needs the owner's own words or facts.
  const punctuation = proposeCampaignWidePunctuation(subject);
  const redundancy = proposeCampaignWideRedundancy(subject);
  const suggestedFor = finding => {
    const punctField = { title_spacing: "title", summary_punctuation: "summary",
      story_punctuation: "story", story_terminal_punctuation: "story",
      excess_punctuation: "story", multiple_spaces: "story" }[finding.id];
    if (punctField && punctuation.after[punctField] !== punctuation.before[punctField])
      return { applyField: punctField, suggestedValue: punctuation.after[punctField] };
    const redundantField = { summary_redundancy: "summary", story_redundancy: "story",
      repeated_sentences: "story" }[finding.id];
    if (redundantField && redundancy.after[redundantField] !== redundancy.before[redundantField])
      return { applyField: redundantField, suggestedValue: redundancy.after[redundantField] };
    return {};
  };
  const findings = [...editorial.findings, ...wide.filter(f => !editorial.findings.some(g => g.id === f.id))]
    .slice(0, 6)
    .map(finding => ({ id: finding.id, title: finding.title, advice: finding.advice, field: findingField(finding), ...suggestedFor(finding) }));

  const checks = strategyRow
    ? STRATEGY_CHECKS.map(([key, label, field]) => ({ key, label, field, present: strategyRow[key] === true }))
    : null;

  const goal = analyzeGoalSuccess(subject);

  // Numbered checklist: biggest rating gaps first, then editorial fixes,
  // then the most relevant funding channels. Capped so it stays scannable.
  const steps = [];
  for (const tip of ratings.tips.slice(0, 3))
    steps.push({ id: "tip-" + tip.key, label: tip.label + ": " + tip.tip, field: tip.field, stage: 1 });
  for (const finding of findings.slice(0, 2))
    if (!steps.some(step => step.field === finding.field))
      steps.push({ id: "fix-" + finding.id, label: finding.title + " — " + finding.advice, field: finding.field, stage: 2 });
  for (const channel of goal.channels.filter(c => c.relevance !== "optional").slice(0, 3))
    steps.push({ id: "channel-" + channel.id, label: channel.title + ": " + channel.start, route: channel.route, stage: 3 });
  steps.push({ id: "groups", label: "Join an IFund community, or connect an account and approve any external group yourself.", stage: 5 });

  return {
    kind,
    title: goal.title,
    target: goal.target,
    ratings,
    fixFirst: { findings, checks, checksUnavailable: strategyRow === null && kind === "campaign" },
    funding: { channels: goal.channels, suggestedNextStep: goal.suggestedNextStep, disclaimer: goal.disclaimer },
    steps: steps.slice(0, 8).map((step, index) => ({ ...step, n: index + 1 })),
  };
}

export const analysisHref = (kind, id) =>
  (kind === "mission" ? "/missions/" : "/campaigns/") + encodeURIComponent(id || "") + "/analysis";
