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
import { redactTeamCredentials } from "./teamContext.js";

export const MAX_RESPONSE_PARAGRAPHS = 2;

const CATEGORIES = ["medical","emergency","education","community","animals",
  "business","creative","memorial","disaster_relief","environment","other"];
const CAMPAIGN_COLUMNS =
  "id,owner_id,title,summary,story,category,goal_amount,status,created_at,updated_at";

const clean = value => String(value || "").replace(/\s+/g, " ").trim();
const lower = value => clean(value).toLocaleLowerCase("en-US");

/** Enforce the owner's 2-paragraph cap on user-facing agent replies. */
export function limitParagraphs(text, { exempt = false, maxChars = 1600 } = {}) {
  const value = String(text || "").trim();
  if (!value) return value;
  if (exempt) return value.slice(0, 6000);
  const paragraphs = value.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  let joined = paragraphs.slice(0, MAX_RESPONSE_PARAGRAPHS).join("\n\n");
  // A single wall of text still has to stay quick to read on a phone.
  if (joined.length > maxChars) {
    const cut = joined.slice(0, maxChars);
    const boundary = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "),
      cut.lastIndexOf("? "));
    joined = (boundary > maxChars * 0.5 ? cut.slice(0, boundary + 1) : cut).trim();
  }
  return joined;
}

export function countParagraphs(text) {
  return String(text || "").trim().split(/\n\s*\n/).filter(p => p.trim()).length;
}

const BOUNDARY_PATTERNS = [
  { kind: "money", re: /\b(withdraw|payout|pay out|cash out|refund|chargeback|send (?:me )?(?:the )?money|transfer (?:the )?funds|move (?:the )?money)\b/i,
    answer: "I can't move money, pay out, or refund from chat — those stay in the verified payment workflow so your funds stay protected. I can prepare everything else here: update the campaign, draft the update post, or save a supporter message for your review." },
  { kind: "billing", re: /\b(change|update|cancel|upgrade|downgrade)\b[^.]{0,40}\b(subscription|billing|plan|payment method|card)\b/i,
    answer: "Billing changes need your confirmation in subscription settings, so I won't change your plan or payment method from chat. Tell me what you'd like changed and I'll prepare the exact step, or ask me to update your campaign or content and I'll do it now." },
  { kind: "external_publish", re: /\b(post|publish|share|send)\b[^.]{0,60}\b(facebook|instagram|tiktok|twitter|linkedin|youtube|reddit|threads|bluesky|email|text message|sms|whatsapp)\b/i,
    answer: "Publishing or sending through an outside platform needs your go-ahead on the exact text in that workflow, so I haven't sent anything externally. I can save the draft here now and post it to your IFund social feed if you'd like." },
  { kind: "account_control", re: /\b(delete my account|change (?:my )?(?:password|email|role)|make me (?:an )?admin|give .* admin|dns|hosting)\b/i,
    answer: "Account-control changes like passwords, roles, DNS, or hosting can't be done from agent chat. I can still update your profile, campaigns, posts, and drafts for you right here." },
];

const ACTION_VERB = /\b(create|make|start|set up|setup|build|write|draft|compose|generate|update|change|edit|rename|publish|launch|pause|resume|post|save|add|delete|remove|list|show|fix|rewrite|improve)\b/i;
const QUESTION_ONLY = /^(how|what|why|when|where|who|should|can you explain|explain|tell me about|do i need)\b/i;

function quoted(text) {
  const match = /["“]([^"”]{2,160})["”]/.exec(text) ||
    /'([^']{2,160})'/.exec(text);
  return match ? clean(match[1]) : null;
}
function moneyAmount(text) {
  const match = /\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/.exec(text) ||
    /\bgoal(?: amount)? (?:of |to |is )?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i.exec(text);
  if (!match) return null;
  const amount = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(amount) && amount > 0 && amount <= 999999999 ? amount : null;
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

/**
 * Classify a member request. Returns null for ordinary questions/advice,
 * a boundary result for hard-boundary asks, or an executable owner action.
 */
export function detectAgentAction(question) {
  const text = clean(question);
  const value = lower(text);
  if (!text) return null;
  for (const boundary of BOUNDARY_PATTERNS) {
    if (boundary.re.test(text)) return { kind: "boundary", boundary: boundary.kind, answer: boundary.answer };
  }
  if (QUESTION_ONLY.test(text) && !/\bfor me\b/i.test(text)) return null;
  if (!ACTION_VERB.test(text)) return null;

  const title = quoted(text);
  const goal = moneyAmount(text);

  if (/\b(list|show)\b[^.]{0,30}\bmy campaigns\b/i.test(text))
    return { kind: "list_campaigns" };
  if (/\b(delete|remove)\b[^.]{0,40}\b(draft|campaign)\b/i.test(text))
    return { kind: "delete_draft_campaign", title };
  if (/\b(publish|launch|make (?:it )?live|go live)\b[^.]{0,40}\bcampaign\b/i.test(text) ||
      /\bpublish (?:it|this|my campaign)\b/i.test(text))
    return { kind: "set_campaign_status", status: "active", title };
  if (/\b(pause|unpublish|take down)\b[^.]{0,40}\bcampaign\b/i.test(text))
    return { kind: "set_campaign_status", status: "paused", title };
  if (/\b(resume|republish|reactivate)\b[^.]{0,40}\bcampaign\b/i.test(text))
    return { kind: "set_campaign_status", status: "active", title };

  if (/\b(create|make|start|set up|setup|build|launch)\b[^.]{0,60}\b(campaign|fundraiser|fundraising page)\b/i.test(text) ||
      /\bcampaign\b[^.]{0,30}\bfor me\b/i.test(text))
    return { kind: "create_campaign", title, goal, category: categoryOf(text), brief: text };

  if (/\b(post|publish|share)\b[^.]{0,50}\b(update|post|announcement)\b/i.test(text) ||
      /\bpost (?:this|that|it)\b/i.test(text) ||
      /\b(write|draft|create|compose)\b[^.]{0,40}\b(social post|post for (?:my|the) (?:feed|social|community))\b/i.test(text))
    return { kind: "create_social_post", brief: text, quoted: title };

  if (/\b(write|draft|compose|create|prepare)\b[^.]{0,50}\b(thank[- ]you|supporter (?:message|email|update)|message to (?:my )?supporters|update message)\b/i.test(text) ||
      /\bsave\b[^.]{0,30}\b(message|draft)\b/i.test(text))
    return { kind: "save_message_draft", brief: text, title };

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
    return { kind: "write_story", brief: text, title };
  const campaignField =
    /\b(goal|target)\b/i.test(text) && goal ? "goal_amount" :
    /\b(rename|title)\b/i.test(text) && title ? "title" :
    /\b(summary|short description)\b/i.test(text) ? "summary" :
    /\b(story|description)\b/i.test(text) ? "story" :
    /\bcategory\b/i.test(text) ? "category" : null;
  if (campaignField && /\b(update|change|edit|set|rename|rewrite|improve|write|fix)\b/i.test(text) &&
      (/\bcampaign\b/i.test(text) || campaignField === "story"))
    return { kind: "update_campaign", field: campaignField, title, goal,
      category: categoryOf(text), brief: text, quoted: title };

  return null;
}

export function isStoryGenerationRequest(question, selected) {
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
  if (campaignId) {
    const found = rows.find(row => row.id === campaignId);
    if (found) return { campaign: found, rows };
  }
  if (title) {
    const wanted = lower(title);
    const found = rows.find(row => lower(row.title) === wanted) ||
      rows.find(row => lower(row.title).includes(wanted));
    if (found) return { campaign: found, rows };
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
      `&owner_id=eq.${api.user.id}&terms_version=eq.2026-11-10-v4&limit=1`);
    return Array.isArray(rows) && rows[0]?.owner_id === api.user.id &&
      rows[0]?.explicit_consent === true;
  } catch { return false; }
}

const LEGAL_ANSWER =
  "Before I can save or publish a campaign, the current member agreement needs your acceptance — that's the one step only you can do. Open your campaign workspace, accept it there, then ask me again and I'll finish this immediately.";

async function campaignDraftContent(env, action) {
  const generated = parseJsonObject(await generateText(env,
    "You write truthful fundraising campaign drafts for Interplanetary Fund. Use only facts in the member's request; never invent names, amounts, diagnoses, deadlines or outcomes. Return ONLY JSON: {\"title\":\"...\",\"summary\":\"one or two sentences\",\"story\":\"3-5 short paragraphs\"}.",
    JSON.stringify({ request: redactTeamCredentials(action.brief),
      requested_title: action.title, goal_amount: action.goal, category: action.category }),
    900));
  const purpose = clean(action.brief
    .replace(/\b(create|make|start|set up|setup|build|launch|please|for me|a campaign|an? fundraiser|fundraising page)\b/gi, " ")
    .replace(/\$\s?[0-9,]+(?:\.[0-9]{1,2})?/g, " "));
  return {
    title: clean(action.title || generated?.title || purpose).slice(0, 120) || "My campaign",
    summary: clean(generated?.summary || purpose).slice(0, 600),
    story: String(generated?.story || purpose || "").trim().slice(0, 15000),
  };
}

/**
 * Execute a detected owner action. Returns {answer, actions_performed,
 * action?} with the answer already inside the 2-paragraph cap (story
 * output exempt). Throws only on unverifiable upstream failures.
 */
export async function executeAgentAction({ api, env, action, campaignId, requestId }) {
  const done = (answer, receipt) => ({
    answer: limitParagraphs(answer), actions_performed: true,
    action: receipt ? { kind: action.kind, ...receipt } : { kind: action.kind },
  });
  const notDone = answer => ({ answer: limitParagraphs(answer), actions_performed: false });

  if (action.kind === "boundary") return notDone(action.answer);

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
    if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
    const content = await campaignDraftContent(env, action);
    const rows = await api.rest("POST",
      `/rest/v1/ifund_campaigns?select=${CAMPAIGN_COLUMNS}`, {
        owner_id: api.user.id, title: content.title, summary: content.summary,
        story: content.story, category: action.category || "other",
        goal_amount: action.goal || 0, status: "draft",
      });
    const saved = Array.isArray(rows) ? rows[0] : null;
    if (!saved || saved.owner_id !== api.user.id || saved.status !== "draft")
      throw Error("campaign_create_unverified");
    return done(
      `Done — I created your draft campaign "${clean(saved.title)}"${saved.goal_amount ? ` with a $${saved.goal_amount} goal` : ""}. ` +
      `It's saved as a draft so you can review it first; open it from My Campaigns, or tell me to publish it, change the goal, or rewrite the story and I'll do that next.`,
      { campaign_id: saved.id, status: saved.status, title: clean(saved.title) });
  }

  if (action.kind === "create_social_post") {
    let body = action.quoted;
    if (!body) {
      body = await generateText(env,
        "Write one warm, truthful IFund community post (under 500 characters) from the member's request. Use only their facts; no invented amounts, outcomes or urgency. Return only the post text.",
        redactTeamCredentials(action.brief), 300);
    }
    body = clean(body || action.brief).slice(0, 2000);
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

  // Everything below acts on one of the member's campaigns.
  const { campaign, rows } = await resolveCampaign(api, { campaignId, title: action.title });

  if (action.kind === "save_message_draft") {
    if (!campaign) return chooseCampaignAnswer(rows, "save that message draft for");
    const generated = parseJsonObject(await generateText(env,
      "Write a warm, truthful supporter message draft. Use only facts in the request and campaign title; never invent donations or outcomes. Return ONLY JSON: {\"subject\":\"...\",\"content\":\"...\"}.",
      JSON.stringify({ request: redactTeamCredentials(action.brief), campaign_title: campaign.title }),
      700));
    const subject = clean(generated?.subject || `An update on ${campaign.title}`).slice(0, 160);
    const content = String(generated?.content || action.brief).trim().slice(0, 8000);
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
      "You are IFund's Story Agent. Write a truthful, specific campaign story (1000-2500 characters) using only facts in the member's request and campaign. Never invent names, amounts, diagnoses, deadlines or outcomes. Return only the story.",
      JSON.stringify({ request: redactTeamCredentials(action.brief),
        campaign: campaign ? { title: campaign.title, summary: campaign.summary,
          story: String(campaign.story || "").slice(0, 3000), goal_amount: campaign.goal_amount } : null }),
      1100);
    const text = String(story || "").trim();
    if (!text) throw Error("story_generation_unverified");
    if (campaign) {
      if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
      const updated = await api.rest("PATCH",
        `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&select=${CAMPAIGN_COLUMNS}`,
        { story: text.slice(0, 15000) });
      const saved = Array.isArray(updated) ? updated[0] : null;
      if (!saved || saved.owner_id !== api.user.id) throw Error("story_save_unverified");
      return { answer: `Done — I wrote this story and saved it to "${clean(campaign.title)}":\n\n${text}`,
        actions_performed: true,
        action: { kind: action.kind, campaign_id: campaign.id } };
    }
    return { answer: text, actions_performed: false, action: { kind: action.kind } };
  }

  if (!campaign) {
    const verb = action.kind === "set_campaign_status"
      ? (action.status === "active" ? "publish" : "pause")
      : action.kind === "delete_draft_campaign" ? "delete" : "update";
    return chooseCampaignAnswer(rows, verb);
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
    if (campaign.status === action.status)
      return done(`"${clean(campaign.title)}" is already ${action.status === "active" ? "published and live" : "paused"}, so no change was needed. Tell me what you'd like next and I'll do it.`,
        { campaign_id: campaign.id, status: campaign.status });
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
    return done(
      action.status === "active"
        ? `Done — "${clean(saved.title)}" is now published and live on IFund. Share its page from My Campaigns, or ask me to write the launch post and I'll post it to your IFund feed.`
        : `Done — "${clean(saved.title)}" is paused and no longer accepting support. Ask me to resume it anytime and I'll put it back live.`,
      { campaign_id: saved.id, status: saved.status });
  }

  if (action.kind === "update_campaign") {
    if (!await legalAcceptanceOk(api)) return notDone(LEGAL_ANSWER);
    const patch = {};
    if (action.field === "goal_amount") patch.goal_amount = action.goal;
    else if (action.field === "title") patch.title = clean(action.quoted).slice(0, 120);
    else if (action.field === "category") patch.category = action.category;
    else {
      const generated = await generateText(env,
        action.field === "summary"
          ? "Write a truthful campaign summary in one or two sentences (under 600 characters) using only the member's facts. Return only the summary."
          : "Write a truthful campaign story (1000-2500 characters) using only the member's facts; never invent names, amounts or outcomes. Return only the story.",
        JSON.stringify({ request: redactTeamCredentials(action.brief),
          campaign: { title: campaign.title, summary: campaign.summary,
            story: String(campaign.story || "").slice(0, 3000) } }),
        action.field === "summary" ? 300 : 1100);
      const value = clean(action.quoted && action.field === "summary" ? action.quoted : generated || "");
      if (!value) throw Error("campaign_content_unverified");
      patch[action.field] = action.field === "summary" ? value.slice(0, 600) : String(generated).trim().slice(0, 15000);
    }
    if (!Object.keys(patch).length || Object.values(patch).some(v => v === "" || v == null))
      return notDone("Tell me the exact change you'd like — for example the new title in quotes or the new goal amount — and I'll save it to your campaign right away.");
    const updated = await api.rest("PATCH",
      `/rest/v1/ifund_campaigns?id=eq.${campaign.id}&owner_id=eq.${api.user.id}&select=${CAMPAIGN_COLUMNS}`,
      patch);
    const saved = Array.isArray(updated) ? updated[0] : null;
    if (!saved || saved.owner_id !== api.user.id) throw Error("campaign_update_unverified");
    const label = { goal_amount: `goal is now $${saved.goal_amount}`,
      title: `title is now "${clean(saved.title)}"`,
      category: `category is now ${saved.category}`,
      summary: "summary is updated", story: "story is updated" }[action.field];
    const answer = `Done — your campaign "${clean(saved.title)}" ${label}. It's saved${saved.status === "active" ? " and live" : " as a draft"}; tell me the next change and I'll make it.`;
    return action.field === "story"
      ? { answer: `${answer}\n\n${patch.story}`, actions_performed: true,
          action: { kind: action.kind, campaign_id: saved.id, field: action.field } }
      : done(answer, { campaign_id: saved.id, field: action.field });
  }

  return notDone("Tell me exactly what you'd like done with your campaign, post, or profile and I'll do it here.");
}
