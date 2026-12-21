// Display names by internal agent id. The chief of staff's internal id
// stay unchanged (data, routes, credentials); member-facing names were
// renamed 2026-12-20 (ZENITH/BEACON/SAGA/MERIDIAN/PERIGEE/RESONANCE/
// AURORA/CRUCIBLE/TETHER/ASTROLABE). Never derive a display name by
// uppercasing an id — use agentDisplayName so renames hold everywhere.
export const AGENT_DISPLAY_NAMES = Object.freeze({
  nexus: "ZENITH", reach: "BEACON", story: "SAGA", polaris: "MERIDIAN",
  orbit: "PERIGEE", echo: "RESONANCE", pulse: "AURORA", forge: "CRUCIBLE",
  link: "TETHER", discover: "ASTROLABE",
});

export const agentDisplayName = id =>
  (typeof id === "string" && AGENT_DISPLAY_NAMES[id]) ||
  (typeof id === "string" && id ? id.toUpperCase() : "Agent");
