// Donation-page generation + generated-content donation linking.
// Pure helpers: no fabricated facts — text drafts reuse only what the
// user wrote; URL imports reuse only public page metadata, labelled
// with provenance, and stay private drafts until the owner publishes.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);

export function extractGoal(text) {
  const raw = String(text || "").trim();
  if (/^[0-9][0-9,]*(?:\.[0-9]{1,2})?$/.test(raw)) {
    const bare = Number(raw.replace(/,/g, ""));
    return Number.isFinite(bare) && bare >= 1 && bare <= 1_000_000 ? String(Math.round(bare)) : "";
  }
  // Prefer an amount stated as the goal over any other dollar figure.
  const m = raw.match(/(?:goal(?:\s+of|\s+is|:)?|raise|raising|target(?:\s+of)?)\s*\$?\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i)
    || raw.match(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:goal|target)\b/i)
    || raw.match(/\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/);
  if (!m) return "";
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n >= 1 && n <= 1_000_000 ? String(Math.round(n)) : "";
}

// Classification only: infer the editable category from words the user or
// their page already supplied. Never invents facts about the cause.
const CATEGORY_KEYWORDS = [
  ["animals", /\b(animal|animals|pet|pets|dog|dogs|cat|cats|shelter|rescue|veterinary|vet bills?|wildlife|sanctuary)\b/i],
  ["medical", /\b(medical|surgery|hospital|cancer|treatment|therapy|diagnosis|illness|disease|healthcare|medicine|recovery from)\b/i],
  ["disaster_relief", /\b(disaster|hurricane|wildfire|flood|earthquake|tornado|evacuat\w*|relief fund)\b/i],
  ["memorial", /\b(memorial|funeral|burial|in memory|passed away|laid to rest)\b/i],
  ["education", /\b(school|student|students|tuition|classroom|education|scholarship|college|university|books for)\b/i],
  ["environment", /\b(environment|climate|conservation|forest|ocean|river cleanup|planting trees|habitat|planet)\b/i],
  ["business", /\b(business|startup|start-up|shop|store|restaurant|bakery|company|entrepreneur|small business|equipment for (my|our)|launch(ing)? (my|our) (business|shop|store|brand))\b/i],
  ["creative", /\b(film|album|book|art project|music|theatre|theater|creative|documentary|game development)\b/i],
  ["emergency", /\b(emergency|urgent|eviction|homeless|rent due|keep (our|my) home|basic needs)\b/i],
  ["community", /\b(community|neighborhood|neighbours|neighbors|pantry|food bank|youth|families|volunteers)\b/i],
];
export function inferCategory(text) {
  const raw = String(text || "");
  let best = "other", bestScore = 0;
  for (const [category, re] of CATEGORY_KEYWORDS) {
    const hits = raw.match(new RegExp(re.source, "gi"))?.length || 0;
    if (hits > bestScore) { best = category; bestScore = hits; }
  }
  return best;
}
export function normalizeCategory(value) {
  const v = clean(value, 60).toLowerCase().replace(/[\s-]+/g, "_");
  const aliases = { animal: "animals", pets: "animals", pet: "animals", health: "medical",
    disaster: "disaster_relief", relief: "disaster_relief", funeral: "memorial",
    school: "education", art: "creative", arts: "creative", nature: "environment" };
  const known = ["medical", "emergency", "education", "community", "animals",
    "business", "creative", "memorial", "disaster_relief", "environment", "other"];
  return known.includes(v) ? v : (aliases[v] || "");
}

/** Strip a trailing " — Site Name" / " | Site Name" suffix from a title. */
export function stripSiteSuffix(title, siteName = "") {
  let out = clean(title, 160);
  const names = [siteName, "Interplanetary Fund", "GoFundMe", "Kickstarter",
    "Indiegogo", "Ko-fi", "Givebutter", "Fundly"].filter(Boolean);
  for (const name of names) {
    const re = new RegExp(`\\s*[\\u2014\\u2013\\-|·:]\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    if (re.test(out)) { out = out.replace(re, "").trim(); break; }
  }
  return out || clean(title, 160);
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
    category: inferCategory(raw),
    cover_image_url: "",
    source: "text",
    provenance: "Built from your words on IFund — no AI was used. Review every word before publishing.",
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

function structuredData(page) {
  const found = {};
  for (const block of page.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(decodeEntities(block[1])); } catch { continue; }
    const walk = (node, depth) => {
      if (!node || typeof node !== "object" || depth > 4) return;
      for (const [key, value] of Object.entries(node)) {
        const k = key.toLowerCase();
        if (!found.goal && /^(goal|goalamount|goal_amount|target|targetamount|fundinggoal)$/.test(k)
          && (typeof value === "number" || typeof value === "string")) found.goal = String(value);
        if (!found.category && k === "category" && typeof value === "string") found.category = value;
        if (value && typeof value === "object") walk(value, depth + 1);
      }
    };
    walk(data, 0);
  }
  return found;
}

/** Public page HTML -> draft fields with provenance. Facts only from meta. */
export function draftFromImportedPage(html, sourceUrl) {
  const page = String(html || "").slice(0, 400_000);
  const siteName = metaContent(page, ["og:site_name", "application-name"]);
  const title = stripSiteSuffix(metaContent(page, ["og:title", "twitter:title"]) ||
    decodeEntities((page.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || ""), siteName).slice(0, 120);
  const description = clean(metaContent(page, ["og:description", "twitter:description", "description"]), 1000);
  const image = metaContent(page, ["og:image", "twitter:image"]);
  const cover = validateImportUrl(image) && /\.(jpe?g|png|webp)(\?|$)/i.test(image) ? image : "";
  if (!title && !description) return null;
  const host = (() => { try { return new URL(sourceUrl).hostname; } catch { return "your other page"; } })();
  const structured = structuredData(page);
  const metaGoal = metaContent(page, ["ifund:goal_amount", "goal_amount", "fundraising:goal"]);
  const metaCategory = metaContent(page, ["ifund:category", "category", "article:section"]);
  return {
    title: title || "My fundraiser",
    summary: clean(description, 240),
    story: description,
    goal_amount: extractGoal(metaGoal) || extractGoal(structured.goal)
      || extractGoal(description) || extractGoal(clean(page.replace(/<[^>]+>/g, " "), 20000).match(/[^.]{0,80}\$[0-9,]+[^.]{0,40}(?:goal|target)[^.]{0,40}/i)?.[0] || ""),
    category: normalizeCategory(metaCategory) || normalizeCategory(structured.category)
      || inferCategory(`${title} ${description}`),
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

/**
 * The user's donation page: an explicitly requested campaign wins, but
 * only when it is in the owner's own list (never someone else's page);
 * otherwise newest active campaign, else newest draft.
 */
export function pickDonationCampaign(campaigns = [], preferredId = "") {
  const rows = (Array.isArray(campaigns) ? campaigns : [])
    .filter(c => c && UUID.test(c.id || "") && ["active", "draft"].includes(c.status));
  if (UUID.test(preferredId || "")) {
    const explicit = rows.find(c => c.id === preferredId);
    if (explicit) return explicit;
  }
  return rows.find(c => c.status === "active") || rows[0] || null;
}

/**
 * Merge a studio carry-over caption into an existing composer draft:
 * append it when its donation link is not already there, never
 * duplicate it, and keep the link intact when capping the length.
 */
export function mergeCarryCaption(existing, carry, maxLength = 2000) {
  const draft = String(existing || "").trim();
  const incoming = String(carry || "").trim();
  const cap = Number.isFinite(maxLength) && maxLength > 0 ? Math.floor(maxLength) : 2000;
  if (!incoming) return draft.slice(0, cap);
  const linkId = incoming.match(/\/campaign\/([0-9a-f-]{36})/i)?.[1] || "";
  if (draft && (draft.includes(incoming) || (linkId && draft.includes(linkId))))
    return draft.slice(0, cap);
  const merged = draft ? `${draft}\n\n${incoming}` : incoming;
  if (merged.length <= cap) return merged;
  // Over the cap: shorten the prose, never the donation link line.
  const lines = incoming.split("\n");
  const linkLine = [...lines].reverse().find(line => /\/campaign\/[0-9a-f-]{36}/i.test(line)) || "";
  if (!linkLine || linkLine.length >= cap) return merged.slice(0, cap);
  const prose = [draft, lines.filter(line => line !== linkLine).join("\n").trim()]
    .filter(Boolean).join("\n\n");
  const room = cap - linkLine.length - 2;
  return room > 0 ? `${prose.slice(0, room).trimEnd()}\n\n${linkLine}` : linkLine;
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
