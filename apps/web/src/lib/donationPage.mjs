// Donation-page generation + generated-content donation linking.
// Pure helpers: no fabricated facts — text drafts reuse only what the
// user wrote; URL imports reuse only public page metadata, labelled
// with provenance, and stay private drafts until the owner publishes.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);

export function extractGoal(text) {
  const m = String(text || "").match(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/);
  if (!m) return "";
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n >= 1 && n <= 1_000_000 ? String(Math.round(n)) : "";
}

/** Text input -> editable donation-page draft fields (user's words only). */
export function draftFromText(text) {
  const raw = String(text || "").trim().slice(0, 8000);
  if (raw.length < 20) return null;
  const firstSentence = raw.split(/(?<=[.!?])\s|\n/)[0].trim();
  const title = clean(firstSentence.replace(/^(please\s+)?(help|support)\s+(me\s+)?/i, ""), 90)
    .replace(/[.!?]+$/, "") || "My fundraiser";
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    summary: clean(raw, 240),
    story: raw.slice(0, 6000),
    goal_amount: extractGoal(raw),
    category: "other",
    cover_image_url: "",
    source: "text",
    provenance: "Written by you on IFund. Review every word before publishing.",
  };
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal)$/i;
const PRIVATE_IP = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?|\[?fe80:|\[?fc|\[?fd)/i;

/** Only public https pages may be imported (SSRF guard, shared client/server). */
export function validateImportUrl(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (PRIVATE_HOST.test(url.hostname) || PRIVATE_IP.test(url.hostname)) return null;
  if (!url.hostname.includes(".")) return null;
  url.hash = "";
  return url.href;
}

function metaContent(html, keys) {
  for (const key of keys) {
    const re = new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']` +
      `|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i");
    const m = html.match(re);
    const value = m && (m[1] || m[2]);
    if (value) return decodeEntities(value);
  }
  return "";
}
function decodeEntities(s) {
  return String(s).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ");
}

/** Public page HTML -> draft fields with provenance. Facts only from meta. */
export function draftFromImportedPage(html, sourceUrl) {
  const page = String(html || "").slice(0, 400_000);
  const title = clean(metaContent(page, ["og:title", "twitter:title"]) ||
    decodeEntities((page.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || ""), 120);
  const description = clean(metaContent(page, ["og:description", "twitter:description", "description"]), 1000);
  const image = metaContent(page, ["og:image", "twitter:image"]);
  const cover = validateImportUrl(image) && /\.(jpe?g|png|webp)(\?|$)/i.test(image) ? image : "";
  if (!title && !description) return null;
  const host = (() => { try { return new URL(sourceUrl).hostname; } catch { return "your other page"; } })();
  return {
    title: title || "My fundraiser",
    summary: clean(description, 240),
    story: description,
    goal_amount: extractGoal(description),
    category: "other",
    cover_image_url: cover,
    source: "import",
    source_url: sourceUrl,
    provenance: `Imported from your page on ${host}. Only publish if this is your campaign or you have the owner's permission. Review and edit before publishing.`,
  };
}

export function donationPageUrl(origin, campaignId) {
  if (!UUID.test(campaignId || "")) return "";
  const base = String(origin || "https://interplanetaryfund.com").replace(/\/$/, "");
  return `${base}/campaign/${encodeURIComponent(campaignId)}`;
}

/** The user's donation page: newest active campaign, else newest draft. */
export function pickDonationCampaign(campaigns = []) {
  const rows = (Array.isArray(campaigns) ? campaigns : [])
    .filter(c => c && UUID.test(c.id || "") && ["active", "draft"].includes(c.status));
  return rows.find(c => c.status === "active") || rows[0] || null;
}

/** Append the donation link to a share/post caption exactly once. */
export function captionWithDonationLink(caption, url, title = "") {
  const text = String(caption || "").trim();
  if (!url || text.includes(url)) return text;
  const line = title ? `Support ${clean(title, 80)}: ${url}` : `Donate: ${url}`;
  return text ? `${text}\n\n${line}` : line;
}

/** Donate CTA for a feed entry: campaign entries donate to themselves. */
export function donationCtaForEntry(entry, origin) {
  if (!entry) return null;
  if (entry.type === "campaign-media") {
    const id = String(entry.id || "").replace(/^campaign-/, "");
    const url = donationPageUrl(origin, id);
    return url ? { href: `/campaign/${encodeURIComponent(id)}`, url, label: "Donate" } : null;
  }
  const match = String(entry.body || "").match(/\/campaign\/([0-9a-f-]{36})/i);
  if (match && UUID.test(match[1])) {
    return { href: `/campaign/${match[1]}`, url: donationPageUrl(origin, match[1]), label: "Donate" };
  }
  return null;
}
