// ifund_grounded_analysis — the agent tool behind chat "Analyze my
// situation" (owner directive 2026-12-17). Analysis must use real data
// and real research, never invented facts:
//
// - Real data: the member's OWN campaigns, read server-side with their
//   verified JWT (RLS authoritative, owner filter re-checked here).
//   Only bounded, non-sensitive fields become facts; story/summary
//   bodies never leave this module — only their lengths do.
// - Real research: excerpts fetched live from the existing allowlisted
//   professional sources (agentResearchTool.mjs). No user text or
//   private records are sent to those sources. A source that cannot be
//   retrieved is reported unavailable, never paraphrased from memory.
// - Citations: the model may cite only the URLs this tool returned.
//   validateAnalysisCitations() deterministically strips any other URL
//   from the answer, so an invented citation cannot reach the member.
import { researchPublicPractice, availableResearch } from "./agentResearchTool.mjs";
import { redactTeamCredentials } from "./teamContext.js";

export const GROUNDED_ANALYSIS_TOOL = Object.freeze({
  name: "ifund_grounded_analysis",
  version: "2026-12-17-v1",
  description:
    "Analyze the member's situation from their own verified IFund " +
    "campaign records plus live excerpts from allowlisted professional " +
    "fundraising sources. Returns facts and citable sources only; it " +
    "performs no action, publishes nothing, and moves no money.",
  input_schema: Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["question"],
    properties: Object.freeze({
      question: { type: "string", minLength: 1, maxLength: 2000 },
      campaign_id: { type: ["string", "null"], format: "uuid" },
    }),
  }),
  output_schema: Object.freeze({
    type: "object",
    properties: Object.freeze({
      tool: { type: "string" },
      state: { enum: ["ready", "no_campaigns", "data_unavailable"] },
      facts: { type: "object" },
      sources: { type: "array" },
      citations: { type: "array", items: { type: "string", format: "uri" } },
      actions_performed: { const: false },
    }),
  }),
});

// The member chat's Analyze button prefixes this exact sentence; plain
// "analyze my …" asks count too. Advice/draft requests do not.
const ANALYSIS_PREFIX = "Please analyze my situation";
export function detectAnalysisRequest(question) {
  if (typeof question !== "string") return false;
  const text = question.trim();
  if (text.startsWith(ANALYSIS_PREFIX)) return true;
  return /\banaly[sz]e\s+(my|the|this)\s+(situation|campaign|goal|fundrais\w*|progress|options|priorities)\b/i
    .test(text);
}

const clean = (value, max) =>
  typeof value === "string" ? redactTeamCredentials(value).replace(/\s+/g, " ").trim().slice(0, max) : null;

function shapeCampaign(row, ownerId) {
  if (!row || row.owner_id !== ownerId) return null;
  const goal = Number(row.goal_amount);
  return {
    title: clean(row.title, 160) || "Untitled campaign",
    category: clean(row.category, 80),
    status: clean(row.status, 40),
    goal_amount_usd: Number.isFinite(goal) && goal >= 0 ? goal : null,
    has_summary: typeof row.summary === "string" && row.summary.trim().length > 0,
    story_chars: typeof row.story === "string" ? row.story.trim().length : 0,
    created_at: clean(row.created_at, 40),
    updated_at: clean(row.updated_at, 40),
  };
}

export async function runGroundedAnalysis({ api, question, campaignId = null, fetcher = fetch } = {}) {
  if (!api?.user?.id || typeof api.rest !== "function")
    throw Error("Grounded analysis requires a verified member session.");
  if (typeof question !== "string" || !question.trim())
    throw Error("Grounded analysis requires a question.");

  let campaigns = null;
  try {
    const filter = campaignId ? "&id=eq." + encodeURIComponent(campaignId) : "";
    const rows = await api.rest("GET",
      "/rest/v1/ifund_campaigns?select=id,owner_id,title,summary,story,category,goal_amount,status,created_at,updated_at" +
      "&owner_id=eq." + api.user.id + filter +
      "&order=updated_at.desc&limit=10");
    if (Array.isArray(rows))
      campaigns = rows.map((row) => shapeCampaign(row, api.user.id)).filter(Boolean);
  } catch {
    campaigns = null; // reported as data_unavailable below, never invented
  }

  // Live research from the allowlisted sources available to NEXUS.
  // Failures degrade to "unavailable" per source; nothing is fabricated.
  const wanted = availableResearch("nexus").slice(0, 2);
  const sources = [];
  for (const source of wanted) {
    try {
      const result = await researchPublicPractice({
        agent: "nexus", sourceId: source.id, enabled: true, fetcher,
      });
      if (result?.state === "source_retrieved_requires_review" && result.excerpt)
        sources.push({ id: source.id, url: result.url, excerpt: result.excerpt.slice(0, 1600) });
    } catch { /* source unavailable this turn */ }
  }

  const state = campaigns === null ? "data_unavailable"
    : campaigns.length === 0 ? "no_campaigns" : "ready";
  return {
    tool: GROUNDED_ANALYSIS_TOOL.name,
    version: GROUNDED_ANALYSIS_TOOL.version,
    state,
    facts: {
      campaign_count: campaigns === null ? null : campaigns.length,
      campaigns: campaigns || [],
      scoped_to_campaign: Boolean(campaignId),
    },
    sources,
    citations: sources.map((source) => source.url),
    grounding: {
      member_records: campaigns === null ? "unavailable" : "verified_owner_records",
      research: sources.length ? "live_allowlisted_sources" : "unavailable",
      private_data_sent_to_sources: false,
    },
    actions_performed: false,
  };
}

/** Model instruction block: facts and sources are the only evidence. */
export function groundedAnalysisInstruction(result) {
  return {
    grounded_analysis_tool: {
      tool: result.tool,
      state: result.state,
      verified_member_facts: result.facts,
      research_sources: result.sources.map((source, index) => ({
        citation: "[" + (index + 1) + "]",
        url: source.url,
        excerpt: source.excerpt,
      })),
    },
    instruction:
      "This is an analysis request. Base every factual claim about the " +
      "member ONLY on verified_member_facts above; if campaign_count is " +
      "0 or null, say plainly that no verified campaign records were " +
      "available and analyze only what the member told you. Base every " +
      "best-practice claim ONLY on the research_sources excerpts and " +
      "cite them inline as [1], [2] matching the citation numbers; " +
      "never invent a source, URL, statistic, deadline, donation total " +
      "or outcome. If no research_sources are present, say research " +
      "was unavailable this time instead of citing from memory. Give " +
      "specific next steps, realistic risks, and how to measure " +
      "progress. Maximum 2 paragraphs.",
  };
}

/** Strip any URL the tool did not return — invented citations die here. */
export function validateAnalysisCitations(answer, result) {
  if (typeof answer !== "string") return answer;
  const allowed = new Set(result?.citations || []);
  return answer.replace(/https?:\/\/[^\s)\]]+/g, (url) => {
    const bare = url.replace(/[.,;:]+$/, "");
    return allowed.has(bare) ? url : "";
  }).replace(/[ \t]{2,}/g, " ").trim();
}

/** Public receipt for the chat UI (folded analysis section). */
export function analysisReceipt(result) {
  return {
    tool: result.tool,
    state: result.state,
    campaign_count: result.facts.campaign_count,
    sources: result.sources.map((source) => ({ id: source.id, url: source.url })),
    grounding: result.grounding,
  };
}
