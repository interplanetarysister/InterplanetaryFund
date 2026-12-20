// Server-side share metadata for story/campaign links (2026-12-18).
//
// Link-unfurl bots (Facebook, X, WhatsApp, iMessage, …) do not run the
// SPA's JavaScript, so the client-side meta in pageMeta.mjs/usePageMeta.js
// never reaches them: a shared story or campaign previewed with the generic
// site logo. The catch-all Pages Function (functions/[[path]].js) uses this
// module to inject the item's own title/description/image into the shell
// HTML before it is served, so the image of the story/campaign is what
// travels with the shared link.
//
// Privacy contract: only published/public items get per-item meta. Lookups
// reuse the sitemap's safe pattern — Supabase REST/RPC with the publishable
// key, RLS-constrained, plus explicit publication flags — and any miss,
// draft, error or timeout falls back to the generic shell untouched. A
// private/draft title or image is never leaked to a crawler.
//
// Pure helpers (parse/meta/inject) are exported for node:test; the only
// network code is fetchShareMeta with an injectable fetch.

import {
  CANONICAL_ORIGIN, DEFAULT_OG_IMAGE, articleMeta, campaignMeta,
  fullDocumentTitle, metaImageUrl, truncateDescription,
} from "./pageMeta.mjs";

const PROJECT = "https://ssibsfmtodgximseeqsv.supabase.co";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITORIAL_REF = /^[A-Za-z0-9_-]{1,128}$/;
const SOCIAL_REF = /^(?:post-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|archive-[A-Za-z0-9_-]{1,128})$/i;

function normalizePathname(pathname) {
  const path = typeof pathname === "string" && pathname ? pathname : "/";
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

function decodeSegment(segment) {
  try { return decodeURIComponent(segment); } catch { return ""; }
}

// Which shareable item (if any) a path names. Returns null for every other
// route so the shell is served exactly as before.
export function parseShareRoute(pathname) {
  const path = normalizePathname(pathname);
  let match = path.match(/^\/(?:embed\/)?campaign\/([^/]+)$/);
  if (match) {
    const id = decodeSegment(match[1]);
    return UUID.test(id)
      ? { kind: "campaign", id: id.toLowerCase(), canonicalPath: `/campaign/${id.toLowerCase()}` }
      : null;
  }
  match = path.match(/^\/publications\/([^/]+)$/);
  if (match) {
    const id = decodeSegment(match[1]);
    return EDITORIAL_REF.test(id)
      ? { kind: "publication", id, canonicalPath: `/publications/${encodeURIComponent(id)}` }
      : null;
  }
  match = path.match(/^\/blogs\/([^/]+)$/);
  if (match) {
    const id = decodeSegment(match[1]);
    return EDITORIAL_REF.test(id)
      ? { kind: "story", id, canonicalPath: `/blogs/${encodeURIComponent(id)}` }
      : null;
  }
  match = path.match(/^\/social\/post\/([^/]+)$/);
  if (match) {
    const id = decodeSegment(match[1]);
    return SOCIAL_REF.test(id)
      ? { kind: "social", id, canonicalPath: `/social/post/${encodeURIComponent(id)}` }
      : null;
  }
  return null;
}

// Map a public row to share meta, or null when the row is not a published
// public item (draft/private/unapproved rows never produce meta).
export function shareMetaForRow(route, row) {
  if (!route || !row || typeof row !== "object") return null;
  if (route.kind === "campaign") {
    if (row.status !== "active" || String(row.id || "").toLowerCase() !== route.id) return null;
    const meta = campaignMeta(row);
    if (!meta) return null;
    // Public goal/category ride along so donation-page import from an
    // IFund page carries them instead of blank/other.
    const goal = Number(row.goal_amount);
    return {
      ...meta,
      ...(Number.isFinite(goal) && goal > 0 ? { goalAmount: String(Math.round(goal)) } : {}),
      ...(typeof row.category === "string" && row.category ? { category: row.category } : {}),
    };
  }
  if (route.kind === "publication") {
    if (row.status !== "published" || row.final_approved !== true || row.id !== route.id) return null;
    return articleMeta({
      title: row.title, summary: row.summary, path: route.canonicalPath,
      publishedAt: row.published_at, image: row.cover_image_url,
    });
  }
  if (route.kind === "story") {
    if (row.status !== "published" || row.blog?.status !== "active" || row.id !== route.id) return null;
    return articleMeta({
      title: row.title, summary: row.summary, path: route.canonicalPath,
      publishedAt: row.published_at, image: row.blog?.cover_image_url,
    });
  }
  if (route.kind === "social") {
    if (row.id !== route.id) return null;
    const description = truncateDescription(row.body);
    if (!description) return null;
    return {
      title: "Interplanetary Fund community update",
      description,
      url: CANONICAL_ORIGIN + route.canonicalPath,
      image: metaImageUrl(row.media_url),
      type: "article",
    };
  }
  return null;
}

const escapeAttr = (value) => String(value)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Replace the shell's generic title/description/og/twitter/canonical tags
// with the item's own. Existing tags are rewritten in place (never
// duplicated); a tag missing from the shell is inserted before </head>.
// The image is always absolute https (metaImageUrl already enforces that
// and drops video covers); an item without its own image keeps the site
// default image but still gets its own title/description.
export function injectShareMeta(html, meta) {
  if (typeof html !== "string" || !meta?.title || !meta?.url) return html;
  const title = fullDocumentTitle(meta.title);
  const description = meta.description || title;
  const image = metaImageUrl(meta.image) || DEFAULT_OG_IMAGE;
  const tags = [
    ["description", "name", description],
    ["og:title", "property", title],
    ["og:description", "property", description],
    ["og:type", "property", meta.type || "website"],
    ["og:url", "property", meta.url],
    ["og:image", "property", image],
    ["twitter:card", "name", "summary_large_image"],
    ["twitter:title", "name", title],
    ["twitter:description", "name", description],
    ["twitter:image", "name", image],
    ...(meta.goalAmount ? [["ifund:goal_amount", "property", meta.goalAmount]] : []),
    ...(meta.category ? [["ifund:category", "property", meta.category]] : []),
  ];
  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeAttr(title)}</title>`);
  const missing = [];
  for (const [key, attr, value] of tags) {
    const pattern = new RegExp(
      `<meta\\s+[^>]*${attr}=(?:"${key}"|'${key}')[^>]*>`, "i");
    const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
    if (pattern.test(out)) out = out.replace(pattern, tag);
    else missing.push(tag);
  }
  const canonical = `<link rel="canonical" href="${escapeAttr(meta.url)}" />`;
  if (/<link\s+[^>]*rel=(?:"canonical"|'canonical')[^>]*>/i.test(out)) {
    out = out.replace(/<link\s+[^>]*rel=(?:"canonical"|'canonical')[^>]*>/i, canonical);
  } else missing.push(canonical);
  if (missing.length) {
    out = out.replace(/<\/head>/i, `    ${missing.join("\n    ")}\n  </head>`);
  }
  return out;
}

async function supabaseRead(env, fetchImpl, path, init = {}) {
  const key = env?.SUPABASE_PUBLISHABLE_KEY || env?.VITE_SUPABASE_PUBLISHABLE_KEY;
  const endpoint = env?.SUPABASE_URL || env?.VITE_SUPABASE_URL;
  if (!key || endpoint !== PROJECT) return null;
  const response = await fetchImpl(PROJECT + path, {
    ...init,
    headers: { apikey: key, Accept: "application/json", ...(init.headers || {}) },
    signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) return null;
  return response.json();
}

// Fetch the public row for a share route and map it to meta. Returns null
// (generic shell) on any miss/error — this must never break page serving.
export async function fetchShareMeta(env, route, fetchImpl = fetch) {
  if (!route) return null;
  try {
    let row = null;
    if (route.kind === "campaign") {
      const query = new URLSearchParams({
        select: "id,title,summary,story,cover_image_url,status,goal_amount,category",
        id: `eq.${route.id}`, status: "eq.active", limit: "1",
      });
      const rows = await supabaseRead(env, fetchImpl, `/rest/v1/ifund_campaigns?${query}`);
      row = Array.isArray(rows) ? rows[0] : null;
    } else if (route.kind === "publication") {
      const query = new URLSearchParams({
        select: "id,title,summary,cover_image_url,published_at,status,final_approved",
        id: `eq.${route.id}`, status: "eq.published", final_approved: "eq.true", limit: "1",
      });
      const rows = await supabaseRead(env, fetchImpl, `/rest/v1/ifund_official_publications?${query}`);
      row = Array.isArray(rows) ? rows[0] : null;
    } else if (route.kind === "story") {
      const rows = await supabaseRead(env, fetchImpl, "/rest/v1/rpc/ifund_public_blog_entries_read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_author_ref: null, p_blog_id: null, p_entry_id: route.id, p_limit: 1,
        }),
      });
      row = Array.isArray(rows) ? rows.find((entry) => entry?.id === route.id) : null;
    } else if (route.kind === "social") {
      const rows = await supabaseRead(env, fetchImpl, "/rest/v1/rpc/ifund_public_social_post", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ p_post: route.id }),
      });
      row = Array.isArray(rows) ? rows[0] : null;
    }
    return shareMetaForRow(route, row);
  } catch {
    return null;
  }
}
