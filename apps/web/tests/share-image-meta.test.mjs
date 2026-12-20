// Share-image contract (2026-12-18): when a story is shared, the image of
// the story is shared; same for campaigns. Pins server-injected og/twitter
// meta for published items, generic fallback for drafts/private/misses,
// HTML escaping, and device-share file attachment with graceful fallbacks.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseShareRoute, shareMetaForRow, injectShareMeta, fetchShareMeta,
} from "../src/lib/shareMetaServer.mjs";
import {
  shareableImageUrl, fetchShareImageFile, shareWithImage,
} from "../src/lib/campaignShare.js";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const CAMPAIGN_ID = "33333333-3333-4333-8333-333333333333";
const SHELL = `<!doctype html><html><head>
<title>Interplanetary Fund — What If?</title>
<meta name="description" content="Generic" />
<meta property="og:title" content="Interplanetary Fund — What If?" />
<meta property="og:description" content="Generic" />
<meta property="og:type" content="website" />
<meta property="og:url" content="https://interplanetaryfund.com/" />
<meta property="og:image" content="https://interplanetaryfund.com/ifund-logo.jpg" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="Interplanetary Fund — What If?" />
<meta name="twitter:description" content="Generic" />
<meta name="twitter:image" content="https://interplanetaryfund.com/ifund-logo.jpg" />
<link rel="canonical" href="https://interplanetaryfund.com/" />
</head><body><div id="root"></div></body></html>`;

test("share routes parse only real story/campaign/publication/post paths", () => {
  assert.deepEqual(parseShareRoute(`/campaign/${CAMPAIGN_ID.toUpperCase()}`),
    { kind: "campaign", id: CAMPAIGN_ID, canonicalPath: `/campaign/${CAMPAIGN_ID}` });
  assert.equal(parseShareRoute(`/embed/campaign/${CAMPAIGN_ID}`).canonicalPath,
    `/campaign/${CAMPAIGN_ID}`);
  assert.equal(parseShareRoute("/publications/orbital-dispatch-2026-12-18-walkthrough").kind,
    "publication");
  assert.equal(parseShareRoute("/blogs/abc123").kind, "story");
  assert.equal(parseShareRoute(`/social/post/post-${CAMPAIGN_ID}`).kind, "social");
  for (const bad of ["/", "/plans", "/campaign/not-a-uuid", "/campaign/",
    "/publications/a/b", "/blogs/%2e%2e", "/social/post/nope", "/discover"]) {
    assert.equal(parseShareRoute(bad), null, bad);
  }
});

test("published campaign meta carries its own cover image", () => {
  const route = parseShareRoute(`/campaign/${CAMPAIGN_ID}`);
  const meta = shareMetaForRow(route, {
    id: CAMPAIGN_ID, status: "active", title: "Plaza lights",
    summary: "Light the plaza.",
    cover_image_url: "https://interplanetaryfund.com/api/media/campaign/file/cover.jpg",
  });
  assert.equal(meta.image,
    "https://interplanetaryfund.com/api/media/campaign/file/cover.jpg");
  const html = injectShareMeta(SHELL, meta);
  assert.match(html, /property="og:image" content="https:\/\/interplanetaryfund\.com\/api\/media\/campaign\/file\/cover\.jpg"/);
  assert.match(html, /name="twitter:image" content="https:\/\/interplanetaryfund\.com\/api\/media\/campaign\/file\/cover\.jpg"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, new RegExp(`property="og:url" content="https://interplanetaryfund\\.com/campaign/${CAMPAIGN_ID}"`));
  assert.doesNotMatch(html, /ifund-logo\.jpg/);
  assert.equal((html.match(/og:image/g) || []).length, 1, "no duplicate og:image");
});

test("published story/publication meta carries its own image, article type", () => {
  const pub = shareMetaForRow(parseShareRoute("/publications/orbital-dispatch-x"), {
    id: "orbital-dispatch-x", status: "published", final_approved: true,
    title: "Six Steps to Orbit", summary: "Walkthrough.",
    cover_image_url: "https://interplanetaryfund.com/api/media/campaign/file/story.jpg",
    published_at: "2026-12-18T12:00:00Z",
  });
  assert.equal(pub.type, "article");
  assert.match(injectShareMeta(SHELL, pub), /og:image" content="[^"]*story\.jpg"/);

  const story = shareMetaForRow(parseShareRoute("/blogs/entry1"), {
    id: "entry1", status: "published", title: "My story", summary: "Hi.",
    blog: { status: "active", cover_image_url: "https://cdn.example.com/blog-cover.png" },
  });
  assert.equal(story.image, "https://cdn.example.com/blog-cover.png");
});

test("drafts, private and unapproved items never produce meta", () => {
  const campaign = parseShareRoute(`/campaign/${CAMPAIGN_ID}`);
  for (const status of ["draft", "paused", "archived", undefined]) {
    assert.equal(shareMetaForRow(campaign,
      { id: CAMPAIGN_ID, status, title: "Secret", cover_image_url: "https://x.example/a.jpg" }),
      null, String(status));
  }
  assert.equal(shareMetaForRow(parseShareRoute("/publications/p1"),
    { id: "p1", status: "published", final_approved: false, title: "T" }), null);
  assert.equal(shareMetaForRow(parseShareRoute("/blogs/e1"),
    { id: "e1", status: "draft", title: "T", blog: { status: "active" } }), null);
  assert.equal(shareMetaForRow(parseShareRoute("/blogs/e1"),
    { id: "e1", status: "published", title: "T", blog: { status: "suspended" } }), null);
  // Mismatched row id (wrong record) is also a miss.
  assert.equal(shareMetaForRow(campaign,
    { id: "44444444-4444-4444-8444-444444444444", status: "active", title: "Other" }), null);
});

test("video covers and credential-bearing images are never og:image", () => {
  const route = parseShareRoute("/publications/p2");
  for (const cover of ["https://cdn.example.com/clip.mp4",
    "https://user:pass@cdn.example.com/a.jpg", "http://cdn.example.com/a.jpg"]) {
    const meta = shareMetaForRow(route, {
      id: "p2", status: "published", final_approved: true,
      title: "T", summary: "S", cover_image_url: cover,
    });
    assert.equal(meta.image, "", cover);
    // Falls back to the site default image, never the unsafe URL.
    assert.match(injectShareMeta(SHELL, meta), /og:image" content="https:\/\/interplanetaryfund\.com\/og-image\.jpg"/); // retina og 2400x1260, audited 2026-12-20
  }
});

test("injected meta is HTML-escaped and absolute", () => {
  const meta = shareMetaForRow(parseShareRoute(`/campaign/${CAMPAIGN_ID}`), {
    id: CAMPAIGN_ID, status: "active",
    title: 'R&D "cause" <script>alert(1)</script>',
    summary: "50% & more",
    cover_image_url: "/api/media/campaign/file/rel.jpg",
  });
  const html = injectShareMeta(SHELL, meta);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /R&amp;D &quot;cause&quot;/);
  assert.match(html, /og:image" content="https:\/\/interplanetaryfund\.com\/api\/media\/campaign\/file\/rel\.jpg"/);
});

test("fetchShareMeta queries only published rows and fails soft", async () => {
  const env = {
    SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "publishable-test-key",
  };
  const seen = [];
  const okFetch = async (url) => {
    seen.push(String(url));
    return { ok: true, json: async () => [{
      id: CAMPAIGN_ID, status: "active", title: "Plaza lights", summary: "S",
      cover_image_url: "https://interplanetaryfund.com/cover.jpg",
    }] };
  };
  const meta = await fetchShareMeta(env, parseShareRoute(`/campaign/${CAMPAIGN_ID}`), okFetch);
  assert.equal(meta.image, "https://interplanetaryfund.com/cover.jpg");
  assert.match(seen[0], /status=eq\.active/);

  const failing = async () => { throw new Error("network down"); };
  assert.equal(await fetchShareMeta(env, parseShareRoute(`/campaign/${CAMPAIGN_ID}`), failing), null);
  assert.equal(await fetchShareMeta({}, parseShareRoute(`/campaign/${CAMPAIGN_ID}`), okFetch), null);
  assert.equal(await fetchShareMeta(env, null, okFetch), null);
});

test("shareableImageUrl accepts only safe https images", () => {
  assert.equal(shareableImageUrl("https://cdn.example.com/a.jpg"), "https://cdn.example.com/a.jpg");
  assert.equal(shareableImageUrl("/api/media/x.jpg"),
    "https://interplanetaryfund.com/api/media/x.jpg");
  for (const bad of ["", "https://cdn.example.com/a.mp4", "http://cdn.example.com/a.jpg",
    "https://user:pass@cdn.example.com/a.jpg", "javascript:alert(1)", "not a url ::"]) {
    assert.equal(shareableImageUrl(bad), "", bad);
  }
});

function fakeFile(parts, name, opts) {
  return { parts, name, type: opts.type, size: parts[0].size };
}
const imageFetch = async () => ({
  ok: true,
  headers: { get: () => "image/jpeg" },
  blob: async () => ({ type: "image/jpeg", size: 1234 }),
});

test("device share attaches the image file when canShare allows", async () => {
  const calls = [];
  const navigatorLike = {
    canShare: (data) => Array.isArray(data.files) && data.files.length === 1,
    share: async (data) => { calls.push(data); },
  };
  const mode = await shareWithImage({
    navigatorLike, fetchImpl: imageFetch, FileCtor: fakeFile,
    title: "Story", text: "Read it", url: "https://interplanetaryfund.com/blogs/e1",
    imageUrl: "https://interplanetaryfund.com/story-cover.jpg",
  });
  assert.equal(mode, "files");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].files[0].name, "story-cover.jpg");
  assert.equal(calls[0].files[0].type, "image/jpeg");
  assert.equal(calls[0].url, "https://interplanetaryfund.com/blogs/e1");
});

test("device share falls back to link-only and treats cancel as silent", async () => {
  const calls = [];
  const noFiles = {
    canShare: () => false,
    share: async (data) => { calls.push(data); },
  };
  assert.equal(await shareWithImage({
    navigatorLike: noFiles, fetchImpl: imageFetch, FileCtor: fakeFile,
    title: "T", text: "S", url: "https://interplanetaryfund.com/campaign/x",
    imageUrl: "https://interplanetaryfund.com/cover.jpg",
  }), "link");
  assert.equal(calls[0].files, undefined);

  const cancelled = {
    canShare: () => true,
    share: async () => { throw Object.assign(new Error("cancel"), { name: "AbortError" }); },
  };
  assert.equal(await shareWithImage({
    navigatorLike: cancelled, fetchImpl: imageFetch, FileCtor: fakeFile,
    title: "T", text: "S", url: "https://interplanetaryfund.com/blogs/e1",
    imageUrl: "https://interplanetaryfund.com/cover.jpg",
  }), "cancelled");

  // Image fetch failure still shares the link.
  const linkOnly = { canShare: () => true, share: async () => {} };
  assert.equal(await shareWithImage({
    navigatorLike: linkOnly, FileCtor: fakeFile,
    fetchImpl: async () => { throw new Error("CORS"); },
    title: "T", text: "S", url: "https://interplanetaryfund.com/blogs/e1",
    imageUrl: "https://other.example.com/cover.jpg",
  }), "link");

  assert.equal(await fetchShareImageFile("https://x.example/a.mp4",
    { fetchImpl: imageFetch, FileCtor: fakeFile }), null);
});

test("share surfaces pass their image and the shell function injects meta", () => {
  assert.match(source("src/components/ArticleShare.jsx"), /shareWithImage\(/);
  assert.match(source("src/components/ArticleShare.jsx"), /imageUrl: image/);
  assert.match(source("src/components/campaigns/CampaignShareButton.jsx"),
    /imageUrl: campaign\?\.cover_image_url/);
  assert.match(source("src/pages/PublicationArticle.jsx"),
    /image=\{cover\?\.kind==="image"\?cover\.url:""\}/);
  assert.match(source("src/pages/BlogArticle.jsx"), /image=\{blog\?\.cover_image_url/);
  assert.match(source("src/components/SocialPostList.jsx"), /shareWithImage\(/);
  const shell = source("functions/[[path]].js");
  assert.match(shell, /parseShareRoute\(path\)/);
  assert.match(shell, /fetchShareMeta\(context\.env, shareRoute\)/);
  assert.match(shell, /injectShareMeta\(html, meta\)/);
});
