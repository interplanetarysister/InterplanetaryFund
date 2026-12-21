// Canonical member-facing chat roster (owner directive 2026-12-12: every
// agent listed in the site chat must actually respond live, or be clearly
// marked unavailable). Every id here is accepted directly by
// POST /api/agents/team/question; no listed agent is silently remapped to
// another identity in the chat surfaces. Backend specialists behind the
// REACH front desk (ECHO, PULSE, LINK, FORGE) and DISCOVER remain directly
// selectable as themselves, in addition to being reachable through REACH.
export const CHAT_AGENT_IDS = Object.freeze([
  "nexus", "reach", "story", "polaris", "orbit",
  "echo", "pulse", "forge", "link", "discover",
]);

export const isChatAgentId = id =>
  typeof id === "string" && CHAT_AGENT_IDS.includes(id);

// Display names by internal id. The chief of staff's internal id stays
// "nexus" (data, routes, credentials); the member-facing name is ZENITH
// (owner rename 2026-12-20). Never derive a display name by uppercasing
// an id — use agentDisplayName so renames hold everywhere.
export const AGENT_DISPLAY_NAMES = Object.freeze({
  nexus: "ZENITH", reach: "REACH", story: "STORY", polaris: "POLARIS",
  orbit: "ORBIT", echo: "ECHO", pulse: "PULSE", forge: "FORGE",
  link: "LINK", discover: "DISCOVER",
});

export const agentDisplayName = id =>
  (typeof id === "string" && AGENT_DISPLAY_NAMES[id]) ||
  (typeof id === "string" && id ? id.toUpperCase() : "Agent");

// Parse GET /api/agents/team/status into an honest live/unavailable state.
// "live" only when the service reports itself configured AND (when it
// names its agents) names this agent. A failed check is "unknown", never
// presented as live; a configured:false service is "unavailable".
export function agentLiveState(status, agentId = null) {
  if (!status || typeof status !== "object") return "unknown";
  if (status.configured !== true) return "unavailable";
  if (Array.isArray(status.agents) && agentId &&
      !status.agents.includes(agentId)) return "unavailable";
  return "live";
}

export async function fetchAgentServiceStatus(fetcher = fetch, signal) {
  try {
    const response = await fetcher("/api/agents/team/status",
      { cache: "no-store", signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || typeof data.configured !== "boolean")
      return null;
    return data;
  } catch {
    return null;
  }
}

export const AGENT_LIVE_LABELS = Object.freeze({
  live: "Live — connected to the agent service",
  unavailable: "Unavailable — the agent service is not connected right now",
  unknown: "Connection could not be verified",
});
