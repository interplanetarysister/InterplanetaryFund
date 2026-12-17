// Shared read-boundary validation for the owner-scoped content inventory.
export const CONTENT_STATUSES = Object.freeze(["draft", "approved", "scheduled", "posted", "failed", "archived"]);

export function safePublicationUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function dateOrNull(value) {
  return typeof value === "string" && value.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
}

export function validatedContentItems(items, limit = 100) {
  if (!Array.isArray(items) || items.length > limit) return null;
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item || typeof item.id !== "string" || !item.id || item.id.length > 256 ||
        seen.has(item.id) || typeof item.kind !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(item.kind) ||
        !CONTENT_STATUSES.includes(item.status) || typeof item.title !== "string" ||
        !item.title.trim() || Array.from(item.title).length > 300 ||
        (item.provider != null && (typeof item.provider !== "string" || item.provider.length > 64))) return null;
    seen.add(item.id);
    const posted = item.status === "posted";
    const scheduled = item.status === "scheduled";
    const externalUrl = posted ? safePublicationUrl(item.external_url) : null;
    const postedAt = posted ? dateOrNull(item.posted_at) : null;
    const scheduledAt = scheduled ? dateOrNull(item.scheduled_at) : null;
    if ((posted && (!externalUrl || !postedAt)) || (scheduled && !scheduledAt)) return null;
    // Only project the documented fields. Non-posted rows must never expose
    // draft-provided URLs or publication timestamps.
    result.push({
      id: item.id, kind: item.kind, status: item.status, title: item.title,
      ...(item.provider ? { provider: item.provider } : {}),
      ...(externalUrl ? { external_url: externalUrl, posted_at: postedAt } : {}),
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
      ...(posted && safePublicationUrl(item.receipt_url) ? { receipt_url: safePublicationUrl(item.receipt_url) } : {}),
    });
  }
  return result;
}
