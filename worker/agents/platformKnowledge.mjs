// Platform feature/action knowledge registry for agent chats
// (owner directive 2026-12-20): agents must always know every platform
// feature and action, current at request time, and reason from variable
// sources (queues, the member's own library/campaigns) instead of asking
// the member overly specific questions.
//
// Auto-updated by construction: entries are derived at module load from
// the live catalogs the platform itself ships (agent workspaces, MCP tool
// catalog, connection catalog), so a deploy that changes those catalogs
// changes this registry in the same release — no hand-maintained copy can
// go stale. Curated core features name the real route/action; the
// registry version is a hash of the derived entries, exposed on the team
// status endpoint so staleness is observable, never assumed.
import { AGENT_WORKSPACES } from "../../apps/web/src/lib/agentWorkspaces.mjs";
import { catalogCounts } from "../tools/mcpCatalog.js";
import { helpArticles } from "../../apps/web/src/lib/helpArticles.js";
import { AGENT_ACTION_KINDS } from "./agentActions.js";
import { agentDisplayName } from "./agentDisplayName.mjs";

export const REASONING_FIRST_RULE =
  "Reason first, ask last: use the platform knowledge and this member's own live context (their campaigns, queues, library, connections) supplied in this request to infer sensible specifics yourself — subject, format, length, style, destination — and state the assumptions you chose in one short clause. Never ask the member to specify details you can derive from their context or platform defaults (exact dimensions, durations, file names, queue mechanics, which library item). Ask at most one question, only when a genuinely member-only fact is missing (their goal, consent, money, publishing go-ahead), and still deliver everything you can without it. Variable platform state (queue position, job state, library contents) comes from the supplied live context, never from the member and never invented: if a source is marked unavailable, say so in one sentence and proceed with the rest.";

const CORE_FEATURES = [
  { id: "media-studio", name: "Media Studio unified editor", route: "/media-studio",
    actions: ["generate image", "edit image", "generate video", "storyboard scenes", "audio/voiceover", "save draft", "post/publish"],
    detail: "Image, video, audio, storyboard and publishing tools in one project workspace. Internal panel scrolling may still be necessary. Saved images can be selected as frames or storyboard references; renderer support varies; optional Gemini text help uses the member’s free key when configured, and completion requires a verified receipt." },
  { id: "video-concierge", name: "Video concierge (Prepared for you)", route: "/media-studio",
    actions: ["queue video", "check queue position", "receive finished video in personal library"],
    detail: "Concierge is a queue, not a promise of an immediate render. The operator can claim and deliver a rendered item to the owner's library; only an actual completed job with a media receipt is delivery." },
  { id: "video-self-hosted", name: "IFund-approved generator on user's host", route: "/media-studio",
    actions: ["connect approved generator", "test connection", "generate detailed video faster on own GPU"],
    detail: "Optional ComfyUI / polling Connector / custom renderer powered by the member's equipment. Direct servers need a public HTTPS address, optionally a server key entered only in secure settings, never chat. End-frame and storyboard support depends on the renderer. No packaged Android/desktop or on-device inference is verified." },
  { id: "personal-library", name: "Personal media library", route: "/media-studio",
    actions: ["browse own media", "pick start/end frame", "provenance badges", "delete own media", "post own media"],
    detail: "Each member navigates ONLY their own library — never every video IFund creates. Use saved provenance when available; legacy-unknown and uploads must never be represented as IFund-generated." },
  { id: "campaigns", name: "Campaigns", route: "/my-campaigns",
    actions: ["create draft", "edit title/summary/story/goal", "analysis + apply recommendation", "publish with go-ahead", "share to social"],
    detail: "Guests browse; creating needs an account. Fees: Free 7%, Premium 3%, Unlimited 1% at withdrawal; $10 withdrawal minimum; optional donor fee cover 2.89%+$0.29; optional 10% platform support unchecked. Never claim fundraising is entirely free." },
  { id: "agents", name: "Agent team (ZENITH front door)", route: "/agents",
    actions: ["chat", "implement edits on own campaigns/content", "grounded analysis", "refine goal knowledge (subscriber)"],
    detail: "Single ZENITH chat, specialists behind it; one AI permission covers the team. Money, publishing, sending and connections stop for the member's go-ahead. Replies max 2 paragraphs (story exempt)." },
  { id: "connections", name: "Platform connections", route: "/connections",
    actions: ["connect OAuth providers", "check connection", "save public page links"],
    detail: "Connected providers verified live per member; GitHub/LinkedIn/Discord may need secret re-paste by the owner. Agents read the member's own connection state, never another member's." },
  { id: "donation-page", name: "Donation page generation", route: "/donation-page",
    actions: ["generate from text", "import from own other page URL", "edit draft", "save private draft"],
    detail: "Text or imported public metadata only, provenance labelled, private editable draft first; publishing is the owner's explicit step. Generated content posts link to the owner's donation page (newest active campaign, else draft); feed campaign cards and Shorts carry a Donate action." },
  { id: "social-posting", name: "Social feed + posting", route: "/social",
    actions: ["post with attached media/caption", "publications", "share campaign"],
    detail: "A Social post may attach a verified owner media item after explicit confirmation. Other destination links open composers, not confirmed deliveries. External publishing always requires the member’s authorization checkpoint." },
  { id: "mail-inbox", name: "IFund mail + notifications", route: "/mail",
    actions: ["read internal mail", "outbox", "notifications with proof/repair links"],
    detail: "Internal mail is the system of record; external email is transport only. Outbound dispatcher may be disarmed — never claim an external email sent without proof." },
  { id: "subscriptions", name: "Plans", route: "/subscriptions",
    actions: ["Free $0", "Premium $4.99/mo", "Unlimited $9.99/mo", "$1 email add-on"],
    detail: "Free: 7% fee, 15 AI/week. Premium: 3%, 50 AI/mo, 14-day trial. Unlimited: 1%, unlimited AI (200/day fair use), inbox included. Planets $1 lifetime points/status only, never cash." },
  { id: "admin-user-data", name: "Admin user-data access", route: "/api/admin/user-data",
    actions: ["explicitly select one user", "audit-logged view of that user's unpublished info"],
    detail: "Admin sees a user's unpublished info ONLY after explicitly selecting that user with a reason; every selection is audit-logged. No ambient cross-user browsing in agent chat or library." },
];

function derivedEntries() {
  const workspaces = AGENT_WORKSPACES.map((w) => ({
    id: "workspace-" + w.identity, name: agentDisplayName(w.identity) + " workspace",
    route: w.path, actions: [w.tool], detail: w.evidence,
  }));
  const counts = catalogCounts();
  const mcp = [{
    id: "mcp-tools", name: "Agent MCP tool catalog", route: "/agents",
    actions: ["invoke adopted tools", "manage tool permissions"],
    detail: `Live catalog: ${counts.total} tools across ${Object.keys(counts.byProvider).length} providers (derived at request time from the shipped catalog). Reads execute, writes queue for authorization; permissions default off.`,
  }];
  const help = helpArticles.map((a) => ({
    id: "help-" + a.slug, name: a.question, route: "/help/" + a.slug,
    actions: [a.category], detail: (a.description + " Keywords: " + a.keywords).slice(0, 300),
  }));
  const actions = [{
    id: "chat-actions", name: "Actions agent chat can perform for the member", route: "/agents",
    actions: [...AGENT_ACTION_KINDS],
    detail: "Executor kinds derived from the shipped executor; money/publish/send stop for go-ahead. Media commands require exact owner-scoped IDs, and deleting a clip requires explicit confirmation. Examples: list my media; list my clips; rename clip ID to \"Name\"; attach clip ID to video ID; show video job ID.",
  }];
  return [...CORE_FEATURES, ...workspaces, ...mcp, ...actions, ...help];
}

export const PLATFORM_FEATURES = Object.freeze(derivedEntries());

// Synchronous FNV-1a hash: registry identity changes whenever any derived
// entry changes, i.e. whenever the shipped catalogs/features change.
export function platformKnowledgeVersion(features = PLATFORM_FEATURES) {
  let hash = 0x811c9dc5;
  const text = JSON.stringify(features);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return "pk-" + hash.toString(16).padStart(8, "0") + "-" + features.length;
}

const words = (s) => new Set(String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));

/** Relevance-ranked brief: the features this request touches, plus core. */
export function platformKnowledgeBrief(question, { limit = 6 } = {}) {
  const q = words(question);
  const scored = PLATFORM_FEATURES.map((f) => {
    const hay = words(f.name + " " + f.actions.join(" ") + " " + f.detail);
    let score = 0;
    for (const w of q) if (hay.has(w)) score++;
    return { f, score };
  }).sort((a, b) => b.score - a.score);
  const picked = scored.filter((s) => s.score > 0).slice(0, limit).map((s) => s.f);
  const core = PLATFORM_FEATURES.slice(0, 4).filter((f) => !picked.includes(f));
  return {
    version: platformKnowledgeVersion(),
    total_features: PLATFORM_FEATURES.length,
    features: [...picked, ...core].slice(0, limit + 2).map((f) => ({
      name: f.name, route: f.route, actions: f.actions, detail: f.detail,
    })),
  };
}
