// B1 (2026-12-12): true-404 + canonical-host handling for the SPA shell.
//
// Cloudflare Pages' native SPA fallback serves index.html with HTTP 200 for
// every unmatched path — unknown pages (soft-404) and, worse, missing
// hashed assets, whose HTML response could be cached under /assets/*'s
// immutable Cache-Control. This catch-all Pages Function runs after the
// more specific /api/* and /sitemap.xml functions, asks Pages for the
// normal response via context.next(), and only rewrites the fallback:
//
//   * www.interplanetaryfund.com  -> 301 to the apex canonical host
//     (inert unless www is attached to this Pages project; no DNS change)
//   * known SPA route             -> response untouched (200 shell)
//   * unknown page path           -> same shell body, HTTP 404, noindex,
//     so the SPA still renders its PageNotFound recovery page
//   * missing asset-like path whose fallback is HTML -> HTTP 404
//     text/plain, no-store (never cached HTML for a .js/.css/… request)
//   * real static files (non-HTML, or .html files, or known static
//     prefixes) -> untouched
//
// Trailing-slash duplicates are handled by canonical link tags + sitemap
// (client/router level), not a global _redirects rule: a blanket /*/ rule
// would also rewrite /api/* POSTs. Keep KNOWN_PATHS in sync with App.jsx;
// routing-titles-meta.test.mjs parses App.jsx and fails if a route is
// missing here.

import { parseShareRoute, fetchShareMeta, injectShareMeta } from "../src/lib/shareMetaServer.mjs";

const CANONICAL_HOST = "interplanetaryfund.com";
const WWW_HOST = "www.interplanetaryfund.com";

export const KNOWN_PATHS = new Set([
  "/", "/our-story", "/hackathon", "/hackathon/tracker", "/about", "/terms",
  "/privacy", "/delete-account", "/health-privacy", "/contact", "/login",
  "/register", "/forgot-password", "/reset-password", "/auth/callback",
  "/auth/mobile-callback", "/onboarding", "/activate", "/founding-members",
  "/download", "/walkthrough", "/guide", "/media-kit", "/press", "/oauth/consent", "/discover", "/shorts", "/globe",
  "/institutions", "/fund-your-mission", "/sponsor", "/atlas", "/agents",
  "/messaging", "/mission", "/media-studio", "/ai-images", "/devices",
  "/ops", "/platform", "/analytics", "/donors", "/connect", "/dashboard",
  "/events", "/finances", "/ledger", "/giving", "/withdrawals", "/plans",
  "/subscriptions", "/support", "/engagement", "/preferences",
  "/permissions", "/strategy", "/communications", "/admin",
  "/admin/sponsor-inquiries", "/admin/finance", "/admin/studio",
  "/planetary-impact", "/admin/sustainability", "/admin/audit",
  "/admin/deletions", "/admin/integrations", "/admin/help", "/social",
  "/admin/social-moderation", "/community", "/what-if", "/donation-page", "/missions",
  "/create", "/templates", "/campaigns", "/profile", "/my-profile",
  "/connections", "/fundraising-partners", "/fundraising-hub", "/following",
  "/notifications", "/mail", "/inbox", "/blogs", "/blog", "/news",
  "/publication", "/my-blog", "/donate", "/help", "/fundraising-tips",
  // B1 safe legacy redirects (App.jsx LegacyRedirect routes).
  "/signup", "/messages", "/impact", "/pricing", "/partners",
  "/donations", "/billing", "/stories",
  "/explore", "/help-and-legal", "/help/legal",
  "/opportunities", "/directory", "/newscaster",
  // Standalone pages added 2026-12-12 (40-page cap removed).
  "/faq", "/legal", "/volunteer", "/support/new",
  // Policy pages (2026-12-14).
  "/community-guidelines", "/editorial-standards", "/corrections",
  "/ai-use-disclosure",
]);

// Single-segment parameterised routes from App.jsx (prefix + one segment).
const KNOWN_PREFIXES = [
  "/oauth/callback/", "/p/", "/embed/campaign/", "/institutions/",
  "/events/", "/social/post/", "/community/", "/missions/", "/u/",
  "/blogs/", "/publications/", "/help/", "/campaign/",
];

// Admin Console tab ids reachable as /admin/<tab> (AdminLegacyRedirect).
const ADMIN_TABS = new Set([
  "overview", "ops", "platform", "integrations", "sustainability",
  "social-moderation", "audit", "deletions", "studio", "help",
  "sponsor-inquiries",
]);

// Real static trees in public/ — never rewrite their responses.
const STATIC_PREFIXES = ["/docs", "/stitch-review/", "/fonts/", "/images/", "/platform-logos/", "/media-kit/"];

const ASSET_EXTENSION =
  /\.(?:js|mjs|css|map|json|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm|mp3|wav|pdf|txt|xml|webmanifest)$/i;

export function normalizePathname(pathname) {
  const path = typeof pathname === "string" && pathname ? pathname : "/";
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}

export function isKnownSpaPath(pathname) {
  const path = normalizePathname(pathname);
  if (KNOWN_PATHS.has(path)) return true;
  if (/^\/campaigns\/[^/]+\/(edit|analysis)$/.test(path)) return true;
  if (/^\/missions\/[^/]+\/analysis$/.test(path)) return true;
  if (/^\/workspace\/campaign\/[^/]+$/.test(path)) return true;
  if (path.startsWith("/admin/")) {
    return ADMIN_TABS.has(path.slice("/admin/".length).split("/")[0].toLowerCase());
  }
  return KNOWN_PREFIXES.some((prefix) => {
    if (!path.startsWith(prefix)) return false;
    const rest = path.slice(prefix.length);
    return rest.length > 0 && !rest.includes("/");
  });
}

export function isAssetLikePath(pathname) {
  return ASSET_EXTENSION.test(normalizePathname(pathname));
}

function isStaticPath(pathname) {
  const path = normalizePathname(pathname);
  return STATIC_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, "") || path.startsWith(prefix));
}

export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (url.hostname === WWW_HOST) {
    url.hostname = CANONICAL_HOST;
    url.protocol = "https:";
    return Response.redirect(url.href, 301);
  }

  const response = await context.next();
  const method = context.request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return response;
  if (response.status !== 200) return response;

  const contentType = response.headers.get("content-type") || "";
  const isHtml = contentType.includes("text/html");
  if (!isHtml) return response; // real asset/file response

  const path = normalizePathname(url.pathname);
  if (isKnownSpaPath(path)) {
    // Shared story/campaign links must preview with the item's own image:
    // unfurl bots do not run JS, so inject per-item og/twitter meta into
    // the shell here. Published items only; any miss serves the generic
    // shell untouched (see src/lib/shareMetaServer.mjs).
    const shareRoute = method === "GET" ? parseShareRoute(path) : null;
    if (shareRoute) {
      const meta = await fetchShareMeta(context.env, shareRoute);
      if (meta) {
        const html = await response.text();
        const headers = new Headers(response.headers);
        headers.delete("content-length");
        return new Response(injectShareMeta(html, meta), {
          status: response.status, headers,
        });
      }
    }
    return response;
  }
  if (isStaticPath(path)) return response;
  // Real .html files in public/ (mobile-offline.html, docs/index.html…)
  // are indistinguishable from the fallback by content type alone; a
  // missing .html staying a soft-404 is the safe trade-off.
  if (/\.html?$/i.test(path)) return response;

  if (isAssetLikePath(path)) {
    return new Response(method === "HEAD" ? null : "Not found\n", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  // Unknown page: keep the shell body so the SPA renders PageNotFound,
  // but tell crawlers and caches the truth about the status.
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "public, max-age=0, must-revalidate");
  headers.set("X-Robots-Tag", "noindex");
  headers.delete("content-length");
  return new Response(method === "HEAD" ? null : response.body, {
    status: 404,
    headers,
  });
}
