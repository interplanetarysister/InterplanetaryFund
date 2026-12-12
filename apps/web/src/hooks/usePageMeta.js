import { useEffect } from "react";
import {
  BRAND_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  fullDocumentTitle,
} from "@/lib/pageMeta.mjs";

// B2 (2026-12-12): client-side per-page metadata. Sets document.title plus
// description / Open Graph / Twitter / canonical / robots / JSON-LD for a
// loaded detail page (campaign, profile, event, article, 404).
//
// Honest limit: this runs in the browser after data loads. JS-rendering
// crawlers see it; non-JS link-unfurl bots still see the static index.html
// defaults. Server-rendered per-campaign meta would be a separate
// hosting-surface change.
//
// Cleanup restores the site defaults ONLY for values this hook still owns
// (current value === value it set). If the next route's title/canonical
// already replaced ours — App.jsx sets route titles in a layout effect,
// which runs before passive cleanups flush — cleanup leaves it alone, so
// navigating away can never resurrect a stale title.
const META_SELECTORS = [
  ['meta[name="description"]', "name", "description"],
  ['meta[property="og:title"]', "property", "og:title"],
  ['meta[property="og:description"]', "property", "og:description"],
  ['meta[property="og:type"]', "property", "og:type"],
  ['meta[property="og:url"]', "property", "og:url"],
  ['meta[property="og:image"]', "property", "og:image"],
  ['meta[name="twitter:card"]', "name", "twitter:card"],
  ['meta[name="twitter:title"]', "name", "twitter:title"],
  ['meta[name="twitter:description"]', "name", "twitter:description"],
  ['meta[name="twitter:image"]', "name", "twitter:image"],
  ['meta[property="article:published_time"]', "property", "article:published_time"],
  ['meta[name="robots"]', "name", "robots"],
];

function ensureMeta(selector, attr, key) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    el.dataset.ifundPageMeta = "1";
    document.head.appendChild(el);
  }
  return el;
}

export default function usePageMeta(meta) {
  const key = meta ? JSON.stringify(meta) : "";
  useEffect(() => {
    if (!meta) return undefined;
    const title = fullDocumentTitle(meta.title);
    const description = meta.description || DEFAULT_DESCRIPTION;
    const image = meta.image || DEFAULT_OG_IMAGE;
    const values = {
      "meta[name=\"description\"]": description,
      "meta[property=\"og:title\"]": title,
      "meta[property=\"og:description\"]": description,
      "meta[property=\"og:type\"]": meta.type || "website",
      "meta[property=\"og:url\"]": meta.url || "",
      "meta[property=\"og:image\"]": image,
      "meta[name=\"twitter:card\"]": image ? "summary_large_image" : "summary",
      "meta[name=\"twitter:title\"]": title,
      "meta[name=\"twitter:description\"]": description,
      "meta[name=\"twitter:image\"]": image,
      "meta[property=\"article:published_time\"]": meta.publishedTime || "",
      "meta[name=\"robots\"]": meta.robots || "",
    };
    const defaults = {
      "meta[name=\"description\"]": DEFAULT_DESCRIPTION,
      "meta[property=\"og:title\"]": BRAND_TITLE,
      "meta[property=\"og:description\"]": DEFAULT_DESCRIPTION,
      "meta[property=\"og:type\"]": "website",
      "meta[property=\"og:url\"]": "https://interplanetaryfund.com/",
      "meta[property=\"og:image\"]": DEFAULT_OG_IMAGE,
      "meta[name=\"twitter:card\"]": "summary_large_image",
      "meta[name=\"twitter:title\"]": BRAND_TITLE,
      "meta[name=\"twitter:description\"]": DEFAULT_DESCRIPTION,
      "meta[name=\"twitter:image\"]": DEFAULT_OG_IMAGE,
      "meta[property=\"article:published_time\"]": "",
      "meta[name=\"robots\"]": "",
    };

    document.title = title;
    const applied = [];
    for (const [selector, attr, name] of META_SELECTORS) {
      const el = ensureMeta(selector, attr, name);
      el.setAttribute("content", values[selector]);
      applied.push([el, values[selector], defaults[selector]]);
    }
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    if (meta.url) canonical.setAttribute("href", meta.url);

    let jsonLd = null;
    if (meta.jsonLd) {
      jsonLd = document.createElement("script");
      jsonLd.type = "application/ld+json";
      jsonLd.dataset.ifundPageMeta = "1";
      // Escape "<" so record text can never close the script element.
      jsonLd.textContent = JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c");
      document.head.appendChild(jsonLd);
    }

    return () => {
      if (document.title === title) document.title = BRAND_TITLE;
      for (const [el, value, fallback] of applied) {
        if (el.getAttribute("content") === value) el.setAttribute("content", fallback);
      }
      if (meta.url && canonical.getAttribute("href") === meta.url) {
        canonical.setAttribute("href", "https://interplanetaryfund.com/");
      }
      jsonLd?.remove();
    };
    // meta identity is captured by its serialized key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
