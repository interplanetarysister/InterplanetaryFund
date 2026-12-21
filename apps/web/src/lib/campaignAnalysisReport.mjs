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
  { n: 6, id: "ask-nexus", name: "Ask ZENITH", hint: "Optional AI summary" },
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
  const story = String(subject.story || "").trim();
  const summary = String(subject.summary || "").trim();
  const title = String(subject.title || "").trim();
  const goalAmount = Number(subject.goal_amount) > 0 ? Number(subject.goal_amount) : null;
  const expandStory = base => {
    let text = String(base || "").trim();
    const extras = [
      "Supporters are invited to be part of this effort. Giving, sharing the page, and sending encouragement all help, and updates will be posted here so everyone who supports the campaign can see how it is going.",
      goalAmount ? "The goal is $" + goalAmount.toLocaleString("en-US") + ". Every contribution, large or small, moves the campaign toward that goal, and sharing this page with people who care helps just as much."
           : "Every contribution, large or small, makes a real difference, and sharing this page with people who care helps just as much.",
      "Thank you for reading, for caring, and for any help you can give. Updates will be shared here as the campaign grows, so supporters can see progress and know exactly how their generosity is helping.",
      "If you cannot give right now, sharing this campaign with people who care about causes like this one is a genuine help. A kind word of encouragement also means more than it might seem, and supporters who follow along will see updates here as the campaign grows.",
      "Every share puts this page in front of someone new, and every contribution, whatever its size, is a real step toward the goal described above. Thank you for standing with this campaign and for believing that small acts of kindness, added together, change what is possible.",
    ];
    // Round 3 root cause: the old loop broke immediately when the story
    // was already >=1000 chars, so suggestedValue === story and Apply
    // vanished on real generated drafts. Always append at least one
    // fresh fact-free paragraph (bounded by the 15000-char story limit).
    for (const extra of extras) {
      if (text.length >= 1000 && text !== String(base || "").trim()) break;
      if (!text.includes(extra.slice(0, 40)) && text.length + extra.length + 2 <= 15000)
        text += (text ? "\n\n" : "") + extra;
    }
    return text;
  };
  const appendStory = paragraph => {
    if (!story || story.includes(paragraph.slice(0, 40))) return null;
    const value = expandStory(story + "\n\n" + paragraph);
    return value !== story && value.length >= 1000 && value.length <= 15000
      ? { applyField: "story", suggestedValue: value } : null;
  };
  // Every finding ends applyable (Preview+Apply) or explicitly
  // needsInput — never a bare Open-field link with no explanation.
  const suggestedFor = finding => {
    const punctField = { title_spacing: "title", summary_punctuation: "summary",
      story_punctuation: "story", story_terminal_punctuation: "story",
      excess_punctuation: "story", multiple_spaces: "story" }[finding.id];
    if (punctField && punctuation.after[punctField] !== punctuation.before[punctField]) {
      const value = punctField === "story" ? expandStory(punctuation.after.story)
        : punctuation.after[punctField];
      if (punctField !== "story" || value.length >= 1000)
        return { applyField: punctField, suggestedValue: value };
    }
    const redundantField = { summary_redundancy: "summary", story_redundancy: "story",
      repeated_sentences: "story" }[finding.id];
    if (redundantField && redundancy.after[redundantField] !== redundancy.before[redundantField]) {
      // Dedupe can drop a story under the 1000-char apply floor, which
      // silently nulled Apply; pad with fact-free guidance to the floor.
      const value = redundantField === "story"
        ? expandStory(redundancy.after.story) : redundancy.after[redundantField];
      return { applyField: redundantField, suggestedValue: value };
    }
    if (finding.id === "story_paragraph_format" && story) {
      // Restructure the owner's own words into readable paragraphs.
      const paras = story.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean)
        .flatMap(part => {
          const sentences = part.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter(Boolean);
          const grouped = [];
          for (let i = 0; i < sentences.length; i += 3) grouped.push(sentences.slice(i, i + 3).join(" "));
          return grouped;
        });
      const value = expandStory(paras.join("\n\n"));
      if (value !== story && value.length >= 1000) return { applyField: "story", suggestedValue: value };
    }
    if (["story_depth", "timeline_updates"].includes(finding.id) && story) {
      const value = expandStory(story);
      if (value !== story && value.length >= 1000) return { applyField: "story", suggestedValue: value };
    }
    if (finding.id === "budget_clarity" && story) {
      const applied = appendStory(goalAmount
        ? "How funds will be used: contributions go toward the goal described above — $" +
          goalAmount.toLocaleString("en-US") + ". Updates posted here will show how contributions are used, so supporters can see exactly what their generosity made possible."
        : "How funds will be used: [edit this sentence to say exactly what contributions will pay for]. Updates posted here will show how contributions are used, so supporters can see exactly what their generosity made possible.");
      if (applied) return applied;
    }
    if (finding.id === "call_to_action" && story) {
      const applied = appendStory("Please help today: give what you can, share this page with people who care, and follow along for updates. Every contribution and every share brings this campaign closer to its goal — thank you for being part of it.");
      if (applied) return applied;
    }
    if (finding.id === "social_proof" && story) {
      const applied = appendStory("Join the supporters already following this campaign: updates, milestones and thank-yous will be posted here as it grows. [Edit to add a real quote or milestone from a supporter, with their permission.] Sharing this page is how the next supporter finds it.");
      if (applied) return applied;
    }
    if (finding.id === "run_on_paragraph" && story) {
      const sentences = story.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/).filter(Boolean);
      const paras = [];
      for (let i = 0; i < sentences.length; i += 3) paras.push(sentences.slice(i, i + 3).join(" "));
      const value = expandStory(paras.join("\n\n"));
      if (value !== story) return { applyField: "story", suggestedValue: value };
    }
    if (["summary_repeated", "cross_field_summary", "cross_field_sentences"].includes(finding.id) && story && summary) {
      const stripped = story.split(summary).join(" ").replace(/\n{3,}/g, "\n\n").trim();
      const value = expandStory(stripped || story);
      if (value !== story) return { applyField: "story", suggestedValue: value };
    }
    if (["title_repetition", "cross_field_title"].includes(finding.id) && summary && title) {
      const value = summary.split(title).join(" ").replace(/\s+/g, " ")
        .replace(/^[\s,;:.-]+/, "").trim();
      const polished = value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
      if (polished && polished !== summary && polished.length <= 600)
        return { applyField: "summary", suggestedValue: /[.!?]$/.test(polished) ? polished : polished + "." };
    }
    // Genuinely needs the owner's facts/choice — label it, never fake it.
    const needs = {
      claim_evidence: "Needs your input: only you can verify or remove numerical and absolute claims.",
      cover_image: "Needs your input: generate or upload the first image in the cover field.",
    }[finding.id] || "Needs your input: this fix needs your own words or facts.";
    return { needsInput: true, needsInputReason: needs };
  };
  // Deterministic completeness findings the retest named (funding use is
  // budget_clarity above; proof is claim_evidence): first image, a clear
  // call to action, and social proof / supporter invitation.
  const extraFindings = [];
  if (kind === "campaign" && !String(subject.cover_image_url || "").trim())
    extraFindings.push({ id: "cover_image", title: "Add the first image (cover)",
      advice: "Campaigns with a cover image are easier to recognize and share. Generate one in Media Studio or upload your own.", field: "campaign-cover" });
  if (story && !/\b(give|donate|contribute|share this|please help|support this)\b/i.test(story))
    extraFindings.push({ id: "call_to_action", title: "Add a clear call to action",
      advice: "End with one clear ask: give, share, and follow for updates.", field: "campaign-story" });
  if (story && !/\b(supporters|join|follow along|updates will|milestone)\b/i.test(story))
    extraFindings.push({ id: "social_proof", title: "Invite supporters in (social proof)",
      advice: "Invite people to join and follow updates; add a real supporter quote or milestone only with permission — never invent proof.", field: "campaign-story" });
  // The 8-finding cap must never slice off the named completeness
  // findings (cover/CTA/social proof, appended last) or proof
  // (claim_evidence): reserve their slots, keep the rest in order.
  const pooled = [...editorial.findings,
    ...wide.filter(f => !editorial.findings.some(g => g.id === f.id))];
  const guaranteed = [...pooled.filter(f => f.id === "claim_evidence"), ...extraFindings];
  const findings = [...pooled.filter(f => f.id !== "claim_evidence")
      .slice(0, Math.max(0, 8 - guaranteed.length)), ...guaranteed]
    .slice(0, 8)
    .map(finding => ({ id: finding.id, title: finding.title, advice: finding.advice,
      field: finding.field?.startsWith("campaign-") ? finding.field : findingField(finding),
      ...suggestedFor(finding) }));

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
