// Browser-safe input contract for the verified public publication RPC.
// The original Base44 entity IDs are text (typically 24 characters), not UUIDs.
export const EDITORIAL_REF = /^[A-Za-z0-9_-]{1,128}$/;
export function validEditorialRef(value) {
  return typeof value === "string" && EDITORIAL_REF.test(value);
}
export function limitEditorialResults(value) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.min(100, Math.max(1, Math.floor(count))) : 100;
}
export function verifiedPublishedEntries(rows) {
  if (!Array.isArray(rows) || rows.length > 100) throw new Error("Invalid public story response.");
  return rows.filter(row => row && validEditorialRef(row.id) &&
    row.status === "published" && row.blog?.status === "active" &&
    typeof row.title === "string" && typeof row.body === "string");
}
export function verifiedPublications(rows) {
  if (!Array.isArray(rows) || rows.length > 100) throw new Error("Invalid publication response.");
  return rows.filter(row => row && validEditorialRef(row.id) &&
    row.status === "published" && row.final_approved === true);
}

// Cover media for official publications (Orbital Dispatch daily): an https
// image or video URL, never credential-bearing. Returns {url, kind} or null.
const COVER_VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;
export function approvedCoverMedia(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return { url: url.href, kind: COVER_VIDEO_EXT.test(url.pathname) ? "video" : "image" };
  } catch { return null; }
}

// Older publication bodies carried the cover as a leading link line; once the
// cover renders inline, drop that duplicate line (only when it names the
// exact cover URL, so real body text is never removed).
export function publicationBodyWithoutCoverLine(body, coverUrl) {
  if (typeof body !== "string" || !coverUrl) return body;
  const lines = body.split("\n");
  const first = lines.findIndex(line => line.trim());
  if (first >= 0 && lines[first].includes(coverUrl) && lines[first].trim().length <= coverUrl.length + 80) {
    lines.splice(first, 1);
    return lines.join("\n").replace(/^\s*\n/, "");
  }
  return body;
}
