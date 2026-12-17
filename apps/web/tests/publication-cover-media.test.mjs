import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  approvedCoverMedia, publicationBodyWithoutCoverLine,
} from "../src/lib/editorialContracts.js";

const src = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const COVER = "https://interplanetaryfund.com/api/media/campaign/file/66c20469-c35f-4f19-b28d-7cac26222971.jpg";

test("approvedCoverMedia accepts https image and video, rejects the rest", () => {
  assert.deepEqual(approvedCoverMedia(COVER), { url: COVER, kind: "image" });
  assert.equal(approvedCoverMedia("https://cdn.example.com/clip.MP4?v=2").kind, "video");
  assert.equal(approvedCoverMedia("https://cdn.example.com/clip.webm").kind, "video");
  assert.equal(approvedCoverMedia("http://example.com/a.jpg"), null);
  assert.equal(approvedCoverMedia("https://user:pass@example.com/a.jpg"), null);
  assert.equal(approvedCoverMedia("javascript:alert(1)"), null);
  assert.equal(approvedCoverMedia(""), null);
  assert.equal(approvedCoverMedia(null), null);
  assert.equal(approvedCoverMedia(42), null);
});

test("duplicate leading cover link line is stripped only when it names the cover", () => {
  const body = `Cover image (generated on Interplanetary Fund): ${COVER}\n\n*By The Orbital Dispatch*\n\nStory.`;
  const cleaned = publicationBodyWithoutCoverLine(body, COVER);
  assert.ok(!cleaned.includes(COVER));
  assert.ok(cleaned.startsWith("*By The Orbital Dispatch*"));
  // Real prose mentioning a different URL, or no cover at all, is untouched.
  assert.equal(publicationBodyWithoutCoverLine(body, null), body);
  assert.equal(publicationBodyWithoutCoverLine("Intro\n\n" + COVER, COVER), "Intro\n\n" + COVER);
});

test("publication reads select cover_image_url with a legacy fallback", () => {
  const editorial = src("lib/editorial.js");
  assert.match(editorial, /published_at,cover_image_url/);
  assert.match(editorial, /PUBLICATIONS_LEGACY/);
  assert.match(editorial, /selectPublications/);
});

test("article renders cover inline as image or video and shares it as og:image", () => {
  const article = src("pages/PublicationArticle.jsx");
  assert.match(article, /approvedCoverMedia\(item\?\.cover_image_url\)/);
  assert.match(article, /<video src=\{cover\.url\} controls playsInline/);
  assert.match(article, /<img src=\{cover\.url\} alt=\{item\.title\}/);
  assert.match(article, /image: cover\?\.kind==="image"\?cover\.url:undefined/);
  assert.match(article, /publicationBodyWithoutCoverLine\(item\.body,cover\?\.url\)/);
});

test("official publication cards show the cover thumbnail", () => {
  const blogs = src("pages/Blogs.jsx");
  assert.match(blogs, /approvedCoverMedia\(item\.cover_image_url\)/);
  assert.match(blogs, /cover\.kind === "video"/);
});

test("migration is additive with an https-only guard", () => {
  const migration = readFileSync(
    new URL("../../../supabase/migrations/20261217140000_ifund_publication_cover_image.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /add column if not exists cover_image_url text/);
  assert.match(migration, /ifund_official_publications_cover_image_url_valid/);
  assert.match(migration, /grant select \(cover_image_url\) on public\.ifund_official_publications to anon, authenticated/);
  assert.doesNotMatch(migration, /drop column|delete from|truncate/i);
});

test("sitemap lists text-ref publication ids, not only UUIDs", () => {
  const sitemap = readFileSync(new URL("../functions/sitemap.xml.js", import.meta.url), "utf8");
  assert.match(sitemap, /EDITORIAL_REF = \/\^\[A-Za-z0-9_-\]\{1,128\}\$\//);
  assert.match(sitemap, /"\/publications\/", EDITORIAL_REF\)/);
});
