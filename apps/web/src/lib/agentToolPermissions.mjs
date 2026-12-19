// Pure helpers for the Agent tool permissions panel (Manage Permissions →
// AI Assistance). The server catalog (/api/agents/tools/permissions) is the
// source of truth for which tools exist; this module only shapes it for
// display. Toggles default off; destructive tools always need exact
// approval; write tools queue for approval. Nothing here grants access.

export const EFFECT_WORDS = Object.freeze({
  read: "Read",
  write: "Write",
  destructive: "Delete or change",
});

export const EFFECT_NOTES = Object.freeze({
  read: "Your agents can look, not touch. Every use is logged.",
  write: "Changes wait for your approval first. Nothing is sent silently.",
  destructive: "Off unless you turn it on. Every use needs your exact approval.",
});

export function toolLabel(tool) {
  return String(tool || "").replace(/_/g, " ");
}

export function permissionKey(provider, tool) {
  return `${provider}:${tool}`;
}

export function permissionMap(permissions) {
  const map = new Map();
  for (const row of Array.isArray(permissions) ? permissions : []) {
    if (row?.provider && row?.tool_name)
      map.set(permissionKey(row.provider, row.tool_name), row);
  }
  return map;
}

export function groupToolsByEffect(tools) {
  const groups = { read: [], write: [], destructive: [] };
  for (const tool of Array.isArray(tools) ? tools : []) {
    if (groups[tool?.effect]) groups[tool.effect].push(tool);
  }
  return groups;
}

export function enabledCount(provider, permissions) {
  const map = permissionMap(permissions);
  return (provider?.tools || []).filter(
    (tool) => map.get(permissionKey(provider.id, tool.tool))?.enabled === true,
  ).length;
}
