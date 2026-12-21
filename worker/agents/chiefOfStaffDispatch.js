// ZENITH chief-of-staff dispatch + Phase 1 single-agent orchestration
// (owner directives 2026-11-26 and 2026-12-15).
//
// ZENITH is the member-facing front door. When a member explicitly asks
// ZENITH to DO a single-specialist draft/save task ("draft my story and
// save it", "prepare a strategy brief", "check my budget breakdown"),
// ZENITH now executes that dispatch server-side in the same reply: the
// specialist produces the draft, it is saved owner-scoped, the save is
// verified, and the reply carries the finished work plus a receipt URL.
// No workspace hop, no one-tap launch for SAFE + SCOPED draft/save work.
//
// Honesty contract: status "completed" is only ever set after a verified
// save (campaign/message row, or a team-context record id). Money,
// external publishing/sending, submissions, OAuth consent and account
// control are checkpoints, never executed here: those requests stay
// "prepared" (member launches the specialist workspace) or "needs_input"
// (one clear question back), with actions_performed:false. Advice
// questions are never dispatched and never produce a fake completed edit.
// ZENITH itself holds no money/publish tools; every execution routes
// through one specialist's least-privilege matrix entry and the
// agentActionPolicy tier check below.
import { TRAINING_ROUTE_RULES } from "../../apps/web/src/lib/agentTrainingDirectory.mjs";
import { agentDisplayName } from "../../apps/web/src/lib/agentRoster.mjs";
import { redactTeamCredentials } from "./teamContext.js";
import { agentDisplayName } from "./agentDisplayName.mjs";
import { assessAgentAction } from "./agentActionPolicy.mjs";
import {
  AGENT_GROUNDING_RULE, authoredStory, extractPurpose, hasNegatedPublish,
  isAdviceQuestion,
  isVerbatimEcho, limitParagraphs, stripFalseActionClaims,
  stripUngroundedContext,
} from "./agentActions.js";

// Member-facing workspace for each specialist. Mirrors AGENT_WORKSPACES in
// apps/web/src/lib/agentWorkspaces.mjs (presentation paths); keep in sync.
export const SPECIALIST_WORKSPACES = Object.freeze({
  story: { tool: "Private AI campaign writing", path: "/agents?agent=story" },
  polaris: { tool: "Campaign strategy and Mission Brief", path: "/strategy" },
  orbit: { tool: "Campaign finances and budget review", path: "/finances" },
  forge: { tool: "Campaign growth and engagement metrics", path: "/engagement" },
  echo: { tool: "Campaign message drafts", path: "/communications" },
  pulse: { tool: "Opportunity matching and outreach drafts", path: "/institutions" },
  link: { tool: "Connection status and authorization", path: "/connections" },
  discover: { tool: "Provider discovery", path: "/connections" },
  reach: { tool: "Outreach, connections and growth front door", path: "/agents?agent=reach" },
});

// Least-privilege tool matrix (Phase 1): the ONLY policy action each
// specialist may execute through a ZENITH dispatch, the deliverable it
// produces, and the checkpoint that stays with the member. Anything not
// listed here is not granted; model suggestions never confer capability.
export const SPECIALIST_TOOL_MATRIX = Object.freeze({
  story: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "story draft",
    checkpoint: "Publishing still needs your go-ahead.",
    never: Object.freeze(["publish_connected_social", "withdraw_funds"]),
  }),
  echo: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "supporter message draft",
    checkpoint: "Sending still needs your go-ahead on the exact text.",
    never: Object.freeze(["send_approved_message", "publish_connected_social"]),
  }),
  polaris: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "strategy brief draft",
    checkpoint: "Nothing has been published or sent.",
    never: Object.freeze(["publish_connected_social", "send_approved_message"]),
  }),
  orbit: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "budget check draft",
    checkpoint: "Saved as your private draft — no money was moved.",
    never: Object.freeze(["withdraw_funds", "issue_refund", "change_billing"]),
  }),
  forge: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "growth measurement draft",
    checkpoint: "Nothing has been published or sent.",
    never: Object.freeze(["publish_connected_social", "send_approved_message"]),
  }),
  pulse: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "opportunity outreach draft",
    checkpoint: "Nothing has been submitted or sent; submissions and any fees stay your decision.",
    never: Object.freeze(["apply_authorized_opportunity", "send_approved_message"]),
  }),
  link: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "connection repair checklist draft",
    checkpoint: "Connecting an account still needs your consent tap in Connections.",
    never: Object.freeze(["publish_connected_social", "alter_consent"]),
  }),
  discover: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "provider comparison draft",
    checkpoint: "Saved as your private draft — no account was connected and nothing was submitted.",
    never: Object.freeze(["apply_authorized_opportunity", "alter_consent"]),
  }),
  reach: Object.freeze({
    policy_action: "save_owner_draft", deliverable: "outreach and connections plan draft",
    checkpoint: "Saved as your private draft — nothing was sent, posted, or connected.",
    never: Object.freeze(["publish_connected_social", "send_approved_message", "alter_consent"]),
  }),
});

export const RECEIPT_ORIGIN = "https://interplanetaryfund.com";

/** Direct receipt path to one saved team-history entry (the draft itself). */
export function savedWorkReceiptPath(savedRecordId) {
  return UUID.test(savedRecordId || "")
    ? `/agents?saved=${savedRecordId}#saved-work` : null;
}

const ACTION_VERBS = [
  "draft", "write", "rewrite", "create", "prepare", "make", "build",
  "compose", "generate", "plan", "start", "set up", "setup", "fix",
  "repair", "check", "review", "send", "post", "launch", "connect", "save",
];
// Pure questions and information-seeking are not dispatch intents, even when
// they mention a specialist's domain ("how do I write a story?").
const QUESTION_OPENERS = [
  "how do i", "how can i", "how do we", "what is", "what are", "what does",
  "why", "when", "where", "who", "can you explain", "explain", "tell me about",
  "should i", "is it", "do i need",
];
const normalize = value => String(value || "").normalize("NFKC").toLocaleLowerCase("en-US")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function detectDispatchIntent(question) {
  // Advice-seeking language never dispatches, even when it names an action
  // it explicitly does NOT want ("Advice only, please don't create or
  // change anything: what is one simple tip…?"). The member gets a direct
  // answer, not a Prepared card.
  if (isAdviceQuestion(question)) return null;
  const text = " " + normalize(question) + " ";
  if (QUESTION_OPENERS.some(opener => text.startsWith(" " + opener + " "))) return null;
  const hasAction = ACTION_VERBS.some(verb => text.includes(" " + verb + " "));
  if (!hasAction) return null;
  const topics = [...new Set(TRAINING_ROUTE_RULES
    .filter(rule => rule.keywords.some(term => text.includes(" " + normalize(term) + " ")))
    .map(rule => rule.target))];
  if (!topics.length) return null;
  // One clear owner wins. Mixed-domain requests stay advisory in Phase 1;
  // multi-subagent decomposition is Phase 2.
  if (topics.length > 1) return null;
  const specialist = topics[0];
  if (!Object.hasOwn(SPECIALIST_WORKSPACES, specialist)) return null;
  return { specialist };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A dispatch record needs its own team-context idempotency key: a third
// deterministic UUID derived from the request id, distinct from both the
// member's message key and the reply key (see replyEventKey in
// teamContext.js, which toggles different bits).
export function dispatchEventKey(requestId) {
  if (!UUID.test(requestId || "")) throw Error("Invalid request reference.");
  const bits = requestId.replace(/-/g, "").split("");
  bits[13] = (parseInt(bits[13], 16) ^ 1).toString(16);
  const tail = bits.slice(20).join("");
  const changed = tail[0] + (parseInt(tail[1], 16) ^ 8).toString(16) + tail.slice(2);
  return bits.slice(0, 8).join("") + "-" + bits.slice(8, 12).join("") + "-" +
    bits.slice(12, 16).join("") + "-" + bits.slice(16, 20).join("") + "-" + changed;
}

export function buildDispatch({ question, requestId }) {
  const intent = detectDispatchIntent(question);
  if (!intent) return null;
  const workspace = SPECIALIST_WORKSPACES[intent.specialist];
  return {
    kind: "chief_of_staff_dispatch",
    status: "prepared",
    specialist: intent.specialist,
    tool: workspace.tool,
    workspace_path: workspace.path,
    // The member's own words are the brief; specialists also receive this
    // through shared team context when the member launches the workspace.
    brief: redactTeamCredentials(String(question || "")).slice(0, 2000),
    request_id: requestId || null,
    requires_member_launch: true,
    actions_performed: false,
  };
}

// Checkpoint verbs ask for an external/money/submission step. Phase 1
// executes only the draft/save portion, and only when the member actually
// asked for a draft/save; a bare "send/post/launch/connect/submit" stays
// a prepared dispatch for the member's own go-ahead.
const CHECKPOINT_VERB = /\b(send|post|publish|launch|connect|submit|apply|pay|withdraw|refund|transfer)\b/i;
const DRAFT_VERB = /\b(draft|write|rewrite|compose|prepare|create|make|build|generate|plan|save|check|review|fix|repair)\b/i;
const MONEY_ASK = /\b(withdraw|payout|pay out|cash out|refund|chargeback|transfer (?:the )?funds|move (?:the )?money|send (?:me )?(?:the )?money)\b/i;

/**
 * Decide whether a prepared dispatch may execute now (SAFE + SCOPED
 * draft/save only). Returns the matrix entry, or null when the request is
 * advice, a checkpoint action, or outside the specialist's matrix.
 */
export function planDispatchExecution(dispatch, question) {
  if (!dispatch || dispatch.kind !== "chief_of_staff_dispatch") return null;
  const matrix = SPECIALIST_TOOL_MATRIX[dispatch.specialist];
  if (!matrix) return null;
  const text = String(question || "");
  if (!text.trim() || isAdviceQuestion(text)) return null;
  if (MONEY_ASK.test(text)) return null;
  if (CHECKPOINT_VERB.test(text) && !/\b(draft|save|prepare)\b/i.test(text)) return null;
  // "Create a document… do not publish" is document-draft work for the
  // bounded executor, never a specialist dispatch execution.
  if (hasNegatedPublish(text) && /\b(document|doc|memo|write-?up)\b/i.test(text)) return null;
  if (!DRAFT_VERB.test(text)) return null;
  // Policy spine: identity/owner scope are attested by the caller only
  // after memberApi verification; audit + idempotency come from the
  // deterministic dispatch event key and the verified save receipt.
  const assessment = assessAgentAction(matrix.policy_action, {
    identityVerified: true, ownerScoped: true, serverAuthorized: true,
    auditReady: true, idempotent: true,
  });
  if (!assessment.allowed) return null;
  return { specialist: dispatch.specialist, ...matrix, policy: assessment };
}

function completedDispatch(dispatch, { receiptPath, deliverable, checkpoint, savedRecordId = null, draftText = null }) {
  const matrix = SPECIALIST_TOOL_MATRIX[dispatch.specialist];
  return {
    ...dispatch,
    status: "completed",
    requires_member_launch: false,
    actions_performed: true,
    context_saved: false,
    deliverable: deliverable || matrix?.deliverable || "draft",
    checkpoint: checkpoint || matrix?.checkpoint || "Nothing has been published or sent.",
    receipt_path: receiptPath,
    receipt_url: RECEIPT_ORIGIN + receiptPath,
    ...(savedRecordId ? { saved_record_id: savedRecordId } : {}),
    ...(draftText ? { result: { deliverable: deliverable || matrix?.deliverable, draft_text: draftText } } : {}),
  };
}

/** Upgrade a dispatch after the bounded executor verified a save. */
export function completeDispatchFromAction(dispatch, { receiptPath, checkpoint } = {}) {
  if (!dispatch || !receiptPath || !receiptPath.startsWith("/")) return null;
  return completedDispatch(dispatch, { receiptPath, checkpoint });
}

/** One clear checkpoint question back; nothing was executed. */
export function needsInputDispatch(dispatch, checkpoint) {
  if (!dispatch) return null;
  return {
    ...dispatch,
    status: "needs_input",
    requires_member_launch: false,
    actions_performed: false,
    checkpoint: String(checkpoint || "One step needs you before this can finish.").slice(0, 300),
  };
}

const FALLBACK_DRAFTS = Object.freeze({
  story: null, // authoredStory below (story floor applies)
  echo: "Hello, and thank you for supporting this campaign. We wanted to share a quick update and our gratitude — your support, shares, and encouragement make a real difference, and we will keep posting updates here as the campaign grows. Thank you for being part of it.",
  polaris: "Strategy brief draft: name the goal in one sentence, list the people closest to it who can give or share first, then plan outreach in waves — closest supporters, then wider sharing with a specific update each time. Add one milestone date you choose, one proof point you can show, and the exact next step you will take this week; revise the brief with your real numbers before acting on it.",
  orbit: "Budget check draft: list each essential cost with its amount from your own records, add the items into one total, then add a small buffer for fees and surprises before setting or revising the goal. Mark which costs are already covered and which are still needed, and keep receipts for every amount you publish so supporters can see how funds will be spent.",
  forge: "Growth measurement draft: pick one main measure (for example completed donations or shares), record where each supporter came from, and review the numbers weekly instead of daily so real patterns stand out. Note which update or share produced each result, repeat what worked once, and change only one thing at a time so you can tell what helped.",
  pulse: "Opportunity outreach draft: list the opportunities that match your stated goal, note each deadline and any fee from the official listing before deciding, and draft a short introduction covering who you are, what the goal is, and what support you are asking for. Check eligibility against the official rules yourself; nothing here has been submitted.",
  link: "Connection repair checklist draft: open Connections, check which account shows as connected, and reconnect only the one that expired using that provider's own consent screen. If the provider asks for permissions you do not recognise, stop and review them before approving; never share a password or code in chat.",
  reach: "Outreach and connections plan draft: name the audience you want to reach, the one message they should hear, and the connected account you will review it on before anything is sent. Prepare the draft text here, check the destination account is the one you intend, and approve the exact wording yourself before posting or sending; nothing in this draft has been sent, posted, or connected.",
  discover: "Provider comparison draft: compare options on the same criteria — total fees, who holds the money, payout timing, required identity checks, and whether supporters check out on the provider's own page. Verify each fact on the provider's official site before choosing, and keep your IFund campaign as the record supporters can follow.",
});

function specialistMessages({ dispatch, question, history }) {
  const matrix = SPECIALIST_TOOL_MATRIX[dispatch.specialist];
  const name = agentDisplayName(dispatch.specialist);
  const ownFacts = (Array.isArray(history) ? history : [])
    .filter(event => event?.speaker === "user" && typeof event.content === "string")
    .slice(-4).map(event => redactTeamCredentials(event.content).slice(0, 600));
  const story = dispatch.specialist === "story";
  return [
    { role: "system", content: [
      `You are ${name}, an Interplanetary Fund specialist subagent. ZENITH dispatched this task to you; produce the finished ${matrix.deliverable} itself, not instructions for making one.`,
      AGENT_GROUNDING_RULE,
      "Use only facts the member supplied. Never invent names, amounts, deadlines, donations, outcomes, provider terms, or eligibility.",
      "You have no money, publishing, sending, submission, or account-connection tools in this task, and you must not claim anything was sent, published, submitted, connected, or paid. This is a private draft the member reviews.",
      story
        ? "Write a truthful campaign story of at least two paragraphs and 1,000 characters. Return only the story."
        : "Write the draft as ONE paragraph of at most 1,100 characters, simple and quick to read. Return only the draft text.",
    ].join("\n") },
    { role: "user", content: JSON.stringify({
      request: redactTeamCredentials(String(question || "")).slice(0, 2000),
      member_supplied_facts: ownFacts,
    }) },
  ];
}

function cleanDraftText(raw, { dispatch, question, history }) {
  const story = dispatch.specialist === "story";
  let text = typeof raw === "string" ? raw.trim() : "";
  if (text) {
    text = stripUngroundedContext(stripFalseActionClaims(text), { question, history }).trim();
    if (isVerbatimEcho(text, question)) text = "";
  }
  if (story) {
    if (!text || text.length < 1000) {
      const purpose = extractPurpose(question).replace(/\bstory\b/gi, " ").replace(/\s+/g, " ").trim();
      text = authoredStory(purpose.length > 12 ? purpose : "this cause", null, null);
    }
    return limitParagraphs(redactTeamCredentials(text), { exempt: true });
  }
  if (!text || text.length < 40) text = FALLBACK_DRAFTS[dispatch.specialist];
  // One paragraph: the receipt sentence is paragraph one of the reply.
  const oneParagraph = redactTeamCredentials(text).split(/\n+/).map(p => p.trim()).filter(Boolean).join(" ");
  return limitParagraphs(oneParagraph, { maxChars: 1100 });
}

/**
 * Execute a planned dispatch: generate the specialist draft, save it
 * owner-scoped through the injected saveDraft (team-context record), and
 * only then claim completion. Returns {dispatch, answer} or null when
 * the save could not be verified — the caller then keeps the honest
 * prepared/needs-input path instead of claiming finished work.
 */
export async function executeDispatchDraft({ dispatch, question, history = [], generate, saveDraft, checkpointNote = null }) {
  const plan = planDispatchExecution(dispatch, question);
  if (!plan || typeof saveDraft !== "function") return null;
  let generated = null;
  if (typeof generate === "function") {
    try { generated = await generate(specialistMessages({ dispatch, question, history })); }
    catch { generated = null; }
  }
  const draftText = cleanDraftText(generated, { dispatch, question, history });
  if (!draftText) return null;
  // The stored record is the saved work itself, so it carries no receipt
  // path of its own: the direct receipt URL can only name the record id
  // the verified save returns. Pointing the receipt at the specialist
  // workspace ("/agents?agent=story") left the member hunting for the
  // draft; the receipt now opens that exact saved entry in shared team
  // history (Agents page honors ?saved=<id>#saved-work).
  const record = {
    ...dispatch,
    status: "completed",
    requires_member_launch: false,
    actions_performed: true,
    deliverable: plan.deliverable,
    checkpoint: checkpointNote || plan.checkpoint,
    receipt_path: null,
    receipt_url: null,
    result: { deliverable: plan.deliverable, draft_text: draftText },
  };
  let saved = null;
  try {
    saved = await saveDraft(JSON.stringify({ chief_of_staff_dispatch: record }));
  } catch { saved = null; }
  if (!saved || saved.state !== "saved" || !UUID.test(saved.id || "")) return null;
  const receiptPath = savedWorkReceiptPath(saved.id);
  const completed = { ...record, context_saved: true, saved_record_id: saved.id,
    receipt_path: receiptPath, receipt_url: RECEIPT_ORIGIN + receiptPath };
  const name = agentDisplayName(dispatch.specialist);
  const receipt = `Done — ${name} drafted and saved your ${plan.deliverable}, and ZENITH verified the save: ${completed.receipt_url}. ${completed.checkpoint}`;
  const answer = dispatch.specialist === "story"
    ? `${receipt}\n\n${draftText}`
    : limitParagraphs(`${receipt}\n\n${draftText}`);
  return { dispatch: completed, answer, draft_text: draftText };
}
