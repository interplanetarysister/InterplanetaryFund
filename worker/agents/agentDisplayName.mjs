// Display names by internal agent id. The chief of staff's internal id
// stays "nexus" (data, routes, credentials); the member-facing name is
// ZENITH (owner rename 2026-12-20). Never derive a display name by
// uppercasing an id — use agentDisplayName so renames hold everywhere.
export const AGENT_DISPLAY_NAMES = Object.freeze({
  nexus: "ZENITH", reach: "REACH", story: "STORY", polaris: "POLARIS",
  orbit: "ORBIT", echo: "ECHO", pulse: "PULSE", forge: "FORGE",
  link: "LINK", discover: "DISCOVER",
});

export const agentDisplayName = id =>
  (typeof id === "string" && AGENT_DISPLAY_NAMES[id]) ||
  (typeof id === "string" && id ? id.toUpperCase() : "Agent");
