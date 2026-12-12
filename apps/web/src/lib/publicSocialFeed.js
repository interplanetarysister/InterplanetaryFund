import { authClient } from "@/api/auth";
import { extractHashtags, normalizeTag } from "@/lib/socialPosts.js";

export const FEED_PAGE_SIZE = 24;

// B0 interim (2026-12-12): the #ifund tag migration
// (20261202000000) has not been applied live — ifund_posts has no tags
// column and the live ifund_public_social_feed RPC has no p_tag
// parameter, so sending p_tag (even null) can error the whole public
// feed. Until the migration is applied (D12 decision), never send
// p_tag; filter by tag client-side from the post body instead.
export function buildFeedArgs({ before, author } = {}) {
  return {
    p_before: before?.posted_at || null,
    p_before_id: before?.id || null,
    p_author: author || null,
  };
}

export function postHasTag(post, tag) {
  const wanted = normalizeTag(tag);
  if (!wanted || !post) return false;
  if (Array.isArray(post.tags) && post.tags.some(value => normalizeTag(String(value)) === wanted)) return true;
  return extractHashtags(post.body).includes(wanted);
}

export function filterPostsByTag(posts, tag) {
  if (!normalizeTag(tag)) return posts;
  return posts.filter(post => postHasTag(post, tag));
}

async function fetchFeedPage(args) {
  const { data, error } = await authClient().rpc("ifund_public_social_feed", args);
  if (error || !Array.isArray(data)) throw new Error("Posts could not be loaded.");
  return data;
}

export async function listPublicPosts({ before, author, tag } = {}) {
  const wanted = normalizeTag(tag);
  if (!wanted) return fetchFeedPage(buildFeedArgs({ before, author }));
  // Client-side tag filter: walk a few raw pages so a sparse tag still
  // fills a page when matches exist, without erroring the whole feed.
  const matches = [];
  let cursor = before;
  for (let page = 0; page < 4 && matches.length < FEED_PAGE_SIZE; page += 1) {
    const rows = await fetchFeedPage(buildFeedArgs({ before: cursor, author }));
    if (!rows.length) break;
    matches.push(...filterPostsByTag(rows, wanted));
    cursor = rows.at(-1);
    if (rows.length < FEED_PAGE_SIZE) break;
  }
  return matches.slice(0, FEED_PAGE_SIZE);
}

/** Resolve one public post by stable permalink, even when outside the feed page. */
export async function getPublicSocialPost(id) {
  const valid = typeof id === "string" && id.length <= 136 &&
    (/^post-[0-9a-fA-F-]{36}$/.test(id) || /^archive-[A-Za-z0-9_-]{1,128}$/.test(id));
  if (!valid) return null;
  const { data, error } = await authClient().rpc("ifund_public_social_post", { p_post: id });
  if (error) throw new Error("Community post could not be loaded.");
  if (!Array.isArray(data) || data.length > 1) throw new Error("Unexpected community post response.");
  return data[0] || null;
}
