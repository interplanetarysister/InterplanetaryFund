import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Heart, MessageCircle, Share2 } from "lucide-react";
import PlanetButton from "@/components/planets/PlanetButton";
import { useAuthSession } from "@/hooks/useAuthSession";
import { getPostLikes, likePost, readReplies, replyToPost } from "@/lib/socialCommunity";
import { campaignShareText, campaignShareUrl, publicShareOrigin, shareWithImage } from "@/lib/campaignShare";
import { isNativeBundle, shareWithDevice } from "@/lib/nativeApi";
import { captionWithDonationLink } from "@/lib/donationPage.mjs";
import { plural } from "@/lib/plural.mjs";

// Real feed actions only, shared by Posts campaign cards and Orbit
// Shorts. Member posts have like/reply backends (ifund_social_* RPCs);
// campaigns have no like/comment backend, so campaign cards get the
// actions that do exist — Donate, Planet upvote, device Share, and
// Discuss (a Social post linking the campaign) — never a fake count.

async function shareFeedLink({ title, text, url, imageUrl = "" }) {
  const origin = publicShareOrigin(window.location.origin);
  const data = { title, text, url };
  if (isNativeBundle()) {
    try { await shareWithDevice(data); return "shared"; }
    catch (error) {
      if (error?.name === "AbortError" || /cancel/i.test(String(error?.message || ""))) return "cancelled";
    }
  } else if (typeof navigator.share === "function") {
    try { await shareWithImage({ ...data, imageUrl, origin }); return "shared"; }
    catch (error) {
      if (error?.name === "AbortError" || /cancel/i.test(String(error?.message || ""))) return "cancelled";
    }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); return "copied"; }
  catch { window.prompt("Copy this link:", `${text}\n${url}`); return "copied"; }
}

const btn = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500/60 px-4 font-semibold";
const primaryBtn = "inline-flex min-h-11 items-center rounded-xl bg-cyan-400 px-4 font-semibold text-slate-950";

export function CampaignFeedActions({ campaignId, title, description = "", image = "", planetCount, onPlanetCount, showView = true }) {
  const [notice, setNotice] = useState("");
  if (!campaignId) return null;
  const href = `/campaign/${encodeURIComponent(campaignId)}`;
  async function share() {
    const origin = publicShareOrigin(window.location.origin);
    const result = await shareFeedLink({
      title: title || "Interplanetary Fund campaign",
      text: campaignShareText({ title, summary: description }),
      url: campaignShareUrl(campaignId, origin),
      imageUrl: image || "",
    });
    setNotice(result === "copied" ? "Campaign link copied — paste it where you want to share." : "");
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <Link to={href} className={primaryBtn}>Donate</Link>
      {showView && <Link to={href} className={btn}>View campaign</Link>}
      <PlanetButton type="campaign" id={campaignId} count={planetCount} onCount={onPlanetCount} />
      <button type="button" onClick={share} className={btn}><Share2 size={17} aria-hidden="true" /> Share</button>
      <Link to={`/social?shareCampaign=${encodeURIComponent(campaignId)}`} className={btn}
        title="Start a public Social post linking this campaign">
        <MessageCircle size={17} aria-hidden="true" /> Discuss
      </Link>
    </div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </div>;
}

export function CommunityFeedActions({ item }) {
  const { user } = useAuthSession();
  const repliesId = useId();
  const postId = item.postId || null;
  const [liked, setLiked] = useState(false);
  const [count, setCount] = useState(0);
  const [working, setWorking] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replies, setReplies] = useState([]);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!postId) return;
    let active = true;
    const probe = { id: postId.startsWith("archive-") ? postId : `post-${postId}` };
    getPostLikes([probe]).then(data => {
      const row = data[postId];
      if (active && row) { setLiked(row.liked); setCount(row.count); }
    }).catch(() => {});
    return () => { active = false; };
  }, [postId]);

  async function toggleLike() {
    if (!postId || !user || working) return;
    setWorking(true); setError("");
    try { await likePost(postId, !liked); setCount(n => Math.max(0, n + (liked ? -1 : 1))); setLiked(v => !v); }
    catch (cause) { setError(cause.message); }
    finally { setWorking(false); }
  }
  async function showReplies() {
    setReplyOpen(v => !v);
    if (!replyOpen && postId) {
      try { setReplies(await readReplies(postId)); }
      catch (cause) { setError(cause.message); }
    }
  }
  async function sendReply(event) {
    event.preventDefault();
    if (!postId || working || !reply.trim()) return;
    setWorking(true); setError("");
    try { await replyToPost(postId, reply); setReply(""); setReplies(await readReplies(postId)); }
    catch (cause) { setError(cause.message); }
    finally { setWorking(false); }
  }
  async function share() {
    const origin = publicShareOrigin(window.location.origin);
    const text = item.donateHref
      ? captionWithDonationLink(item.body || item.description || "", `${origin}${item.donateHref}`)
      : (item.body || item.description || "");
    const result = await shareFeedLink({
      title: "Interplanetary Fund community update", text,
      url: `${origin}${item.href}`,
    });
    setNotice(result === "copied" ? "Post link copied — paste it where you want to share." : "");
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {item.donateHref && <Link to={item.donateHref} className={primaryBtn}>Donate</Link>}
      {postId && <button type="button" disabled={!user || working} aria-pressed={liked} onClick={toggleLike}
        className={`${btn} disabled:opacity-50`}>
        <Heart size={17} fill={liked ? "currentColor" : "none"} aria-hidden="true" /> {plural(count, "Like")}
      </button>}
      {postId && !String(postId).startsWith("archive-") && <PlanetButton type="post" id={postId} />}
      {postId && <button type="button" aria-expanded={replyOpen} aria-controls={repliesId} onClick={showReplies} className={btn}>
        <MessageCircle size={17} aria-hidden="true" /> Replies
      </button>}
      <button type="button" onClick={share} className={btn}><Share2 size={17} aria-hidden="true" /> Share</button>
      <Link to={item.href} className={btn}>View community post</Link>
    </div>
    {!user && postId && <p className="text-sm">
      <Link className="underline" to={`/login?returnTo=${encodeURIComponent("/social?tab=shorts")}`}>Sign in</Link> to like or reply.
    </p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    {replyOpen && <div id={repliesId} className="max-h-56 space-y-3 overflow-y-auto rounded-xl border border-slate-500/50 p-3">
      <h4 className="font-semibold">Public discussion</h4>
      {replies.map(entry => <p key={entry.id} className="break-words text-sm">
        <strong>{entry.display_name || "IFund member"}:</strong> {entry.body}
      </p>)}
      {!replies.length && <p className="text-sm opacity-80">No replies yet.</p>}
      {user ? <form onSubmit={sendReply} className="flex flex-wrap gap-2">
        <input aria-label="Public reply" maxLength={1000} required value={reply} onChange={e => setReply(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-500/60 bg-transparent px-3" placeholder="Join the discussion…" />
        <button type="submit" disabled={working || !reply.trim()} className={`${primaryBtn} disabled:opacity-50`}>Reply</button>
      </form> : <Link className="underline" to={`/login?returnTo=${encodeURIComponent("/social?tab=shorts")}`}>Sign in to reply</Link>}
    </div>}
  </div>;
}
