// Campaign sharing: builds the canonical public link, the share text and the
// third-party share targets. Pure functions only, so the logic is unit
// testable without a browser. No SDK, no tracking, no network calls.
//
// Relative import target so node:test can import this directly.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Only the branded production origin may appear in a link we hand to another
// platform, so a preview or hostile origin can never be shared as canonical.
export const CANONICAL_ORIGIN = "https://interplanetaryfund.com";

// Native Capacitor bundles can run at capacitor://localhost or http://localhost.
// Do not share a local WebView address or use it in copy/embed targets.
// This changes public link generation only; API and auth origins are handled separately.
export function publicShareOrigin(origin) {
  try {
    const url = new URL(String(origin || ""));
    if (url.protocol === "capacitor:" || url.protocol === "ionic:" ||
        url.hostname === "localhost" || url.hostname === "127.0.0.1" ||
        url.hostname === "[::1]") return CANONICAL_ORIGIN;
    if (url.protocol !== "https:" && url.protocol !== "http:") return CANONICAL_ORIGIN;
    return url.origin;
  } catch {
    return CANONICAL_ORIGIN;
  }
}


function normalizeOrigin(origin) {
  if (typeof origin !== "string" || origin === "") return CANONICAL_ORIGIN;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return CANONICAL_ORIGIN;
    return parsed.origin;
  } catch {
    return CANONICAL_ORIGIN;
  }
}

/** Canonical public link for a campaign. Returns "" for a non-UUID id. */
export function campaignShareUrl(campaignId, origin = CANONICAL_ORIGIN) {
  if (!UUID.test(String(campaignId || ""))) return "";
  return `${normalizeOrigin(origin)}/campaign/${String(campaignId).toLowerCase()}`;
}

/** Canonical embeddable card URL for a campaign. Returns "" for a non-UUID id. */
export function campaignEmbedUrl(campaignId, origin = CANONICAL_ORIGIN) {
  if (!UUID.test(String(campaignId || ""))) return "";
  return `${normalizeOrigin(origin)}/embed/campaign/${String(campaignId).toLowerCase()}`;
}

// The title is interpolated into an HTML attribute of code the owner pastes into
// their own site, so it must not be able to close the attribute or the tag.
function escapeHtmlAttribute(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/**
 * Ready-to-paste iframe snippet for the embeddable campaign card. Returns "" for
 * a non-UUID id. No script is emitted: the card is inert markup and the visitor
 * is sent to the public campaign page for anything interactive.
 */
export function campaignEmbedSnippet(campaign = {}, origin = CANONICAL_ORIGIN) {
  const src = campaignEmbedUrl(campaign?.id, origin);
  if (!src) return "";
  const title = escapeHtmlAttribute(String(campaign?.title || "").trim() || "Interplanetary Fund campaign");
  return `<iframe src="${src}" title="${title}" width="100%" height="420" ` +
    `style="border:0;max-width:420px" loading="lazy" referrerpolicy="no-referrer"></iframe>`;
}

/** Title + one-line summary used as the share message. */
export function campaignShareText(campaign = {}) {
  const title = String(campaign.title || "").trim() || "an Interplanetary Fund campaign";
  const summary = String(campaign.summary || "").trim();
  return summary ? `${title} — ${summary}` : title;
}

const clamp = (value, max) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);

/**
 * Third-party share destinations. Every dynamic value is percent-encoded, so a
 * campaign title containing "&" or quotes cannot break out of the query string.
 */
export function shareTargets(campaign = {}, url = "") {
  if (!url) return [];
  const text = clamp(campaignShareText(campaign), 200);
  const subject = String(campaign.title || "").trim() || "Interplanetary Fund campaign";
  const e = encodeURIComponent;
  return [
    { id: "x", label: "Share on X", href: `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}` },
    { id: "facebook", label: "Share on Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}` },
    { id: "bluesky", label: "Post on Bluesky", href: "https://bsky.app/intent/compose?" + new URLSearchParams({
      text: `${Array.from(campaignShareText(campaign)).slice(0, 150).join("").trimEnd()}\n\n${campaignShareUrl(campaign.id) || url}`,
    }) },
    { id: "linkedin", label: "Share on LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}` },
    { id: "email", label: "Share by email", href: `mailto:?subject=${e(subject)}&body=${e(`${text}\n\n${url}`)}` },
  ];
}

/** Payload for the Web Share API. */
export function buildSharePayload(campaign = {}, url = "") {
  return { title: String(campaign.title || "").trim() || "Interplanetary Fund campaign", text: campaignShareText(campaign), url };
}

/** True when the browser exposes the Web Share API (mobile-first path). */
export function canUseWebShare(navigatorLike) {
  return Boolean(navigatorLike && typeof navigatorLike.share === "function");
}

// --- Share with the item's image attached (2026-12-18) ---------------------
// Owner directive: when a story is shared, the image of the story is shared;
// same for campaigns. Intent links (Facebook/X/…) get the image from the
// server-injected og:image on the canonical URL. The device share sheet can
// do better: attach the actual image file when the platform supports file
// sharing (navigator.canShare({ files }), mainly mobile). Every failure —
// no image, video cover, credential-bearing or non-https URL, fetch/CORS
// error, oversized or non-image response, canShare refusal — falls back to
// the plain link share, and a user-cancelled sheet (AbortError) is silent.

const SHARE_IMAGE_VIDEO = /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i;
const SHARE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const SHARE_IMAGE_EXT = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "image/gif": "gif", "image/avif": "avif",
};

/** Absolute https image URL safe to fetch for sharing, or "" if unusable. */
export function shareableImageUrl(value, origin = CANONICAL_ORIGIN) {
  const raw = String(value || "").trim();
  if (!raw || SHARE_IMAGE_VIDEO.test(raw)) return "";
  if (!raw.startsWith("/") && !/^https:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw, normalizeOrigin(origin));
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

function shareImageFileName(imageUrl, contentType) {
  const ext = SHARE_IMAGE_EXT[String(contentType || "").split(";")[0].trim().toLowerCase()];
  let base = "interplanetary-fund";
  try {
    const name = new URL(imageUrl).pathname.split("/").filter(Boolean).pop() || "";
    base = name.replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 60) || base;
  } catch { /* keep default base */ }
  return `${base}.${ext || "jpg"}`;
}

/**
 * Fetch the item's image as a File for navigator.share({ files }).
 * Returns null when the image cannot or should not be attached.
 */
export async function fetchShareImageFile(imageUrl, {
  fetchImpl = globalThis.fetch, FileCtor = globalThis.File, origin,
} = {}) {
  const url = shareableImageUrl(imageUrl, origin);
  if (!url || typeof fetchImpl !== "function" || typeof FileCtor !== "function") return null;
  try {
    const response = await fetchImpl(url, { credentials: "omit" });
    if (!response?.ok) return null;
    const blob = await response.blob();
    const type = String(blob?.type || response.headers?.get?.("content-type") || "")
      .split(";")[0].trim().toLowerCase();
    if (!type.startsWith("image/") || !blob.size || blob.size > SHARE_IMAGE_MAX_BYTES) return null;
    return new FileCtor([blob], shareImageFileName(url, type), { type });
  } catch {
    return null;
  }
}

/**
 * Device share that attaches the story/campaign image when supported.
 * Resolves "files" | "link" | "cancelled"; rejects only when even the
 * link share fails for a reason other than user cancellation.
 */
export async function shareWithImage({
  navigatorLike = globalThis.navigator, fetchImpl, FileCtor, origin,
  title = "", text = "", url = "", imageUrl = "",
} = {}) {
  if (!navigatorLike || typeof navigatorLike.share !== "function") {
    throw new Error("Device sharing is not available.");
  }
  const base = { title: String(title || "Interplanetary Fund"), text: String(text || ""), url };
  try {
    const file = await fetchShareImageFile(imageUrl, { fetchImpl, FileCtor, origin });
    if (file && typeof navigatorLike.canShare === "function" &&
        navigatorLike.canShare({ files: [file] })) {
      try {
        await navigatorLike.share({ ...base, files: [file] });
        return "files";
      } catch (cause) {
        if (cause?.name === "AbortError") return "cancelled";
        // Some sheets reject files+url together; retry link-only below.
      }
    }
    await navigatorLike.share(base);
    return "link";
  } catch (cause) {
    if (cause?.name === "AbortError") return "cancelled";
    throw cause;
  }
}
