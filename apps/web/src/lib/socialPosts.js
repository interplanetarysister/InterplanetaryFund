import { verifyAccountLifecycle } from "./accountLifecycle.js";
import { isVerifiedEmailUser } from "./verifiedEmailUser.js";

// Community posting rules. The Worker's `worker/communityWrites.js` already
// enforces these server-side, but `/social` and `/community` post straight to
// PostgREST from the browser, and the `ifund_posts_insert` policy only checks
// `author_id = auth.uid()`. So a suspended or unconfirmed account could post.
// These checks make the browser path agree with the Worker path; RLS stays the
// real boundary.
export const MAX_POST_LENGTH = 2000;

// Hashtag rule, shared with the database trigger in
// supabase/migrations/20261202000000_ifund_social_post_tags.sql (which stays
// authoritative for what is stored and filtered): # followed by 1-50
// [A-Za-z0-9_], lowercased, deduped, capped at the alphabetically-first 10.
export const MAX_POST_TAGS = 10;
const HASHTAG = /#([A-Za-z0-9_]{1,50})/g;

/** Tags found in a post body, in the same sorted, capped form the database stores. */
export function extractHashtags(body) {
  if (typeof body !== "string") return [];
  const found = new Set();
  for (const match of body.matchAll(HASHTAG)) found.add(match[1].toLowerCase());
  return [...found].sort().slice(0, MAX_POST_TAGS);
}

/** Normalize a ?tag= value to the stored tag form, or null when it is not a tag. */
export function normalizeTag(value) {
  if (typeof value !== "string") return null;
  const tag = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,50}$/.test(tag) ? tag : null;
}

/**
 * Split a post body into plain-text and hashtag segments for rendering.
 * Tag segments carry the tag name without the leading #; plain segments
 * carry tag: null. Order and exact text are preserved.
 */
export function splitHashtags(body) {
  if (typeof body !== "string" || body.length === 0) return [];
  const segments = [];
  let last = 0;
  for (const match of body.matchAll(HASHTAG)) {
    if (match.index > last) segments.push({ text: body.slice(last, match.index), tag: null });
    segments.push({ text: match[0], tag: match[1].toLowerCase() });
    last = match.index + match[0].length;
  }
  if (last < body.length) segments.push({ text: body.slice(last), tag: null });
  return segments;
}

/** Trimmed post body, or null when it is empty or over the limit. */
export function validatePostBody(raw) {
  if (typeof raw !== "string") return null;
  const body = raw.trim();
  if (body.length < 1 || body.length > MAX_POST_LENGTH) return null;
  return body;
}

/** Only a provider-confirmed email on a live account may post. */
export async function canMemberPost(client, user) {
  if (!isVerifiedEmailUser(user)) {
    return { ok: false, message: "Confirm your email address before posting." };
  }
  const lifecycle = await verifyAccountLifecycle(client, user);
  return lifecycle.ok ? { ok: true } : { ok: false, message: lifecycle.message };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function publishPost(client, user, raw, mediaId = null) {
  const gate = await canMemberPost(client, user);
  if (!gate.ok) throw new Error(gate.message);
  const body = validatePostBody(raw);
  if (body === null) throw new Error(`Posts must be 1–${MAX_POST_LENGTH} characters.`);
  if (mediaId !== null && (typeof mediaId !== "string" || !UUID.test(mediaId))) {
    throw new Error("The attached media could not be verified.");
  }
  // Ownership and kind are enforced again at the database boundary by the
  // ifund_guard_social_post_media trigger; this client only forwards the
  // opaque library id the member picked from their own library.
  const { data, error } = await client.from("ifund_posts")
    .insert({ author_id: user.id, body, ...(mediaId ? { media_id: mediaId } : {}) })
    .select("id,author_id,body,media_id,created_at")
    .single();
  if (error || data?.author_id !== user.id || typeof data?.body !== "string" ||
      (mediaId && data?.media_id !== mediaId)) {
    throw new Error("Your post was not published. Please try again.");
  }
  return data;
}
