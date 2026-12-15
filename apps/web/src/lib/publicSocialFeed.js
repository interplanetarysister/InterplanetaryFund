import { authClient } from "@/api/auth";
import { extractHashtags, normalizeTag } from "@/lib/socialPosts.js";

export const FEED_PAGE_SIZE = 24;

// The #ifund tag migration (20261202000000) is applied live — verified
// 2026-12-14: the ifund_public_social_feed RPC accepts p_tag and returns
// only posts carrying that stored tag. Send the normalized tag (no "#",
// lowercase) or null for the unfiltered feed; an empty string or a
// "#"-prefixed value matches nothing server-side, so normalization here
// is load-bearing. Server-side filtering replaces the interim
// client-side page walk, which silently missed tagged posts older than
// the pages it scanned and broke tag-feed pagination cursors.
export function buildFeedArgs({ before, author, tag } = {}) {
  return {
    p_before: before?.posted_at || null,
    p_before_id: before?.id || null,
    p_author: author || null,
    p_tag: normalizeTag(tag),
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
  return fetchFeedPage(buildFeedArgs({ before, author, tag }));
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
