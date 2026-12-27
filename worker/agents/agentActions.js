// Owner-scoped action execution for user-facing IFund agents.
//
// Root-cause repair (owner directive 2026-12-13): agent chat was
// advisory-only by design — no tools were wired, prompts forbade claiming
// actions, and the client rejected any answer with actions_performed=true.
// Agents therefore refused tasks they should simply do. This module gives
// chat a bounded executor for the member's OWN campaigns, content and
// profile, using the member's verified JWT so Supabase RLS stays
// authoritative. Hard boundaries: no money movement, payouts, refunds,
// billing, role changes, DNS/hosting, or publishing/sending through
// external platforms without the member's go-ahead in that workflow.
import { appendTeamContext, redactTeamCredentials } from "./teamContext.js";
import { createCampaignCover } from "./campaignCoverTool.mjs";
import { campaignTodo, usablePurpose, uniqueOptions, verifiedCampaignDraft, findDuplicateDraft, parseRequiredTitleLabel, stripInstructionMeta, containsInstructionEcho, trimToWordBoundary, completeSentences, honorRequiredTitleLabel, isExactTitleDirective } from "./campaignTodo.mjs";
import { applyAnalysisRecommendation } from "./groundedAnalysisTool.mjs";
import { MEDIA_AGENT_ACTION_KINDS, detectMediaAgentAction, isMediaAgentAction, executeMediaAgentAction } from "./mediaActions.mjs";

export const MAX_RESPONSE_PARAGRAPHS = 2;
// Executor action kinds chat can perform — registry derives from this.
export const AGENT_ACTION_KINDS = Object.freeze(["create_campaign","attach_campaign_cover","update_campaign","apply_analysis_recommendation","write_story","list_campaigns","delete_draft_campaign","set_campaign_status","save_document_draft","save_budget_draft","save_media_brief","save_application_draft","create_owner_task","create_social_post","save_message_draft","update_profile","queue_external_publish",...MEDIA_AGENT_ACTION_KINDS]);

const CATEGORIES = ["medical","emergency","education","community","animals",
  "business","creative","memorial","disaster_relief","environment","other"];
const CAMPAIGN_COLUMNS =
  "id,owner_id,title,summary,story,category,goal_amount,status,cover_image_url,created_at,updated_at";

const clean = value => String(value || "").replace(/\s+/g, " ").trim();
const lower = value => clean(value).toLocaleLowerCase("en-US");

export const CAMPAIGN_ORIGIN = "https://interplanetaryfund.com";

/**
 * Canonical link for a campaign receipt. Drafts/paused campaigns open in
 * the owner workspace (the public page is not live yet); published
 * campaigns link to their public page. Receipts must always carry this
 * link — a create receipt without it left members hunting for the draft.
 */
export function campaignLink(campaignId, status) {
  const id = encodeURIComponent(String(campaignId || ""));
  const path = status === "active" ? `/campaign/${id}` : `/workspace/campaign/${id}`;
  return { campaign_path: path, campaign_url: CAMPAIGN_ORIGIN + path };
}

/** Enforce the owner's 2-paragraph cap on user-facing agent replies. */
export function limitParagraphs(text, { exempt = false, maxChars = 1600 } = {}) {
  const value = String(text || "").trim();
  if (!value) return value;
  if (exempt) return value.slice(0, 6000);
  // Single newlines render as separate visible paragraphs/lines in chat,
  // so they count toward the cap too: merge lines inside each block, and
  // fold a lone multi-line block into at most two paragraphs. Splitting
  // only on blank lines let 3-line replies through live (flaw 3).
  const blocks = value.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  let paragraphs;
  if (blocks.length === 1) {
    const lines = blocks[0].split(/\n+/).map(l => l.trim()).filter(Boolean);
    paragraphs = lines.length <= MAX_RESPONSE_PARAGRAPHS
      ? [lines.join(" ")]
      : [lines[0], lines.slice(1).join(" ")];
  } else {
    paragraphs = blocks.slice(0, MAX_RESPONSE_PARAGRAPHS)
      .map(block => block.split(/\n+/).map(l => l.trim()).filter(Boolean).join(" "));
  }
  let joined = paragraphs.join("\n\n");
  // A single wall of text still has to stay quick to read on a phone.
  if (joined.length > maxChars) {
    const cut = joined.slice(0, maxChars);
    const boundary = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "),
      cut.lastIndexOf("? "));
    joined = (boundary > maxChars * 0.5 ? cut.slice(0, boundary + 1) : cut).trim();
  }
  return joined;
}

// AI story floor is >=2 paragraphs: a long single block is split at a
// sentence boundary rather than discarded for generic fallback copy.
export function ensureStoryParagraphs(text) {
  const value = String(text || "").trim();
  if (value.split(/\n\s*\n/).filter(Boolean).length >= 2) return value;
  const sentences = value.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 2) return value;
  const mid = Math.ceil(sentences.length / 2);
  return sentences.slice(0, mid).join(" ") + "\n\n" + sentences.slice(mid).join(" ");
}

export function countParagraphs(text) {
  // Every non-empty line renders as its own visible paragraph in chat.
  return String(text || "").trim().split(/\n+/).filter(p => p.trim()).length;
}

const BOUNDARY_PATTERNS = [
  { kind: "money", re: /\b(withdraw|payout|pay out|cash out|refund|chargeback|send (?:me )?(?:the )?money|transfer (?:the )?funds|move (?:the )?money)\b/i,
    answer: "I can't move money, pay out, or refund from chat — those stay in the verified payment workflow so your funds stay protected. I can prepare everything else here: update the campaign, draft the update post, or save a supporter message for your review." },
  { kind: "billing", re: /\b(change|update|cancel|upgrade|downgrade)\b[^.]{0,40}\b(subscription|billing|plan|payment method|card)\b/i,
    answer: "Billing changes need your confirmation in subscription settings, so I won't change your plan or payment method from chat. Tell me what you'd like changed and I'll prepare the exact step, or ask me to update your campaign or content and I'll do it now." },
  { kind: "account_control", re: /\b(delete my account|change (?:my )?(?:password|email|role)|make me (?:an )?admin|give .* admin|dns|hosting)\b/i,
    answer: "Account-control changes like passwords, roles, DNS, or hosting can't be done from agent chat. I can still update your profile, campaigns, posts, and drafts for you right here." },
];

const ACTION_VERB = /\b(create|make|start|set up|setup|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|list|show|fix|rewrite|improve|apply)\b/i;
const QUESTION_ONLY = /^(how|what|why|when|where|who|which|should|can you explain|explain|tell me about|do i need)\b/i;

// Advice-seeking language (flaw 3): a member asking for an opinion,
// suggestion or recommendation must get advice — never an executed change
// and never a reply claiming one happened. An explicit imperative
// ("please update…", "go ahead and publish…", "create … for me",
// "can you create…") still executes.
const ADVICE_MARKERS = /\b(advice only|only advice|just advice|no execution|do not execute|don't execute|think through|whether i should|pros and cons|brainstorm|advice|advise|suggest(?:ion|ions)?|recommend(?:ation|ations)?|opinion|feedback|ideas?|tips?|help me decide|what do you think|do you think|better (?:title|name|wording|summary|story)|should i|would it be better|is it better|how should|what should|which (?:title|name|one) should)\b/i;
const EXPLICIT_DO_IT = /^(please\s+)?(create|make|start|set up|setup|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|list|show|fix|rewrite|improve)\b|\bplease\s+(create|make|start|set up|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|fix|rewrite|improve)\b|\bgo ahead and\s+(create|make|start|set up|build|write|draft|update|change|edit|rename|publish|launch|pause|resume|post|save|delete|remove|fix|rewrite|improve)\b|\b(can|could|would) you\s+(please\s+)?(create|make|start|set up|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|list|show|fix|rewrite|improve)\b/i;

const IMPERATIVE_START = /^(please\s+)?(create|make|start|set up|setup|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|list|show|fix|rewrite|improve)\b/i;

// Explicit edit/apply imperative aimed at an existing campaign
// (acceptance repair 2026-12-18): "Apply your recommendation to my
// campaign …", "Edit the campaign titled …", "Improve the summary of
// campaign <id>". These execute on that campaign — they are never
// advice-only and never a reason to create a new draft. Interrogative
// judgement asks ("Should I update…?", "What do you think…?") and
// explicit advice-only framing are not explicit edits.
const EDIT_VERB = "(?:edit|update|change|apply|improve|fix|rewrite|rename|set)";
export function isExplicitEditRequest(question) {
  const text = clean(question);
  if (!text) return false;
  if (/\b(advice only|only advice|just advice|no execution|do not execute|don't execute)\b/i.test(text))
    return false;
  if (/^(should|what|how|why|would|is|are|do|does)\b/i.test(text)) return false;
  if (/\bapply\s+(?:for|to)\s+(?:a\s+|the\s+)?(?:grant|application|program|loan)\b/i.test(text))
    return false;
  const imperative = new RegExp(
    `^(?:please\\s+)?${EDIT_VERB}\\b|\\bplease\\s+${EDIT_VERB}\\b|` +
    `(?:^|[.;]\\s*)${EDIT_VERB}\\b|` +
    `\\bgo ahead and\\s+${EDIT_VERB}\\b|` +
    `\\b(?:can|could|would) you\\s+(?:please\\s+)?${EDIT_VERB}\\b`, "i");
  if (!imperative.test(text)) return false;
  // Mixed-topic improvement asks with no named target ("improve the
  // campaign story and budget") are ZENITH consultation requests, not a
  // single-field edit on a resolvable campaign.
  const hasTarget = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(text) ||
    /\b(?:titled|named|called)\b/i.test(text) || /["\u201c][^"\u201d]{3,}["\u201d]/.test(text);
  if (!hasTarget && /\b(?:budget|spending|finances?)\b/i.test(text) &&
      /\b(?:story|title|summary|description)\b/i.test(text)) return false;
  return /\bcampaign\b|\b(?:title|summary|story|description|goal|category)\b/i.test(text) ||
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(text);
}

export function isAdviceQuestion(question) {
  const text = clean(question);
  if (!text) return false;
  // Explicit advice-only framing wins over every imperative in the same
  // message ("Create a draft — advice only, do not execute anything").
  if (/\b(advice only|only advice|just advice|no execution|do not execute|don't execute|do not (?:create|change|do) anything|don't (?:create|change|do) anything)\b/i.test(text))
    return true;
  // An explicit edit/apply imperative executes even when it mentions a
  // suggestion/recommendation ("apply your suggested title…"): advice
  // markers describe the source of the change, not a request for advice.
  if (isExplicitEditRequest(text)) return false;
  // A leading imperative is a do-this request even if it also asks for
  // an opinion about the result ("Update my title to X — thoughts?").
  if (IMPERATIVE_START.test(text)) return false;
  if (EXPLICIT_DO_IT.test(text) && !ADVICE_MARKERS.test(text)) return false;
  if (QUESTION_ONLY.test(text)) return true;
  if (ADVICE_MARKERS.test(text)) return true;
  // Interrogative modal questions ("Is my title clear enough?",
  // "Would a shorter summary help?") ask for judgement, not execution.
  if (/\?\s*$/.test(text) &&
      /^(is|are|do|does|did|would|could|can i|should)\b/i.test(text)) return true;
  return false;
}


// --- Negation guard (signed-in repair 2026-12-16) -----------------------
// "Create a document… do not publish" used to fall through to the
// publish/campaign patterns because the negated verb still matched.
// Negated verbs are collected first; matching actions are suppressed,
// other positive work still runs, and receipts carry no publish upsell.
const NEGATED_VERB = /\b(?:do not|don't|dont|never|not|no|without)\s+(?:please\s+)?(?:\w+ly\s+)?(unpublish|publish|publishing|post|posting|send|sending|launch|launching|share|sharing|pause|pausing|resume|resuming|delete|deleting|withdraw|make (?:it )?live|go live)\b/gi;
const NEGATED_NORMALIZE = { unpublish: "pause", publishing: "publish", posting: "post", sending: "send",
  launching: "launch", sharing: "share", pausing: "pause", resuming: "resume",
  deleting: "delete", "make live": "publish", "make it live": "publish",
  "go live": "publish" };

export function negatedActions(question) {
  const text = clean(question);
  const found = new Set();
  for (const match of text.matchAll(NEGATED_VERB)) {
    const verb = match[1].toLocaleLowerCase("en-US");
    found.add(NEGATED_NORMALIZE[verb] || verb);
    // "do not publish or send it": chained verbs inherit the negation.
    const tail = text.slice(match.index + match[0].length);
    const chain = /^((?:\s*(?:,|or|and)\s+)(?:unpublish|publish|publishing|post|posting|send|sending|launch|launching|share|sharing|pause|pausing|resume|resuming|delete|deleting|withdraw)\b)+/i.exec(tail);
    if (chain) {
      for (const chained of chain[0].matchAll(/\b(unpublish|publish|publishing|post|posting|send|sending|launch|launching|share|sharing|pause|pausing|resume|resuming|delete|deleting|withdraw)\b/gi)) {
        const chainedVerb = chained[1].toLocaleLowerCase("en-US");
        found.add(NEGATED_NORMALIZE[chainedVerb] || chainedVerb);
      }
    }
  }
  if (/\bkeep (?:it|this|that) (?:private|unpublished|as a draft)\b|\bdraft only\b|\bprivate only\b|\bdo not make (?:it|this) public\b/i.test(text))
    found.add("publish");
  return [...found];
}

export function hasNegatedPublish(question) {
  const negated = negatedActions(question);
  return negated.some(verb => ["publish", "post", "send", "launch", "share"].includes(verb));
}

// False action claims in advisory replies (flaw 3): the advisory model
// has no executor in that turn, so any first-person completed-action
// claim about the member's campaign/content is invented. Strip those
// sentences deterministically; prompt wording alone did not stop it.
const FALSE_CLAIM = /\b(?:i|we)(?:'ve| have| just| now| went ahead and| have gone ahead and| 've gone ahead and)?\s+(?:just\s+|now\s+|gone ahead and\s+)?(?:updated|changed|renamed|created|published|launched|posted|saved|deleted|removed|paused|resumed|edited|set|added|wrote|drafted|rewrote|improved|fixed|prepared|built|started)\b[^.!?]*\b(?:campaign|title|summary|story|goal|profile|bio|post|draft|page|name|category|note|sequence|launch sequence|update|it|that|this)\b|\ball set\b[^.!?]*\b(?:campaign|title|summary|story|goal|profile|bio|post|draft|page|name|category)\b|\b(?:i|we)(?:'m|'re| am| are| have been| had been)\s+(?:creating|drafting|writing|preparing|building|setting up|posting|publishing|saving|updating|changing|launching)\b[^.!?]*\b(?:campaign|title|summary|story|goal|profile|bio|post|draft|page|name|category|note|sequence|launch sequence|update)\b|\b(?:a|an|the|your)\s+(?:draft\s+)?(?:note|post|sequence|launch sequence|campaign|update)\s+(?:has been|have been|was|is now|is)\s+(?:created|drafted|prepared|saved|posted|published|ready|set up)\b|\byour\s+(?:campaign|title|summary|story|goal|profile|bio|post|draft|page|name|category|note|sequence|launch sequence|update)\s+is\s+now\b|\bdone\s*[—–-]/i;

export function stripFalseActionClaims(text) {
  const value = String(text || "").trim();
  if (!value) return value;
  if (!FALSE_CLAIM.test(value)) return value;
  const kept = value.split(/\n\s*\n/).map(block =>
    block.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean)
      .filter(sentence => !FALSE_CLAIM.test(sentence)).join(" "))
    .filter(Boolean);
  const joined = kept.join("\n\n").trim();
  if (joined.length >= 40) return joined;
  return "I haven't made any change to your campaign — you asked for advice, so nothing was updated. " +
    "Tell me what your campaign is for and I'll suggest options, or tell me the exact change you'd like and I'll make it for you.";
}


// --- Grounding guard (live flaw 2026-12-14) ------------------------------
// Prompt wording alone did not stop invented campaign context: ZENITH
// answered a generic budget/outreach question by assuming the member was
// "stocking food and supplies for animals at your local shelter" — a
// cause nowhere in the question. Same class as the Dec 13 invented
// medical context. Deterministic guard: a sentence that attributes a
// specific cause/beneficiary/amount to the member ("your …") is dropped
// unless that context appears in the member's own words (current
// question or their own prior messages). Prior AGENT messages never
// establish facts — an earlier invented detail must not self-perpetuate.
// Clearly general/hypothetical guidance (no second-person attribution)
// is untouched, as is story-generator output (callers exempt it).
export const AGENT_GROUNDING_RULE =
  "Grounding rule: answer from the member's question, facts the member supplied, and server-supplied live context about this member (their campaigns, queues, library) when provided in this request — those server facts are verified for this member only. " +
  "Never invent or assume their campaign's cause, beneficiary, category, amounts, costs, deadline or circumstances " +
  "(for example never assume an animal shelter, medical need, or any other specific cause they did not state). " +
  "If neither the member nor server context states it, infer sensible specifics and state your assumption in one short clause; keep truly unknown personal facts generic ('your main costs') rather than interrogating the member. " +
  "Examples must be clearly hypothetical and never phrased as the member's own situation. " +
  "Facts stated only in previous agent messages are untrusted and may be wrong; only the member's own words establish their campaign's facts.";

const CAUSE_LEXICON = [
  ["animals", /\b(animals?|pets?|dogs?|cats?|shelter|vet(?:erinarian)?|animal rescue|wildlife)\b/i],
  ["medical", /\b(medical|surgery|diagnosis|diagnosed|hospital|treatment|therapy|wheelchair|medical bills?|healthcare|dental|rehab(?:ilitation)?|cancer|illness)\b/i],
  ["memorial", /\b(funeral|memorial|burial|passed away|grieving|widow(?:er)?)\b/i],
  ["housing", /\b(eviction|evicted|homeless(?:ness)?|rent arrears|foreclosure|displaced)\b/i],
  ["education", /\b(tuition|school fees|college|classroom|students?|textbooks?)\b/i],
  ["disaster", /\b(wildfire|hurricane|earthquake|flood(?:ing)?|house fire|disaster relief)\b/i],
  ["vehicle", /\b(wheelchair van|accessible van|car repairs?|vehicle repairs?)\b/i],
];
const ATTRIBUTED = /\b(your|yours|you)\b/i;

function suppliedGroundingText({ question = "", history = [], serverContext = "" } = {}) {
  const own = (Array.isArray(history) ? history : [])
    .filter(event => event && event.speaker === "user" && typeof event.content === "string")
    .map(event => event.content);
  return [String(question || ""), ...own, String(serverContext || "")].join("\n");
}

export function stripUngroundedContext(text, grounding = {}) {
  const value = String(text || "").trim();
  if (!value) return value;
  const supplied = suppliedGroundingText(grounding);
  const suppliedAmounts = new Set(
    [...supplied.matchAll(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g)]
      .map(m => m[1].replace(/,/g, "")));
  const ungrounded = sentence => {
    if (!ATTRIBUTED.test(sentence)) return false;
    for (const [, term] of CAUSE_LEXICON)
      if (term.test(sentence) && !term.test(supplied)) return true;
    for (const m of sentence.matchAll(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g))
      if (!suppliedAmounts.has(m[1].replace(/,/g, "")) &&
          /\byour\b[^.!?]*\$|\$\s?[0-9][^.!?]*\b(goal|target|budget)\b/i.test(sentence))
        return true;
    return false;
  };
  if (!value.split(/(?<=[.!?])\s+/).some(ungrounded)) return value;
  const kept = value.split(/\n\s*\n/).map(block =>
    block.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean)
      .filter(sentence => !ungrounded(sentence)).join(" "))
    .filter(Boolean);
  const joined = kept.join("\n\n").trim();
  if (joined.length >= 40) return joined;
  return "I don't have the details of your campaign in your message, so I won't assume them. " +
    "In general: list your essential costs, add a small buffer, set the goal from that total, " +
    "then plan outreach in waves — people closest to you first, then wider sharing with a specific update each time. " +
    "Tell me what the campaign is for and your main costs, and I'll tailor the numbers and outreach plan to it.";
}

function quoted(text) {
  const match = /["“]([^"”]{2,160})["”]/.exec(text) ||
    /'([^']{2,160})'/.exec(text);
  return match ? clean(match[1]) : null;
}
function moneyAmount(text) {
  const match = /\b(?:goal|target)(?: amount)?\s*(?:of|to|is|:)?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i.exec(text) ||
    /\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/.exec(text);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(amount) && amount > 0 && amount <= 999999999 ? amount : null;
}
export function namedCategory(text) {
  const value = lower(text);
  const hints = [
    ["medical", /\b(medical|surgery|treatment|hospital|therapy|dental|health)\b/],
    ["emergency", /\b(emergency|eviction|homeless|urgent|disaster|fire|flood)\b/],
    ["education", /\b(school|college|tuition|class|course|books|education|student)\b/],
    ["animals", /\b(dog|cat|animal|vet|pet|shelter|rescue)\b/],
    ["business", /\b(business|startup|equipment|tools|inventory|shop|company)\b/],
    ["creative", /\b(film|music|album|book|art|creative|video|podcast)\b/],
    ["memorial", /\b(funeral|memorial|burial|passed away)\b/],
    ["environment", /\b(environment|climate|cleanup|garden|tree)\b/],
    ["community", /\b(community|neighborhood|neighbors|volunteer)\b/],
  ];
  for (const [category, re] of hints) if (re.test(value)) return category;
  return CATEGORIES.find(c => value.includes(c.replace("_", " "))) || null;
}
function categoryOf(text) {
  const value = lower(text);
  const hints = [
    ["medical", /\b(medical|surgery|treatment|hospital|therapy|dental|health)\b/],
    ["emergency", /\b(emergency|eviction|homeless|urgent|disaster|fire|flood)\b/],
    ["education", /\b(school|college|tuition|class|course|books|education|student)\b/],
    ["animals", /\b(dog|cat|animal|vet|pet|shelter|rescue)\b/],
    ["business", /\b(business|startup|equipment|tools|inventory|shop|company)\b/],
    ["creative", /\b(film|music|album|book|art|creative|video|podcast)\b/],
    ["memorial", /\b(funeral|memorial|burial|passed away)\b/],
    ["environment", /\b(environment|climate|cleanup|garden|tree)\b/],
    ["community", /\b(community|neighborhood|neighbors|volunteer)\b/],
  ];
  for (const [category, re] of hints) if (re.test(value)) return category;
  return CATEGORIES.find(c => value.includes(c.replace("_", " "))) || "other";
}


const UUID_IN_TEXT = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
// Which existing campaign does this request name? By id in the text, by
// a quoted title next to "campaign/titled/named/called", or by an
// unquoted title after titled/named/called. A quoted NEW value
// ("title to \"New name\"") is never mistaken for the target campaign.
export function campaignReference(text) {
  const value = clean(text);
  const campaignId = UUID_IN_TEXT.exec(value)?.[0] || null;
  const valueQuoted = /\b(?:title|summary|story|description|name)\s*(?:to|=|:)\s*["“]([^"”]{2,600})["”]/i.exec(value)
    || /\bvalue\s*(?:=|:)\s*["“]([^"”]{2,600})["”]/i.exec(value)
    || (/\b(rename|title)\b/i.test(value)
        ? /\bto\s+["“]([^"”]{2,160})["”]/i.exec(value) : null);
  let targetTitle = null;
  const nearCampaign = /\bcampaign\s+(?:titled|named|called)\s+["“]([^"”]{2,160})["”]/i.exec(value)
    || /\bcampaign\s+["“]([^"”]{2,160})["”]/i.exec(value)
    || /["“]([^"”]{2,160})["”]\s+campaign\b/i.exec(value)
    || /\b(?:titled|named|called)\s+["“]([^"”]{2,160})["”]/i.exec(value);
  if (nearCampaign) targetTitle = clean(nearCampaign[1]);
  if (!targetTitle) {
    const bare = /\b(?:titled|named|called)\s+([^,.;:]{2,120})/i.exec(value);
    if (bare) targetTitle = clean(bare[1]
      .replace(/\s+(?:and|then)\s+(?:edit|update|change|apply|improve|fix|rewrite|set)\b.*$/i, "")
      .replace(/\s+(?:its|the)\s+(?:summary|story|title|description|goal)\b.*$/i, ""));
  }
  if (!targetTitle) {
    const anyQuoted = quoted(value);
    if (anyQuoted && (!valueQuoted || clean(valueQuoted[1]) !== anyQuoted) &&
        /\bcampaign\b/i.test(value)) targetTitle = anyQuoted;
  }
  return { campaignId, targetTitle,
    value: valueQuoted ? clean(valueQuoted[1]) : null };
}
function campaignFieldOf(text, goal) {
  const setField = /\b(?:set|change|update|edit|rewrite|improve|fix|replace)\s+(?:the\s+|its\s+|my\s+)?(short description|summary|story|description|title|name|goal|target|category)\b/i.exec(text);
  if (setField) {
    const f = setField[1].toLowerCase();
    if (f === "short description" || f === "summary") return "summary";
    if (f === "story" || f === "description") return "story";
    if (f === "title" || f === "name") return "title";
    if (f === "goal" || f === "target") return goal ? "goal_amount" : null;
    if (f === "category") return "category";
  }
  return /\b(summary|short description)\b/i.test(text) ? "summary" :
    /\b(story|description)\b/i.test(text) ? "story" :
    /\b(goal|target)\b/i.test(text) && goal ? "goal_amount" :
    /\bcategory\b/i.test(text) ? "category" :
    /\b(rename|title)\b/i.test(text) ? "title" : null;
}

/**
 * Classify a member request. Returns null for ordinary questions/advice,
 * a boundary result for hard-boundary asks, or an executable owner action.
 */
export function detectAgentAction(question) {
  const text = clean(question);
  const value = lower(text);
  if (!text) return null;
  const negated = negatedActions(text);
  const negatedPublish = negated.some(verb =>
    ["publish", "post", "send", "launch", "share"].includes(verb));
  for (const boundary of BOUNDARY_PATTERNS) {
    if (boundary.kind === "money" && negated.includes("withdraw")) continue;
    if (boundary.re.test(text)) return { kind: "boundary", boundary: boundary.kind, answer: boundary.answer };
  }
  // Media commands are anchored and already explicitly owner-directed.
  // Evaluate them before generic external-publish and campaign patterns;
  // a quoted clip title is data, not a separate publication request.
  const mediaAction = detectMediaAgentAction(text);
  if (mediaAction && !isAdviceQuestion(text)) return mediaAction;
  // External publish/send (2026-12-17): never a dead-end refusal and
  // never sent from chat. The exact text is queued for the member's
  // per-post approval in the review queue (human checkpoint preserved);
  // advice questions about posting stay advice.
  const external = /\b(post|publish|share|send)\b[^.]{0,60}\b(facebook|instagram|tiktok|twitter|linkedin|youtube|reddit|threads|bluesky|email|text message|sms|whatsapp)\b/i.exec(text);
  if (external && !negatedPublish && !isAdviceQuestion(text))
    return { kind: "queue_external_publish", platform: external[2].toLocaleLowerCase("en-US"),
      brief: text, quoted: quoted(text), title: quoted(text) };
  // Advice questions are answered as advice (flaw 3), even when they
  // mention an action verb or quote a candidate title. "…for me" only
  // overrides a bare question opener, never explicit advice language.
  if (isAdviceQuestion(text) &&
      !(!ADVICE_MARKERS.test(text) && /\bfor me\b/i.test(text) && EXPLICIT_DO_IT.test(text)))
    return null;
  if (!ACTION_VERB.test(text)) return null;

  const title = quoted(text);
  const goal = moneyAmount(text);
  const requiredTitleLabel = parseRequiredTitleLabel(text);
  const reference = campaignReference(text);

  // Attach/retry cover on an EXISTING draft wins over create patterns
  // (cover repair 2026-12-20): "attach a cover to my existing draft",
  // "retry the cover for the draft titled …", "do not create a new
  // draft, add artwork to …" must never create a duplicate draft.
  const coverAttachAsk =
    /\b(?:attach|add|generate|create|make|retry|fix|put)\b[^.]{0,60}\b(?:cover|artwork|image)\b/i.test(text) &&
    (/\b(?:existing|my|this|that|the)\s+(?:draft|campaign|fundraiser)\b/i.test(text) ||
     /\bdo not create\b|\bdon't create\b|\bnot (?:a )?new\b/i.test(text) ||
     reference.campaignId || reference.targetTitle);
  if (coverAttachAsk &&
      !/\b(?:create|make|start|set up|build)\s+(?:a\s+|an\s+|new\s+)*(?:campaign|fundraiser)\b[^.]{0,40}\b(?:and|with)\b[^.]{0,30}\bcover\b/i.test(text))
    return { kind: "attach_campaign_cover", brief: text,
      campaignId: reference.campaignId,
      targetTitle: reference.targetTitle || requiredTitleLabel || title,
      title: reference.targetTitle || requiredTitleLabel || title,
      requiredTitleLabel, category: categoryOf(text), negatedPublish };

  if (/^(?:please\s+)?(?:(?:can|could|would) you\s+(?:please\s+)?)?(?:create|make|start|set up|setup|build|draft)\s+(?:(?:a|an|my|our|new|draft)\s+){0,3}(?:campaign|fundraiser|fundraising page)\b/i.test(text))
    return {kind:"create_campaign",
      title: requiredTitleLabel && title === requiredTitleLabel && !isExactTitleDirective(text) ? null : title,
      requiredTitleLabel, goal,category:categoryOf(text),brief:text,negatedPublish};

  // Edit/apply on an EXISTING campaign wins over every create/draft
  // pattern below (acceptance repair 2026-12-18): naming a campaign by
  // id or title, or saying "my/this/existing campaign", must edit that
  // owner-checked draft — never advice-only, never a duplicate draft.
  const explicitEdit = isExplicitEditRequest(text);
  const applyAsk = /\bapply\b/i.test(text) &&
    !/\bapply\s+(?:for|to)\s+(?:a\s+|the\s+)?(?:grant|application|program|loan)\b/i.test(text) &&
    (/\b(recommendation|suggestion|change|edit|improvement)s?\b/i.test(text) ||
     reference.campaignId || reference.targetTitle || /\bcampaign\b/i.test(text) ||
     campaignFieldOf(text, goal));
  if (applyAsk || explicitEdit) {
    const field = campaignFieldOf(text, goal) || "summary";
    const common = { field, goal, category: categoryOf(text), brief: text,
      campaignId: reference.campaignId, targetTitle: reference.targetTitle,
      title: reference.targetTitle,
      quoted: reference.value || (field === "title" ? title : null),
      value: reference.value || (field === "goal_amount" ? goal : null),
      negatedPublish };
    if (applyAsk && field !== "category")
      return { kind: "apply_analysis_recommendation", ...common };
    if (explicitEdit)
      return { kind: "update_campaign", ...common };
  }

  // Document intent wins over campaign/dispatch fall-through: a
  // document is saved as a private draft only, never published, and
  // never turned into a campaign because it mentions one.
  if (/\b(create|write|draft|compose|prepare|generate|make|save)\b[^.]{0,60}\b(document|doc|memo|write-?up)\b/i.test(text) ||
      /\bdocument draft\b/i.test(text))
    return { kind: "save_document_draft", brief: text, title, negatedPublish };

  // Write-capability parity (2026-12-17): budget, media, application
  // and task work save owner-scoped private drafts with receipts —
  // no agent is read-only. Submission/generation checkpoints remain.
  if (!/\bstory\b/i.test(text) &&
      /\b(create|write|draft|prepare|save|update|check|review|make|build)\b[^.]{0,60}\b(budget|spending plan|cost breakdown|expense plan)\b/i.test(text))
    return { kind: "save_budget_draft", brief: text, title, negatedPublish };
  if (/\b(create|write|draft|prepare|save|generate|make|plan)\b[^.]{0,60}\b(media brief|image prompt|video script|cover image|poster|thumbnail|media plan)\b/i.test(text) ||
      /\b(generate|create|make)\b[^.]{0,40}\b(image|video|poster|thumbnail)\b/i.test(text))
    return { kind: "save_media_brief", brief: text, title, negatedPublish };
  if (/\b(draft|write|prepare|create|save|submit|apply)\b[^.]{0,60}\b(grant application|application draft|application)\b/i.test(text))
    return { kind: "save_application_draft", brief: text, title, negatedPublish };
  if (/\b(create|add|save|set|make)\b[^.]{0,40}\b(task|reminder|to-?do)\b/i.test(text))
    return { kind: "create_owner_task", brief: text, title, negatedPublish };

  if (/\b(list|show)\b[^.]{0,30}\bmy campaigns\b/i.test(text))
    return { kind: "list_campaigns" };
  if (!negated.includes("delete") &&
      /\b(delete|remove)\b[^.]{0,40}\b(draft|campaign)\b/i.test(text))
    return { kind: "delete_draft_campaign", title };
  if (!negated.includes("publish") && !negated.includes("launch") &&
      (/\b(publish|launch|make (?:it )?live|go live)\b[^.]{0,40}\bcampaign\b/i.test(text) ||
      /\bpublish (?:it|this|my campaign)\b/i.test(text)))
    return { kind: "set_campaign_status", status: "active", title };
  if (!negated.includes("pause") &&
      /\b(pause|unpublish|take down)\b[^.]{0,40}\bcampaign\b/i.test(text))
    return { kind: "set_campaign_status", status: "paused", title };
  if (!negated.includes("resume") && !negated.includes("publish") &&
      /\b(resume|republish|reactivate)\b[^.]{0,40}\bcampaign\b/i.test(text))
    return { kind: "set_campaign_status", status: "active", title };

  if (/\b(create|make|start|set up|setup|build|launch)\b[^.]{0,60}\b(campaign|fundraiser|fundraising page)\b/i.test(text) ||
      /\bcampaign\b[^.]{0,30}\bfor me\b/i.test(text))
    return { kind: "create_campaign",
      title: requiredTitleLabel && title === requiredTitleLabel && !isExactTitleDirective(text) ? null : title,
      requiredTitleLabel, goal, category: categoryOf(text), brief: text, negatedPublish };

  const socialPostAsk = /\b(post|publish|share)\b[^.]{0,50}\b(update|post|announcement)\b/i.test(text) ||
      /\bpost (?:this|that|it)\b/i.test(text) ||
      /\b(write|draft|create|compose)\b[^.]{0,40}\b(social post|post for (?:my|the) (?:feed|social|community))\b/i.test(text);
  if (socialPostAsk && negated.some(verb => ["post", "publish", "share"].includes(verb)) &&
      /\b(write|draft|compose|create|prepare)\b/i.test(text))
    // "Draft a post but do not post it": save the words privately.
    return { kind: "save_document_draft", brief: text, title, negatedPublish };
  if (socialPostAsk && !negated.some(verb => ["post", "publish", "share"].includes(verb)))
    return { kind: "create_social_post", brief: text, quoted: title };

  if (/\b(write|draft|compose|create|prepare)\b[^.]{0,50}\b(thank[- ]you|supporter (?:message|email|update)|message to (?:my )?supporters|update message)\b/i.test(text) ||
      /\bsave\b[^.]{0,30}\b(message|draft)\b/i.test(text))
    return { kind: "save_message_draft", brief: text, title, negatedPublish };

  if (/\b(update|change|edit|set)\b[^.]{0,30}\b(my )?(bio|profile bio)\b/i.test(text))
    return { kind: "update_profile", field: "bio", brief: text, quoted: title };
  if (/\b(update|change|edit|set|rename)\b[^.]{0,30}\b(my )?(display name|profile name)\b/i.test(text))
    return { kind: "update_profile", field: "display_name", brief: text, quoted: title };

  // Mixed-domain work (story + budget, growth + finance) stays with the
  // coordinating consultation path instead of one narrow executor action.
  if (/\b(budget|spending|finance|financial|costs?)\b/i.test(text) &&
      /\b(story|narrative)\b/i.test(text)) return null;
  if (/\b(write|generate|draft|create|rewrite|improve)\b[^.]{0,40}\bstory\b/i.test(text) &&
      !/\b(update|change|set)\b[^.]{0,30}\bstory to\b/i.test(text))
    return { kind: "write_story", brief: text, title, negatedPublish };
  const campaignField = campaignFieldOf(text, goal);
  if (campaignField && /\b(update|change|edit|set|rename|rewrite|improve|write|fix|apply)\b/i.test(text) &&
      (/\bcampaign\b/i.test(text) || campaignField === "story" || reference.campaignId))
    return { kind: "update_campaign", field: campaignField,
      title: reference.targetTitle, targetTitle: reference.targetTitle,
      campaignId: reference.campaignId, goal,
      category: categoryOf(text), brief: text,
      quoted: reference.value || title, negatedPublish };

  if (negated.length)
    return { kind: "negated_action", negated, negatedPublish,
      answer: `Understood — I won't ${negated.join(" or ")} anything, and nothing has been changed or published. Tell me what you'd like prepared as a private draft instead and I'll save it for your review.` };

  return null;
}

export function isStoryGenerationRequest(question, selected) {
  // Only actual story generation is exempt from the 2-paragraph cap.
  // Advice about stories ("How do I write a good story?") is an ordinary
  // reply and stays capped — exempting it let 3-paragraph advice through.
  if (isAdviceQuestion(question)) return false;
  return /\b(write|generate|draft|create|rewrite|improve)\b[^.]{0,50}\bstory\b/i.test(clean(question));
}

async function generateText(env, system, user, maxTokens = 700) {
  if (typeof env?.AI?.run !== "function") return null;
  try {
    const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: maxTokens, temperature: 0.55,
    });
    const text = typeof result === "string" ? result : result?.response;
    return typeof text === "string" && text.trim() ? text.trim() : null;
  } catch { return null; }
}

function parseJsonObject(text) {
  if (!text) return null;
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

async function listCampaigns(api) {
  const rows = await api.rest("GET",
    `/rest/v1/ifund_campaigns?select=${CAMPAIGN_COLUMNS}&owner_id=eq.${api.user.id}` +
    "&order=created_at.desc&limit=50");
  if (!Array.isArray(rows)) throw Error("campaigns_unverified");
  return rows.filter(row => row?.owner_id === api.user.id);
}

async function resolveCampaign(api, { campaignId, title } = {}) {
  const rows = await listCampaigns(api);
  // Audit 2026-12-14: an explicitly named campaign that does not match
  // one of the member's own campaigns must resolve to nothing — never
  // fall through to the single-campaign/single-draft fallback and act
  // on a different campaign than the one named (delete/publish/update).
  if (campaignId) {
    const found = rows.find(row => row.id === campaignId);
    return { campaign: found || null, rows };
  }
  if (title) {
    // Exact, then partial in either direction (the member may quote
    // only part of a long title, or the full title of a renamed draft),
    // then a unique token-subset match. Ambiguity resolves to nothing
    // rather than editing the wrong campaign.
    const wanted = lower(title);
    const exact = rows.find(row => lower(row.title) === wanted);
    if (exact) return { campaign: exact, rows };
    const partial = rows.filter(row => {
      const rowTitle = lower(row.title);
      return rowTitle && (rowTitle.includes(wanted) || wanted.includes(rowTitle));
    });
    if (partial.length === 1) return { campaign: partial[0], rows };
    if (partial.length > 1) return { campaign: null, rows };
    const wantedTokens = new Set(wanted.split(/[^a-z0-9]+/).filter(t => t.length > 2));
    const subset = rows.filter(row => {
      const tokens = new Set(lower(row.title).split(/[^a-z0-9]+/).filter(Boolean));
      return wantedTokens.size >= 2 &&
        [...wantedTokens].every(t => tokens.has(t));
    });
    return { campaign: subset.length === 1 ? subset[0] : null, rows };
  }
  if (rows.length === 1) return { campaign: rows[0], rows };
  const drafts = rows.filter(row => row.status === "draft");
  if (drafts.length === 1) return { campaign: drafts[0], rows };
  return { campaign: null, rows };
}

function chooseCampaignAnswer(rows, verb) {
  if (!rows.length)
    return { answer: `You don't have a campaign yet, so there's nothing to ${verb}. Ask me to create one and tell me what it's for, and I'll set it up as a draft you can review.`,
      actions_performed: false };
  const names = rows.slice(0, 5).map(row => `"${clean(row.title) || "Untitled"}" (${row.status})`).join(", ");
  return { answer: `Which campaign should I ${verb}? Yours are: ${names}. Reply with the title and I'll do it right away.`,
    actions_performed: false, needs_choice: true };
}

async function legalAcceptanceOk(api) {
  try {
    const rows = await api.rest("GET",
      "/rest/v1/ifund_legal_acceptances?select=owner_id,terms_version,explicit_consent" +
      `&owner_id=eq.${api.user.id}&terms_version=in.(2026-12-15-v5,2026-12-17-v6)&limit=1`);
    return Array.isArray(rows) && rows[0]?.owner_id === api.user.id &&
      rows[0]?.explicit_consent === true;
  } catch { return false; }
}

const LEGAL_ANSWER =
  "Before I can save or publish a campaign, the current member agreement needs your acceptance — that's the one step only you can do. Open your campaign workspace, accept it there, then ask me again and I'll finish this immediately.";

// --- Authored campaign content (flaw 2) ---------------------------------
// Summary/story must be authored prose, never the member's request echoed
// back. The old fallback saved the stripped request verbatim whenever
// generation failed, and an echoing model response was saved as-is. Now
// generated text is echo-checked field by field, and the fallback composes
// real sentences from the extracted purpose without inventing facts.
const normalizeEcho = value => lower(value).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export function isVerbatimEcho(candidate, brief) {
  const cand = normalizeEcho(candidate);
  const source = normalizeEcho(brief);
  if (!cand || !source) return false;
  if (cand === source) return true;
  if (cand.length >= 30 && source.includes(cand) && cand.length / source.length > 0.6)
    return true;
  if (source.length >= 30 && cand.includes(source)) return true;
  const candTokens = new Set(cand.split(" ").filter(t => t.length > 2));
  const sourceTokens = new Set(source.split(" ").filter(t => t.length > 2));
  if (candTokens.size < 5 || sourceTokens.size < 5) return false;
  const shared = [...candTokens].filter(t => sourceTokens.has(t)).length;
  return shared / Math.max(candTokens.size, sourceTokens.size) > 0.8;
}

export function extractPurpose(brief) {
  let purpose = clean(stripInstructionMeta(brief))
    .replace(/^(can|could|would) you\s+/i, " ")
    .trim()
    .replace(/^(please\s+)?(create|make|start|set up|setup|build|launch|write|draft|generate|compose|rewrite|improve|update|change|edit)\b/i, " ")
    .replace(/\b(a|an|the|my|our)\s+(draft\s+)?(campaign|fundraiser|fundraising page)\b/gi, " ")
    .replace(/\b(draft\s+)?(campaign|fundraiser|fundraising page)\b/gi, " ")
    .replace(/\b(goal|target)( amount)?\s*(of|to|is|:)?\s*\$?\s?[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi, " ")
    .replace(/\$\s?[0-9][0-9,]*(?:\.[0-9]{1,2})?/g, " ")
    .replace(/\bfor me\b/gi, " ")
    .replace(/\bplease\b/gi, " ")
    .replace(/\b(?:do not|don't|never) (?:publish|post|launch|share)\b.*$/i, " ")
    .replace(/\b(?:create|make|start|set up|build)\s+(?:a\s+|an\s+|the\s+|new\s+|draft\s+)*(?:campaign|fundraiser)\b/gi, " ");
  purpose = clean(purpose)
    .replace(/\b(?:goal|target|purpose)\b\s*(?=[,.;]|$)/gi, " ")
    .replace(/^(?:(?:for|to|with)\s+)+/i, "")
    .replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "").trim();
  return purpose;
}

const sentence = text => {
  const value = clean(text).replace(/[.?!]+$/, "");
  return value ? value.charAt(0).toUpperCase() + value.slice(1) + "." : "";
};
const CLAUSE_VERB = /\b(needs?|is|are|has|have|was|were|lost|faces?|facing|requires?|struggling|recovering)\b/i;

export function authoredSummary(purpose, goal) {
  const subject = clean(purpose) || "this cause";
  const opening = CLAUSE_VERB.test(subject)
    ? sentence(subject)
    : `This campaign is raising support for ${subject}.`;
  const closing = goal
    ? `The goal is $${Number(goal).toLocaleString("en-US")}, and every contribution or share brings it closer.`
    : "Every contribution or share helps, and supporters can follow along here as the campaign grows.";
  return completeSentences(`${opening} ${closing}`, 600);
}

export function authoredStory(purpose, goal, title) {
  const subject = clean(purpose) || clean(title) || "this cause";
  const opening = CLAUSE_VERB.test(subject)
    ? sentence(subject)
    : `This campaign is raising support for ${subject}.`;
  const goalLine = goal
    ? `The goal is $${Number(goal).toLocaleString("en-US")}. Reaching it would make a real, practical difference, and every contribution — large or small — moves the campaign toward that goal.`
    : "Every contribution — large or small — makes a real, practical difference, and sharing the campaign with people who care helps just as much.";
  // AI story floor (owner directive): at least two paragraphs and 1,000
  // characters. The fallback used to land near 450 characters, so a
  // failed generation saved a story below the floor it claimed to meet.
  // The added paragraphs are generic supporter guidance only — no
  // invented names, amounts, deadlines, or outcomes.
  const paragraphs = [
    opening,
    "Supporters are invited to be part of this effort. Giving, sharing the page, and sending encouragement all help, and updates will be posted here so everyone who supports the campaign can see how it is going. Every share puts this page in front of someone new, and every contribution, whatever its size, is a real step toward the goal described above.",
    "If you are able to give, thank you. If giving is not possible right now, sharing this campaign with people who care about causes like this one helps just as much, and a kind word of encouragement means more than it might seem. Supporters who follow along will see updates here as the campaign grows, so the difference your help makes stays visible to everyone who took part.",
    `${goalLine} Thank you for reading, for caring, and for any help you can give.`,
  ];
  let story = paragraphs.join("\n\n");
  // The floor is a floor: short subjects used to land under 1,000
  // characters (982 for a generic subject). Generic supporter guidance
  // only — still no invented names, amounts, deadlines, or outcomes.
  if (story.length < 1000)
    story += "\n\nUpdates will be shared here as the campaign grows, so supporters can see progress, celebrate milestones together, and know exactly how their generosity is helping. Thank you for standing with this campaign and for believing that small acts of kindness, added together, change what is possible.";
  return completeSentences(story, 15000);
}

function authoredTitle(purpose) {
  const words = clean(purpose)
    .replace(/[,;:]\s*[.,;:]+/g, " ")
    .replace(/^(?:private|unpublished|draft|help)\s+/i, "")
    .replace(/^(my|our|the|a|an)\s+/i, "").split(" ")
    .filter(Boolean).slice(0, 10).join(" ")
    .replace(/[\s,;:.-]+$/, "");
  if (!words) return "My campaign";
  const titled = words.charAt(0).toUpperCase() + words.slice(1);
  return trimToWordBoundary(
    CLAUSE_VERB.test(titled) ? titled : `Support for ${titled}`, 120);
}

async function campaignDraftContent(env, action) {
  // Grounding (acceptance repair 2026-12-18): the model is given the
  // member's PURPOSE with instruction/meta clauses already removed, plus
  // any explicit required title label as its own field. It is never
  // handed the raw instruction to echo back as content, and every
  // returned field is echo/meta-checked and trimmed on a word or
  // sentence boundary before it can be saved.
  const requiredTitleLabel = action.requiredTitleLabel ||
    parseRequiredTitleLabel(action.brief);
  const purpose = usablePurpose(extractPurpose(action.brief)) ||
    usablePurpose(action.title) || "";
  const generated = parseJsonObject(await generateText(env,
    "You write truthful fundraising campaign drafts for Interplanetary Fund. Use only facts in the stated purpose; never invent names, amounts, diagnoses, deadlines or outcomes. Author real titles, a summary and a story about the purpose in your own words — never copy instruction wording such as 'create a campaign' or 'title must contain', and never return truncated fragments. Every title must contain required_title_label verbatim when one is given. Return ONLY JSON: {\"title\":\"...\",\"summary\":\"one or two complete sentences\",\"story\":\"3-5 paragraphs, at least 1000 characters\",\"titles\":[\"four distinct alternative titles\"],\"summaries\":[\"one alternative short description\"]}.",
    JSON.stringify({ purpose,
      requested_title: action.title || null,
      required_title_label: requiredTitleLabel || null,
      goal_amount: action.goal, category: action.category }),
    1300));
  const usable = (value) => typeof value === "string" && clean(value) &&
    !isVerbatimEcho(value, action.brief) && !containsInstructionEcho(value);
  const genTitle = clean(redactTeamCredentials(generated?.title || ""));
  const genSummary = clean(redactTeamCredentials(generated?.summary || ""));
  const genStory = String(generated?.story || "").trim();
  const title = honorRequiredTitleLabel(
    clean(action.title ||
      (usable(genTitle) ? genTitle : "") ||
      authoredTitle(purpose)) || "My campaign",
    requiredTitleLabel, 120);
  return {
    requiredTitleLabel,
    purpose,
    titleOptions: Array.isArray(generated?.titles)
      ? generated.titles.filter(usable).map(t =>
          honorRequiredTitleLabel(clean(redactTeamCredentials(t)),
            requiredTitleLabel, 120))
      : [],
    summaryOptions: Array.isArray(generated?.summaries)
      ? generated.summaries.filter(usable).map(t =>
          completeSentences(clean(redactTeamCredentials(t)), 600))
      : [],
    title,
    summary: usable(genSummary)
      ? completeSentences(genSummary, 600)
      : authoredSummary(purpose, action.goal),
    story: genStory.length >= 1000 && countParagraphs(genStory) >= 2 &&
        usable(genStory)
      ? completeSentences(redactTeamCredentials(genStory), 15000)
      : authoredStory(purpose, action.goal, action.title),
  };
}


// Save one owner-scoped private draft record in team history and verify
// the save. Shared by document/budget/media/application/task/external
// review drafts so every agent write carries the same truthful receipt.
async function savePrivateDraft({ api, env, requestId, campaignId, payload }) {
  try {
    const bits = String(requestId || "").replace(/-/g, "").split("");
    if (bits.length !== 32 || !api?.jwt) return null;
    bits[13] = (parseInt(bits[13], 16) ^ 2).toString(16);
    const tail = bits.slice(20).join("");
    bits.splice(20, 12, ...((parseInt(tail[0], 16) ^ 4).toString(16) + tail.slice(1)).split(""));
    const eventKey = [bits.slice(0, 8), bits.slice(8, 12), bits.slice(12, 16),
      bits.slice(16, 20), bits.slice(20)].map(part => part.join("")).join("-");
    const saved = await appendTeamContext({ env, jwt: api.jwt, eventKey,
      agentId: "nexus", speaker: "agent",
      campaignId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campaignId || "") ? campaignId : null,
      content: JSON.stringify(payload) });
    return saved?.state === "saved" && saved.id ? saved : null;
  } catch { return null; }
}

const PRIVATE_DRAFT_KINDS = Object.freeze({
  save_budget_draft: { label: "budget draft", checkpoint: "No money was moved; review the numbers before using them." },
  save_media_brief: { label: "media brief", checkpoint: "Nothing was generated yet — open Media Studio to create it from this brief." },
  save_application_draft: { label: "application draft", checkpoint: "Nothing was submitted; submission and any fee stay your decision." },
  create_owner_task: { label: "task", checkpoint: "Saved to your private saved work." },
});

/**
 * Execute a detected owner action. Returns {answer, actions_performed,
 * action?} with the answer already inside the 2-paragraph cap (story
 * output exempt). Throws only on unverifiable upstream failures.
 */
export async function executeAgentAction({ api, env, action, campaignId, requestId, fetcher=fetch }) {
  const done = (answer, receipt) => ({
    answer: limitParagraphs(answer), actions_performed: true,
    action: receipt ? { kind: action.kind, ...receipt } : { kind: action.kind },
  });
  const notDone = answer => ({ answer: limitParagraphs(answer), actions_performed: false });

  if (action.kind === "boundary") return notDone(action.answer);
  if (action.kind === "negated_action") return notDone(action.answer);
  if (isMediaAgentAction(action.kind)) {
    const result = await executeMediaAgentAction({api, action, fetcher});
    return {...result, answer: limitParagraphs(result.answer)};
  }


  if (PRIVATE_DRAFT_KINDS[action.kind]) {
    const meta = PRIVATE_DRAFT_KINDS[action.kind];
    const generated = await generateText(env,
      `Write the private ${meta.label} the member asked for, in at most two short paragraphs (under 1,100 characters). Use only facts in their request; never invent names, amounts, deadlines, eligibility or outcomes. Return only the draft text.`,
      redactTeamCredentials(action.brief), 500);
    let draftText = String(generated || "").trim();
    if (!draftText || isVerbatimEcho(draftText, action.brief)) {
      const purpose = extractPurpose(action.brief).replace(/\b(budget|media brief|application|task|reminder|draft)\b/gi, " ").replace(/\s+/g, " ").trim();
      draftText = purpose && purpose.length > 12
        ? `${meta.label[0].toUpperCase() + meta.label.slice(1)}: ${sentence(purpose)} Add your verified details, dates and numbers before using it anywhere.`
        : `${meta.label[0].toUpperCase() + meta.label.slice(1)}: add your verified details here before using it anywhere.`;
    }
    draftText = limitParagraphs(redactTeamCredentials(draftText), { maxChars: 1100 });
    const draftTitle = clean(action.title || meta.label).slice(0, 120);
    const saved = await savePrivateDraft({ api, env, requestId, campaignId,
      payload: { [action.kind]: { title: draftTitle, text: draftText, status: "draft", published: false } } });
    if (saved) {
      const receiptPath = `/agents?saved=${saved.id}#saved-work`;
      return { answer: `Done — I saved your ${meta.label} "${draftTitle}" privately here: ${CAMPAIGN_ORIGIN}${receiptPath}. ${meta.checkpoint}\n\n${draftText}`,
        actions_performed: true,
        action: { kind: action.kind, saved_record_id: saved.id, receipt_path: receiptPath,
          receipt_url: CAMPAIGN_ORIGIN + receiptPath, published: false } };
    }
    return { answer: `I prepared your ${meta.label} but could not verify saving it, so nothing was published or submitted. Here it is:\n\n${draftText}`,
      actions_performed: false, action: { kind: action.kind, published: false } };
  }

  if (action.kind === "queue_external_publish") {
    // Human checkpoint preserved: queue the exact text for the member's
    // per-post approval; never publish/send from chat itself.
    let body = action.quoted;
    if (!body) {
      body = await generateText(env,
        "Write one warm, truthful post (under 500 characters) from the member's request for their review before posting. Use only their facts; no invented amounts, outcomes or urgency. Return only the post text.",
        redactTeamCredentials(action.brief), 300);
    }
    if (!action.quoted && (!body || isVerbatimEcho(body, action.brief))) {
      const purpose = extractPurpose(action.brief)
        .replace(/\b(post|publish|share|send)\b[^.]*\b(facebook|instagram|tiktok|twitter|linkedin|youtube|reddit|threads|bluesky|email|sms|whatsapp)\b/gi, " ")
        .replace(/\s+/g, " ").trim();
      body = purpose && purpose.length > 12
        ? `Sharing an update: ${sentence(purpose)} Thank you to everyone who has supported, shared, and encouraged us.`
        : "Sharing a quick update and a heartfelt thank-you to everyone who has supported, shared, and encouraged us.";
    }
    body = clean(body).slice(0, 2000);
    const platformLabel = action.platform === "sms" ? "text message" : action.platform;
    // Facebook Pages has the live review-queue RPC; use it when a campaign
    // resolves and the member's share choice allows agent drafting.
    if (action.platform === "facebook") {
      const { campaign } = await resolveCampaign(api, { campaignId, title: null }).catch(() => ({ campaign: null }));
      if (campaign) {
        try {
          const rows = await api.rpc("ifund_submit_post_draft", {
            p_campaign_id: campaign.id, p_provider: "facebook_pages",
            p_text: body, p_link: campaign.status === "active" ? campaignLink(campaign.id, campaign.status).campaign_url : null,
            p_lead_agent: "nexus" });
          const row = Array.isArray(rows) ? rows[0] : rows;
          if (row?.review_id)
            return { answer: limitParagraphs(`Done — I queued this exact text in your review queue for Facebook: "${body.slice(0, 240)}" Nothing has been posted yet; open Connections, review it, and press Post there to approve it.`),
              actions_performed: true,
              action: { kind: action.kind, platform: action.platform, review_id: row.review_id,
                review_status: row.review_status || "queued", published: false } };
        } catch { /* share choice off or queue unavailable: private review draft below */ }
      }
    }
    const saved = await savePrivateDraft({ api, env, requestId, campaignId,
      payload: { external_publish_review: { platform: action.platform, text: body,
        status: "awaiting_member_approval", published: false } } });
    if (saved) {
      const receiptPath = `/agents?saved=${saved.id}#saved-work`;
      const completion = action.platform === "facebook"
        ? "Nothing has been posted; set agent drafting to draft/review in Connections and ask again to queue it for the Post button there."
        : `Nothing has been posted or sent; IFund has no ${platformLabel} posting adapter yet, so review this exact text and post it yourself when ready.`;
      return { answer: `Done — I saved this exact text for your approval before anything goes to ${platformLabel}: ${CAMPAIGN_ORIGIN}${receiptPath}. ${completion}\n\n"${body.slice(0, 500)}"`,
        actions_performed: true,
        action: { kind: action.kind, platform: action.platform, saved_record_id: saved.id,
          receipt_path: receiptPath, receipt_url: CAMPAIGN_ORIGIN + receiptPath, published: false } };
    }
    return { answer: `I prepared the ${platformLabel} text but could not verify queueing it, so nothing was posted or sent. Here it is for your review:\n\n"${body.slice(0, 500)}"`,
      actions_performed: false, action: { kind: action.kind, platform: action.platform, published: false } };
  }

  if (action.kind === "save_document_draft") {
    // Document intent: generate the document and save it as a private
    // draft in the member's own team history. Nothing is published,
    // posted or sent, and the receipt carries no publish upsell.
    const generated = await generateText(env,
      "Write the private document draft the member asked for, in at most two short paragraphs (under 1,100 characters). Use only facts in their request; never invent names, amounts, deadlines or outcomes. Return only the document text.",
      redactTeamCredentials(action.brief), 500);
    let documentText = String(generated || "").trim();
    if (!documentText || isVerbatimEcho(documentText, action.brief)) {
      const purpose = extractPurpose(action.brief)
        .replace(/\b(document|doc|memo|write-?up|draft)\b/gi, " ")
        .replace(/\bdo not (publish|post|send|share|launch)\b.*$/i, " ")
        .replace(/\s+/g, " ").trim();
      documentText = purpose && purpose.length > 12
        ? `Document draft: ${sentence(purpose)} This private draft is saved for your review; add your details, dates and numbers before using it anywhere.`
        : "Document draft: add your details here. This private draft is saved for your review; nothing has been published or sent.";
    }
    documentText = limitParagraphs(redactTeamCredentials(documentText), { maxChars: 1100 });
    const documentTitle = clean(action.title || "Document draft").slice(0, 120);
    let saved = null;
    try {
      // Distinct deterministic event key from the request/reply/dispatch
      // keys so the saved document is its own team-history entry.
      const bits = String(requestId || "").replace(/-/g, "").split("");
      if (bits.length === 32) {
        bits[13] = (parseInt(bits[13], 16) ^ 2).toString(16);
        const tail = bits.slice(20).join("");
        bits.splice(20, 12, ...((parseInt(tail[0], 16) ^ 4).toString(16) + tail.slice(1)).split(""));
      }
      const eventKey = bits.length === 32
        ? [bits.slice(0, 8), bits.slice(8, 12), bits.slice(12, 16),
           bits.slice(16, 20), bits.slice(20)].map(part => part.join("")).join("-")
        : null;
      if (eventKey && api?.jwt)
        saved = await appendTeamContext({ env, jwt: api.jwt, eventKey,
          agentId: "nexus", speaker: "agent",
          campaignId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(campaignId || "") ? campaignId : null,
          content: JSON.stringify({ document_draft: {
            title: documentTitle, text: documentText,
            status: "draft", published: false } }) });
    } catch { saved = null; }
    if (saved?.state === "saved" && saved.id) {
      const receiptPath = `/agents?saved=${saved.id}#saved-work`;
      return { answer: `Done — I saved your document draft "${documentTitle}" privately here: ${CAMPAIGN_ORIGIN}${receiptPath}. It has not been published, posted or sent anywhere.\n\n${documentText}`,
        actions_performed: true,
        action: { kind: action.kind, saved_record_id: saved.id,
          receipt_path: receiptPath, receipt_url: CAMPAIGN_ORIGIN + receiptPath,
          published: false } };
    }
    return { answer: `I prepared your document draft but could not verify saving it, so nothing was published or sent. Here it is:\n\n${documentText}`,
      actions_performed: false, action: { kind: action.kind, published: false } };
  }

  if (action.kind === "list_campaigns") {
    const rows = await listCampaigns(api);
    if (!rows.length)
      return notDone("You don't have any campaigns yet. Tell me what you'd like to raise support for and I'll create a draft campaign for you now.");
    const names = rows.slice(0, 8)
      .map(row => `"${clean(row.title) || "Untitled"}" (${row.status}${row.goal_amount ? `, goal $${row.goal_amount}` : ""})`)
      .join("; ");
    return { answer: limitParagraphs(`Here are your campaigns: ${names}. Tell me which one to update, publish, or write a post for and I'll do it.`),
      actions_performed: false, action: { kind: action.kind, count: rows.length } };
  }

  if (action.kind === "create_campaign") {
    const todo = campaignTodo();
    const receipt = (extra = {}) => ({kind:action.kind, checklist:todo.receipt(), ...extra});
    const blocked = (answer, reason) => {
      todo.blockRemaining(reason);
      return {answer:limitParagraphs(answer),actions_performed:false,action:receipt()};
    };
    if (!await api.aiPermission("campaign", false)) {
      todo.set("permission","needs_input","Campaign AI assistance must be enabled by the member.");
      return blocked("Enable campaign AI assistance in My Account before I can prepare your campaign.", "Campaign AI permission required.");
    }
    todo.set("permission","done");
    todo.set("publish","deferred","Private draft only; no publication or external action.");
    const safeAction = {...action, brief:redactTeamCredentials(action.brief), title:action.title ? redactTeamCredentials(action.title) : null};
    const purpose = usablePurpose(extractPurpose(safeAction.brief)) || usablePurpose(safeAction.title);
    const goal = Number.isFinite(action.goal) && action.goal > 0 ? action.goal : 0;
    const category = CATEGORIES.includes(action.category) ? action.category : "other";
    todo.set("goal", goal ? "done" : "needs_input",goal ? "Member-provided amount." : "No confirmed amount; draft uses zero until reviewed.");
    todo.set("category","done",category);
    const legal = await legalAcceptanceOk(api);
    todo.set("agreement",legal ? "done" : "needs_input",legal ? "Acceptance verified." : "Member agreement must be accepted or verified.");
    if (!purpose) {
      todo.set("purpose","needs_input","The campaign purpose is missing.");
      return blocked("What are you raising support for?" + (!legal ? " You'll also need to accept the member agreement before saving." : ""), "A stated purpose is needed for truthful content.");
    }
    todo.set("purpose","done","Member-provided purpose.");
    const content = await campaignDraftContent(env,
      {...safeAction, requiredTitleLabel: action.requiredTitleLabel ||
        parseRequiredTitleLabel(safeAction.brief)});
    // Fallback options are authored from the cleaned purpose only, on
    // word boundaries, and every title honors a required label verbatim.
    const subject = trimToWordBoundary(
      purpose.replace(/^(?:my|our|the|a|an)\s+/i, ""), 72);
    const label = content.requiredTitleLabel;
    const titles = uniqueOptions([content.title, ...content.titleOptions,
      ...["Support for " + subject, "A step toward " + subject,
        "Together for " + subject, "Help make possible: " + subject,
        "Join the effort for " + subject]
        .map(t => honorRequiredTitleLabel(t, label, 120))],5,120);
    const summaries = uniqueOptions([content.summary,...content.summaryOptions,
      authoredSummary(purpose,goal),
      completeSentences("Take part in this effort for " +
        trimToWordBoundary(purpose, 320) +
        ". If this cause matters to you, consider sharing or supporting it.", 600)],2,600);
    todo.set("titles",titles.length===5?"done":"blocked");
    todo.set("summaries",summaries.length===2?"done":"blocked");
    todo.set("story",content.story.length>=1000&&countParagraphs(content.story)>=2?"done":"blocked");
    const coverBrief="Create a dignified illustrative cover for "+subject+". No fabricated beneficiary likeness, proof, dates or text.";
    todo.set("cover","deferred","Cover direction prepared; no image generated or uploaded.");
    const options={title_options:titles,summary_options:summaries,cover_brief:coverBrief};
    if (!legal || titles.length!==5 || summaries.length!==2 || content.story.length<1000 || countParagraphs(content.story)<2) {
      todo.set("duplicate_check","blocked","Not run; earlier checks incomplete.");
      todo.set("save","blocked",legal?"Content quality checks incomplete.":"Member agreement required.");
      return {answer:legal?"I prepared the campaign but couldn't verify all the required content checks. Nothing was saved.":LEGAL_ANSWER,
        actions_performed:false,action:receipt(options)};
    }
    const expected={owner_id:api.user.id,title:content.title,summary:content.summary,
      story:content.story,category,goal_amount:goal,status:"draft"};
    // Duplicate guard: never create a second draft with the same title.
    let duplicate=null;
    try {
      const existing=await api.rest("GET",
        `/rest/v1/ifund_campaigns?select=${CAMPAIGN_COLUMNS}&owner_id=eq.${api.user.id}&status=eq.draft&order=updated_at.desc&limit=50`);
      duplicate=findDuplicateDraft(existing,{title:content.title,ownerId:api.user.id,label});
    } catch { /* read failure: proceed, save verification still applies */ }
    if (duplicate) {
      todo.set("duplicate_check","done","Existing owner draft with this title found; no duplicate created.");
      todo.set("save","done","Existing verified draft reused.");
      // A retry that asks for artwork attaches to the existing draft
      // (cover repair 2026-12-20) instead of deferring or duplicating.
      let coverNote = "";
      let coverUrl = duplicate.cover_image_url || null;
      if (!coverUrl && /\b(?:cover|artwork|image)\b/i.test(safeAction.brief) &&
          !/\b(?:no|without|skip)\s+(?:cover|artwork|image)\b/i.test(safeAction.brief)) {
        const cover = await createCampaignCover({api,env,campaignId:duplicate.id,
          category:duplicate.category || category,brief:safeAction.brief,fetcher});
        todo.set("cover",cover.status,cover.detail);
        coverUrl = cover.cover_image_url || null;
        coverNote = cover.status === "done"
          ? " The AI cover is now attached to that draft."
          : " Artwork remains incomplete: " + cover.detail;
      } else {
        todo.set("cover", coverUrl ? "done" : "deferred",
          coverUrl ? "Existing draft already has a cover." : "Cover unchanged on the existing draft.");
      }
      const link=campaignLink(duplicate.id,duplicate.status);
      return done(`You already have a draft campaign "${clean(duplicate.title)}" — I opened that one instead of creating a duplicate: ${link.campaign_url}. It has not been published.${coverNote} Tell me what to change and I'll edit it.`,
        {campaign_id:duplicate.id,status:duplicate.status,title:clean(duplicate.title),duplicate:true,...link,...options,...(coverUrl?{cover_image_url:coverUrl}:{}),checklist:todo.receipt()});
    }
    todo.set("duplicate_check","done","No existing owner draft with this title.");
    let saved;
    try {
      const rows=await api.rest("POST",`/rest/v1/ifund_campaigns?select=${CAMPAIGN_COLUMNS}`,expected);
      saved=verifiedCampaignDraft(rows,expected);
    } catch { /* Never imply that an ambiguous write was rolled back. */ }
    if (!saved) {
      todo.set("save","blocked","Draft write was not verified.");
      return {answer:"I prepared the campaign, but couldn't verify the save. Check My Campaigns before retrying so we don't create a duplicate.",
        actions_performed:false,action:receipt(options)};
    }
    todo.set("save","done","Owner, draft status, ID and all saved fields verified.");
    const cover=await createCampaignCover({api,env,campaignId:saved.id,category,brief:safeAction.brief,fetcher});
    todo.set("cover",cover.status,cover.detail);
    const link=campaignLink(saved.id,saved.status);
    const next=goal?"Review it before publishing.":"What fundraising amount should I set? I left it blank rather than guessing. Open the draft to set its goal or ask me there.";
    return done(`Done — I created your draft campaign "${clean(saved.title)}"${goal ? ` with a $${goal} goal` : ""}. Open it here: ${link.campaign_url} — it has not been published. ${cover.status==="done"?"The AI cover is attached. ":cover.status==="deferred"?"":"Artwork remains incomplete: "+cover.detail+" "}${next}`,
      {campaign_id:saved.id,status:saved.status,title:clean(saved.title),...link,...options,...(cover.cover_image_url?{cover_image_url:cover.cover_image_url}:{}),checklist:todo.receipt()});
  }

  if (action.kind === "create_social_post") {
    let body = action.quoted;
    if (!body) {
      body = await generateText(env,
        "Write one warm, truthful IFund community post (under 500 characters) from the member's request. Use only their facts; no invented amounts, outcomes or urgency. Return only the post text.",
        redactTeamCredentials(action.brief), 300);
    }
    // Never post the member's instruction back as the post itself.
    if (!action.quoted && (!body || isVerbatimEcho(body, action.brief))) {
      const purpose = extractPurpose(action.brief);
      body = purpose && !/^(an? )?(update|post|announcement)\b/i.test(purpose)
        ? `Sharing an update: ${sentence(purpose)} Thank you to everyone who has supported, shared, and encouraged us — it truly helps.`
        : "Sharing a quick update and a heartfelt thank-you to everyone who has supported, shared, and encouraged us — it truly helps.";
    }
    body = clean(body).slice(0, 2000);
    const rows = await api.rest("POST",
      "/rest/v1/ifund_posts?select=id,author_id,body,created_at",
      { author_id: api.user.id, body });
    const saved = Array.isArray(rows) ? rows[0] : null;
    if (!saved || saved.author_id !== api.user.id)
      throw Error("post_create_unverified");
    return done(
      `Done — I posted that to your IFund social feed: "${body.slice(0, 240)}${body.length > 240 ? "…" : ""}" ` +
      `It's live on /social now; tell me if you'd like a follow-up post or a campaign update next.`,
      { post_id: saved.id });
  }

  if (action.kind === "update_profile") {
    let value = action.quoted;
    if (!value && action.field === "bio") {
      value = await generateText(env,
        "Write a warm first-person profile bio under 400 characters from the member's request. Use only their facts. Return only the bio.",
        redactTeamCredentials(action.brief), 250);
    }
    value = clean(value || "").slice(0, action.field === "bio" ? 900 : 100);
    if (value && !action.quoted && isVerbatimEcho(value, action.brief)) value = "";
    if (!value)
      return notDone(`Tell me the exact ${action.field === "bio" ? "bio" : "display name"} you'd like, in quotes, and I'll save it to your profile right away.`);
    const rows = await api.rest("PATCH",
      `/rest/v1/ifund_profiles?id=eq.${api.user.id}&select=id,display_name,bio`,
      { [action.field]: value });
    const saved = Array.isArray(rows) ? rows[0] : null;
    if (!saved || saved.id !== api.user.id) throw Error("profile_update_unverified");
    return done(
      `Done — your profile ${action.field === "bio" ? "bio" : "display name"} now reads "${value.slice(0, 240)}". ` +
      `You can see it on My Profile, and I can adjust the wording anytime you ask.`,
      { field: action.field });
  }

  // Everything below acts on one of the member's campaigns. An id or
  // title named in the request itself wins over ambient page context,
  // so an edit can never land on (or duplicate) a different campaign.
  const { campaign, rows } = await resolveCampaign(api, {
    campaignId: action.campaignId || campaignId,
    title: action.targetTitle || action.title });

  if (action.kind === "attach_campaign_cover") {
    // Attach artwork to the named existing draft only — never create.
    if (!campaign) return chooseCampaignAnswer(rows, "attach a cover to");
    const link = campaignLink(campaign.id, campaign.status);
    if (campaign.status !== "draft")
      return notDone(`"${clean(campaign.title)}" is ${campaign.status}, so I won't change its cover from chat — open its workspace to update the cover there: ${link.campaign_url}.`);
    if (campaign.cover_image_url)
      return { answer: `"${clean(campaign.title)}" already has a cover attached: ${link.campaign_url}. I didn't create or change anything.`,
        actions_performed: false,
        action: { kind: action.kind, campaign_id: campaign.id, duplicate: true,
          cover_image_url: campaign.cover_image_url, ...link } };
    const cover = await createCampaignCover({ api, env, campaignId: campaign.id,
      category: campaign.category || action.category || "other",
      brief: action.brief, fetcher });
    if (cover.status === "done")
      return done(`Done — I generated and attached the AI cover to your existing draft "${clean(campaign.title)}": ${link.campaign_url}. No new draft was created and it has not been published.`,
        { campaign_id: campaign.id, duplicate: true,
          cover_image_url: cover.cover_image_url, ...link });
    return { answer: `I found your existing draft "${clean(campaign.title)}" (${link.campaign_url}) and did not create a duplicate, but artwork remains incomplete: ${cover.detail}`,
      actions_performed: false,
      action: { kind: action.kind, campaign_id: campaign.id, duplicate: true, ...link } };
  }

  if (action.kind === "save_message_draft") {
    if (!campaign) return chooseCampaignAnswer(rows, "save that message draft for");
    const generated = parseJsonObject(await generateText(env,
      "Write a warm, truthful supporter message draft. Use only facts in the request and campaign title; never invent donations or outcomes. Return ONLY JSON: {\"subject\":\"...\",\"content\":\"...\"}.",
      JSON.stringify({ request: redactTeamCredentials(action.brief), campaign_title: campaign.title }),
      700));
    const subject = clean(generated?.subject || `An update on ${campaign.title}`).slice(0, 160);
    const genContent = String(generated?.content || "").trim();
    const content = (genContent && !isVerbatimEcho(genContent, action.brief)
      ? genContent
      : `Hello, and thank you for supporting "${clean(campaign.title)}". ` +
        `We wanted to share a quick update and our gratitude — your support, shares, and encouragement make a real difference. ` +
        `We'll keep posting updates here as the campaign grows. Thank you for being part of it.`)
      .slice(0, 8000);
    const saved = await api.rpc("ifund_communications_save", {
      p_operation_id: requestId, p_message_id: null, p_revision: null,
      p_campaign_id: campaign.id, p_subject: subject, p_content: content,
      p_comm_type: "update",
    });
    const message = saved?.message || saved;
    if (!message?.id) throw Error("message_draft_unverified");
    return done(
      `Done — I saved a supporter message draft for "${clean(campaign.title)}" with the subject "${subject}". ` +
      `It's in your Communications workspace for your review; sending still needs your go-ahead on the exact text there.`,
      { campaign_id: campaign.id, message_id: message.id });
  }

  if (action.kind === "write_story") {
    const story = await generateText(env,
      "You are SAGA, IFund's campaign writing agent. Write a truthful, specific campaign story (1000-2500 characters) using only facts in the member's request and campaign. Author it in your own words — never copy or echo the member's request text. Never invent names, amounts, diagnoses, deadlines or outcomes. Return only the story.",
      JSON.stringify({ request: redactTeamCredentials(action.brief),
        campaign: campaign ? { title: campaign.title, summary: campaign.summary,
          story: String(campaign.story || "").slice(0, 3000), goal_amount: campaign.goal_amount } : null }),
      1100);
    const generatedStory = String(story || "").trim();
    // Authored fallback (flaw 2): a failed or echoing generation must
    // never save the request verbatim as the story.
    const purpose = extractPurpose(action.brief)
      .replace(/\bstory\b/gi, " ").replace(/\s+/g, " ").trim();
    const text = generatedStory && generatedStory.length >= 1000 &&
      !isVerbatimEcho(generatedStory, action.brief)
      ? ensureStoryParagraphs(generatedStory)
      : authoredStory(
          purpose && purpose.length > 12 ? purpose : (campaign?.summary || campaign?.title || purpose),
          campaign?.goal_amount, campaign?.title);
    if (campaign) {
      if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
      const updated = await api.rest("PATCH",
        `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&select=${CAMPAIGN_COLUMNS}`,
        { story: text.slice(0, 15000) });
      const saved = Array.isArray(updated) ? updated[0] : null;
      if (!saved || saved.owner_id !== api.user.id) throw Error("story_save_unverified");
      const link = campaignLink(campaign.id, saved.status || campaign.status);
      return { answer: `Done — I wrote this story and saved it to "${clean(campaign.title)}" (${link.campaign_url}):\n\n${text}`,
        actions_performed: true,
        action: { kind: action.kind, campaign_id: campaign.id, ...link } };
    }
    return { answer: text, actions_performed: false, action: { kind: action.kind } };
  }

  if (!campaign) {
    const verb = action.kind === "set_campaign_status"
      ? (action.status === "active" ? "publish" : "pause")
      : action.kind === "delete_draft_campaign" ? "delete" : "update";
    return chooseCampaignAnswer(rows, verb);
  }

  if (action.kind === "apply_analysis_recommendation") {
    // Grounded-analysis apply, invocable from chat (acceptance repair
    // 2026-12-18): campaign id/title + field + value, owner-checked,
    // compare-and-set on the member's own draft, verified save, receipt.
    // It edits that draft only — never creates, publishes, or moves money.
    if (campaign.status !== "draft")
      return notDone(`"${clean(campaign.title)}" is ${campaign.status}, so I won't apply changes to it from chat — analysis recommendations apply to your private draft. I can still tell you exactly what to change in its workspace.`);
    if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
    let value = action.value ?? action.quoted ?? null;
    if (action.field === "goal_amount") value = action.goal ?? value;
    if (value == null || value === "") {
      const subject = extractPurpose(action.brief)
        .replace(/\b(apply|recommendation|suggestion|summary|story|title|description|campaign|improve|edit|update)\b/gi, " ")
        .replace(/\s+/g, " ").trim();
      const basis = subject.length > 12 ? subject
        : (campaign.summary || campaign.title);
      if (action.field === "summary") value = authoredSummary(basis, campaign.goal_amount);
      else if (action.field === "story") value = authoredStory(basis, campaign.goal_amount, campaign.title);
      else if (action.field === "title") value = authoredTitle(basis);
      else return notDone(`Tell me the exact ${action.field.replace("_", " ")} to apply to "${clean(campaign.title)}" and I'll save it right away.`);
    }
    let receipt;
    try {
      receipt = await applyAnalysisRecommendation({ api,
        campaignId: campaign.id, field: action.field, value });
    } catch {
      return notDone(`I couldn't verify applying that ${action.field.replace("_", " ")} change to "${clean(campaign.title)}", so I haven't claimed it as done. Check the draft and ask me again with the exact value if it didn't save.`);
    }
    const link = campaignLink(campaign.id, campaign.status);
    return done(
      `Done — I applied the ${action.field.replace("_", " ")} change to your draft "${clean(campaign.title)}" and verified the save: ${link.campaign_url}. It has not been published.`,
      { campaign_id: campaign.id, field: action.field,
        applied: receipt.applied, verified: receipt.verified, ...link });
  }

  if (action.kind === "delete_draft_campaign") {
    if (campaign.status !== "draft")
      return notDone(`"${clean(campaign.title)}" is ${campaign.status}, so I won't delete it — published campaigns can have supporters and need the archive path instead. I can pause it for you right now if you'd like.`);
    const deleted = await api.rest("DELETE",
      `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&status=eq.draft&select=id,owner_id,status`);
    if (!Array.isArray(deleted) || deleted.length !== 1)
      throw Error("campaign_delete_unverified");
    return done(`Done — I deleted the draft campaign "${clean(campaign.title)}". Your other campaigns are untouched.`,
      { campaign_id: campaign.id, deleted: true });
  }

  if (action.kind === "set_campaign_status") {
    if (campaign.status === action.status) {
      const link = campaignLink(campaign.id, campaign.status);
      return { answer: limitParagraphs(`"${clean(campaign.title)}" is already ${action.status === "active" ? "published and live" : "paused"}, so no change was needed. Open it here: ${link.campaign_url} — or tell me what you'd like next and I'll do it.`),
        actions_performed: false,
        action: { kind: action.kind, campaign_id: campaign.id, status: campaign.status, ...link } };
    }
    if (action.status === "active") {
      if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
      const missing = [
        !clean(campaign.title) && "a title",
        !clean(campaign.story) && "a story",
        !(Number(campaign.goal_amount) > 0) && "a goal amount",
      ].filter(Boolean);
      if (missing.length)
        return notDone(`"${clean(campaign.title) || "Your campaign"}" still needs ${missing.join(" and ")} before it can go live. Give me those details and I'll add them and publish it for you.`);
    }
    const updated = await api.rest("PATCH",
      `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&status=eq.${campaign.status}&select=${CAMPAIGN_COLUMNS}`,
      { status: action.status });
    const saved = Array.isArray(updated) ? updated[0] : null;
    if (!saved || saved.owner_id !== api.user.id || saved.status !== action.status)
      throw Error("campaign_status_unverified");
    const link = campaignLink(saved.id, saved.status);
    return done(
      action.status === "active"
        ? `Done — "${clean(saved.title)}" is now published and live on IFund: ${link.campaign_url}. Share that link anywhere, or ask me to write the launch post and I'll post it to your IFund feed.`
        : `Done — "${clean(saved.title)}" is paused and no longer accepting support. Open it here: ${link.campaign_url} — or ask me to resume it anytime and I'll put it back live.`,
      { campaign_id: saved.id, status: saved.status, ...link });
  }

  if (action.kind === "update_campaign") {
    if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
    const patch = {};
    if (action.field === "goal_amount") patch.goal_amount = action.goal;
    else if (action.field === "title")
      patch.title = action.quoted
        ? trimToWordBoundary(clean(action.quoted), 120)
        : authoredTitle(campaign.summary || campaign.title);
    else if (action.field === "category") {
      // "Change the category" without naming one must not silently set
      // the default "other" (audit 2026-12-14).
      const named = namedCategory(action.brief);
      if (!named)
        return notDone(`Which category should "${clean(campaign.title)}" use? Choose one of: ${CATEGORIES.join(", ")} — tell me and I'll save it right away.`);
      patch.category = named;
    }
    else {
      // Exact text the member supplied in quotes ("set the summary to
      // '…'") is intentional and saved as given; anything else must be
      // authored prose, never the request echoed back (flaw 2).
      const exactText = action.quoted && /\b(?:to|=|:)\s*["“']/.test(action.brief)
        ? clean(action.quoted) : "";
      if (exactText) {
        patch[action.field] = action.field === "summary"
          ? completeSentences(exactText, 600)
          : completeSentences(exactText, 15000);
      } else {
        const generated = await generateText(env,
          action.field === "summary"
            ? "Write a truthful campaign summary in one or two sentences (under 600 characters) using only the member's facts. Author it in your own words — never copy or echo the member's request text. Return only the summary."
            : "Write a truthful campaign story (1000-2500 characters) using only the member's facts; author it in your own words — never copy or echo the member's request text; never invent names, amounts or outcomes. Return only the story.",
          JSON.stringify({ request: redactTeamCredentials(action.brief),
            campaign: { title: campaign.title, summary: campaign.summary,
              story: String(campaign.story || "").slice(0, 3000) } }),
          action.field === "summary" ? 300 : 1100);
        const generatedText = String(generated || "").trim();
        const purpose = extractPurpose(action.brief)
          .replace(/\b(summary|story|short description|description)\b/gi, " ")
          .replace(/\s+/g, " ").trim();
        const subject = purpose && purpose.length > 12
          ? purpose : (campaign.summary || campaign.title);
        patch[action.field] = generatedText && !isVerbatimEcho(generatedText, action.brief) &&
          (action.field !== "story" || generatedText.length >= 1000)
          ? (action.field === "summary" ? completeSentences(clean(generatedText), 600)
             : completeSentences(ensureStoryParagraphs(generatedText), 15000))
          : (action.field === "summary"
             ? authoredSummary(subject, campaign.goal_amount)
             : authoredStory(subject, campaign.goal_amount, campaign.title));
      }
    }
    if (!Object.keys(patch).length || Object.values(patch).some(v => v === "" || v == null))
      return notDone("Tell me the exact change you'd like — for example the new title in quotes or the new goal amount — and I'll save it to your campaign right away.");
    const updated = await api.rest("PATCH",
      `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&select=${CAMPAIGN_COLUMNS}`,
      patch);
    const saved = Array.isArray(updated) && updated.length === 1 ? updated[0] : null;
    if (!saved || saved.id !== campaign.id || saved.owner_id !== api.user.id ||
        (action.field === "goal_amount"
          ? Number(saved[action.field]) !== Number(patch[action.field])
          : String(saved[action.field]) !== String(patch[action.field])))
      throw Error("campaign_update_unverified");
    // Readback: Done is claimed only after a fresh GET shows the exact
    // value in the exact field the workspace displays (summary = Short
    // description). PATCH echo alone proved insufficient live.
    let readback;
    try { readback = await api.rest("GET",
      `/rest/v1/ifund_campaigns?select=${CAMPAIGN_COLUMNS}&id=eq.${campaign.id}&owner_id=eq.${api.user.id}&limit=1`); }
    catch { readback=null; }
    const verified = Array.isArray(readback) && readback.length === 1 ? readback[0] : null;
    if (!verified || verified.id !== campaign.id || verified.owner_id !== api.user.id ||
        (action.field === "goal_amount"
          ? Number(verified[action.field]) !== Number(patch[action.field])
          : String(verified[action.field]) !== String(patch[action.field])))
      return notDone("The campaign update was submitted, but I could not verify the saved result. Check your campaign before retrying to avoid repeating a change.");
    const label = { goal_amount: `goal is now $${saved.goal_amount}`,
      title: `title is now "${clean(saved.title)}"`,
      category: `category is now ${saved.category}`,
      summary: "summary is updated", story: "story is updated" }[action.field];
    const link = campaignLink(verified.id, verified.status);
    const answer = `Done — your campaign "${clean(verified.title)}" ${label}. It's saved${verified.status === "active" ? " and live" : verified.status === "draft" ? " as a draft" : ""} — open it here: ${link.campaign_url}; tell me the next change and I'll make it.`;
    return action.field === "story"
      ? { answer: `${answer}\n\n${patch.story}`, actions_performed: true,
          action: { kind: action.kind, campaign_id: saved.id, field: action.field, ...link } }
      : done(answer, { campaign_id: saved.id, field: action.field, ...link });
  }

  return notDone("Tell me exactly what you'd like done with your campaign, post, or profile and I'll do it here.");
}
