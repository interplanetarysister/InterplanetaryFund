import { useEffect, useId, useState } from "react";
import { publicShareOrigin, shareWithImage } from "@/lib/campaignShare";
import { isNativeBundle, shareWithDevice } from "@/lib/nativeApi";
import { Link } from "react-router-dom";
import { Heart, MessageCircle, Flag, Share2 } from "lucide-react";
import { Image } from "@/components/ui/image";
import { ShortsVideo } from "@/pages/OrbitShorts";
import { publicMediaDirectSources, resolvePublicMediaUrl, videoFromText, videoFromUrl } from "@/lib/videoLinks.js";
import { getPostLikes, likePost, nativePostId, reportPost, readReplies, replyToPost } from "@/lib/socialCommunity";
import { splitHashtags } from "@/lib/socialPosts.js";
import { useAuthSession } from "@/hooks/useAuthSession";
import PlanetButton, { PlanetFeatureButton } from "@/components/planets/PlanetButton";
import { getPlanetCounts, planetTargetForEntry } from "@/lib/planetApi";
import { plural } from "@/lib/plural.mjs";
import { captionWithDonationLink, donationCtaForEntry } from "@/lib/donationPage.mjs";

const SOURCE_LABELS = Object.freeze({ bluesky: "Bluesky", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", twitter: "X", x: "X", youtube: "YouTube", reddit: "Reddit", linkedin: "LinkedIn" });

function safeExternalUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href : null;
  } catch { return null; }
}

async function sharePost(post) {
  const origin = publicShareOrigin(window.location.origin);
  const url = `${origin}/social/post/${encodeURIComponent(post.id)}`;
  const cta = donationCtaForEntry(post, origin);
  const text = cta ? captionWithDonationLink(post.body, cta.url) : post.body;
  const data = { title: "Interplanetary Fund community update", text, url };
  if (isNativeBundle()) {
    try { await shareWithDevice(data); return; }
    catch (error) {
      if (error?.name === "AbortError" || /cancel/i.test(String(error?.message || ""))) return;
    }
  } else if (typeof navigator.share === "function") {
    try {
      // Attach the post's image when supported; link preview carries the
      // same image via server-injected og:image either way.
      const media = safeExternalUrl(resolvePublicMediaUrl(post.media_url, window.location.origin));
      await shareWithImage({ ...data, imageUrl: media || "", origin });
      return;
    }
    catch (error) {
      if (error?.name === "AbortError" || /cancel/i.test(String(error?.message || ""))) return;
    }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); }
  catch { window.prompt("Copy this community update:", `${text}\n${url}`); }
}

function SocialItem({ post, likes, onHidden, user, planetCount = 0, onPlanetCount }) {
  const id = nativePostId(post);
  const descriptionId=useId();
  const externalUrl = safeExternalUrl(post.external_url);
  // Attached library media arrives as a same-origin public path; resolve
  // it against this origin and approve only that route as a direct source.
  const origin = typeof window !== "undefined" ? window.location.origin : "https://interplanetaryfund.com";
  const resolvedMediaUrl = resolvePublicMediaUrl(post.media_url, origin);
  const mediaUrl = safeExternalUrl(resolvedMediaUrl);
  const mediaVideo = videoFromUrl(resolvedMediaUrl, { directSources: publicMediaDirectSources(origin) });
  const video = mediaVideo || videoFromText(post.body) || videoFromUrl(post.external_url);
  const likeId = id || (post.id?.startsWith("archive-") ? post.id : null);
  const discussionId = likeId;
  const [liked, setLiked] = useState(likes?.liked || false);
  const [count, setCount] = useState(likes?.count || 0);
  const [working, setWorking] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [replies, setReplies] = useState([]);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setLiked(likes?.liked || false); setCount(likes?.count || 0); }, [likes?.liked, likes?.count]);

  async function toggleLike() {
    if (!likeId || !user || working) return;
    setWorking(true); setError("");
    try { await likePost(likeId, !liked); setCount(n => Math.max(0,n + (liked ? -1 : 1))); setLiked(v => !v); }
    catch (cause) { setError(cause.message); }
    finally { setWorking(false); }
  }
  async function submitReport(event) {
    event.preventDefault();
    if ((!id && !post.id?.startsWith("archive-")) || !user || working) return;
    setWorking(true); setError("");
    try { await reportPost(id || post.id, reason); setReportOpen(false); onHidden?.(post.id); }
    catch (cause) { setError(cause.message); }
    finally { setWorking(false); }
  }
  async function showReplies() {
    setReplyOpen(v => !v);
    if (!replyOpen && discussionId) {
      try { setReplies(await readReplies(discussionId)); }
      catch (cause) { setError(cause.message); }
    }
  }
  async function sendReply(event) {
    event.preventDefault();
    if (!discussionId || working || !reply.trim()) return;
    setWorking(true); setError("");
    try { await replyToPost(discussionId, reply); setReply(""); setReplies(await readReplies(discussionId)); }
    catch (cause) { setError(cause.message); }
    finally { setWorking(false); }
  }

  return <article id={`post-${post.id}`} className="ifund-interactive-card ifund-social-card space-y-3 rounded-2xl border border-border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p className="min-w-0 break-words font-semibold">
        {post.profile_id
          ? <Link className="text-primary underline" to={`/u/${post.profile_id}`}>{post.display_name || "IFund member"}</Link>
          : post.display_name || "IFund member"}
        {Object.hasOwn(SOURCE_LABELS, post.source_platform || "") && <span className="ml-2 font-normal text-muted-foreground">via {SOURCE_LABELS[post.source_platform]}</span>}
      </p>
      {post.posted_at && <time className="text-xs text-muted-foreground" dateTime={post.posted_at}>{new Date(post.posted_at).toLocaleDateString()}</time>}
    </div>
    {(post._featured || post._repeat) && <p className="text-xs font-semibold uppercase tracking-wide text-primary">{post._featured ? "Featured" : "Climbing"}</p>}
    <p id={descriptionId} className="whitespace-pre-wrap break-words">{splitHashtags(post.body).map((segment, index) => segment.tag
      ? <Link key={index} className="text-primary underline" to={`/social?tag=${encodeURIComponent(segment.tag)}`}>{segment.text}</Link>
      : <span key={index}>{segment.text}</span>)}</p>
    {video && <div className="mx-auto max-w-[240px] overflow-hidden rounded-xl" aria-label="Video shared with this post">
      <ShortsVideo key={post.id+":"+video.src} descriptionId={descriptionId} item={{ id: "post-"+post.id, kind:"Community", title: post.body?.slice(0, 160) || "Public video", video }} />
    </div>}
    {mediaUrl && /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(mediaUrl) && <audio controls preload="metadata" src={mediaUrl} className="w-full" aria-label="Audio shared with this post" />}
    {mediaUrl && !mediaVideo && !/\.(mp3|wav|ogg|m4a)(\?|$)/i.test(mediaUrl) && <Image src={mediaUrl} fittingType="fit" alt="Image shared with this post" loading="lazy"
      className="max-h-72 w-full rounded-xl object-contain" />}
    {externalUrl && <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-primary underline">View original post</a>}
    <div className="flex flex-wrap items-center gap-4 border-t border-border pt-3 text-sm">
      {likeId && <button type="button" disabled={!user || working} aria-pressed={liked} onClick={toggleLike} className="ifund-interactive inline-flex min-h-11 items-center gap-2 text-primary disabled:opacity-50"><Heart size={17} fill={liked ? "currentColor" : "none"} aria-hidden="true" /> {plural(count, "Like")}</button>}
      {id && <PlanetButton type="post" id={id} count={planetCount} onCount={onPlanetCount} />}
      {discussionId && <button type="button" aria-expanded={replyOpen} aria-controls={descriptionId+"-replies"} onClick={showReplies} className="ifund-interactive inline-flex min-h-11 items-center gap-2 text-primary"><MessageCircle size={17} aria-hidden="true" /> Replies</button>}
      {donationCtaForEntry(post, origin) && <Link className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground" to={donationCtaForEntry(post, origin).href}>Donate</Link>}
      <button type="button" className="ifund-interactive inline-flex min-h-11 items-center gap-2 text-primary" onClick={() => sharePost(post)}><Share2 size={17} aria-hidden="true" /> Share</button>
      {post.profile_id && <Link className="inline-flex min-h-11 items-center text-primary underline" to={`/u/${post.profile_id}`}>View member</Link>}
      {id && user && post.profile_id === user.id && <PlanetFeatureButton type="post" id={id} />}
      {(id || post.id?.startsWith("archive-")) && user && <button type="button" aria-expanded={reportOpen} aria-controls={descriptionId+"-report"} onClick={() => setReportOpen(v => !v)} className="ml-auto inline-flex min-h-11 items-center gap-1 text-muted-foreground"><Flag size={16} aria-hidden="true" /> Report</button>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {reportOpen && <form id={descriptionId+"-report"} onSubmit={submitReport} className="space-y-2 rounded-xl border border-border p-3">
      <label htmlFor={`report-${post.id}`} className="block text-sm font-medium">Why are you reporting this post?</label>
      <textarea id={`report-${post.id}`} required minLength={15} maxLength={1500} rows={3} value={reason} onChange={e => setReason(e.target.value)}
        className="w-full rounded-lg border border-input bg-background p-3" />
      <p className="text-xs text-muted-foreground">Reports temporarily hide the post pending an administrator review. Misuse may be restricted.</p>
      <div className="flex gap-2"><button type="submit" disabled={working || reason.trim().length < 15} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">Submit report</button>
        <button type="button" onClick={() => setReportOpen(false)} className="rounded-lg border px-4 py-2">Cancel</button></div>
    </form>}
    {replyOpen && <div id={descriptionId+"-replies"} className="space-y-3 rounded-xl border border-border p-3">
      <h3 className="font-semibold">Public discussion</h3>
      {replies.map(item => <div key={item.id} className="flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 break-words text-sm"><strong>{item.display_name || "IFund member"}:</strong> {item.body}</p><PlanetButton type="thread" id={item.id} /></div>)}
      {!replies.length && <p className="text-sm text-muted-foreground">No replies yet.</p>}
      {user ? <form onSubmit={sendReply} className="flex flex-wrap gap-2">
        <input aria-label="Public reply" maxLength={1000} required value={reply} onChange={e => setReply(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3" placeholder="Join the discussion…" />
        <button type="submit" disabled={working || !reply.trim()} className="rounded-lg bg-primary px-4 text-primary-foreground disabled:opacity-50">Reply</button>
      </form> : <Link className="text-primary underline" to="/login?returnTo=%2Fsocial">Sign in to reply</Link>}
    </div>}
  </article>;
}

function PublicCampaignVideoCard({ item, planetCount = 0, onPlanetCount }) {
  return <article className="ifund-interactive-card ifund-social-card space-y-3 rounded-2xl border border-border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="font-semibold">{item._featured ? "Featured campaign" : "Public campaign"}</span>
      {item.posted_at && <time className="text-xs text-muted-foreground" dateTime={item.posted_at}>{new Date(item.posted_at).toLocaleDateString()}</time>}
    </div>
    <h2 className="text-xl font-semibold">{item.title}</h2>
    {item.description && <p className="break-words text-sm text-muted-foreground">{item.description}</p>}
    {item.video && <div className="mx-auto max-w-[240px] overflow-hidden rounded-xl">
      <ShortsVideo item={{ id: item.id, title: item.title, video: item.video }} />
    </div>}
    {item.image && <Image src={item.image} fittingType="fit" alt={`Cover image for ${item.title}`} loading="lazy" className="max-h-72 w-full rounded-xl object-contain" />}
    <div className="flex flex-wrap items-center gap-4">
      <Link to={item.href} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground">
        Donate
      </Link>
      <Link to={item.href} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 font-semibold text-primary">
        View campaign
      </Link>
      <PlanetButton type="campaign" id={String(item.id).replace(/^campaign-/, "")} count={planetCount} onCount={onPlanetCount} />
    </div>
  </article>;
}

export default function SocialPostList({ posts, onHidden }) {
  const { user } = useAuthSession();
  const [likes, setLikes] = useState({});
  const [planetCounts, setPlanetCounts] = useState({});
  useEffect(() => {
    let active = true;
    getPlanetCounts(posts.map(planetTargetForEntry).filter(Boolean))
      .then(data => { if (active) setPlanetCounts(data); });
    return () => { active = false; };
  }, [posts]);
  const countFor = (post) => { const t = planetTargetForEntry(post); return t ? (planetCounts[`${t.type}:${t.id}`] || 0) : 0; };
  const setCountFor = (post) => (n) => { const t = planetTargetForEntry(post);
    if (t) setPlanetCounts(prev => ({ ...prev, [`${t.type}:${t.id}`]: n })); };
  useEffect(() => {
    let active = true;
    getPostLikes(posts.filter(post => post.type !== "campaign-media")).then(data => { if (active) setLikes(data); }).catch(() => { if (active) setLikes({}); });
    return () => { active = false; };
  }, [posts]);
  return posts.map(post => post.type === "campaign-media"
    ? <PublicCampaignVideoCard key={post._repeat ? `${post.id}-repeat` : post.id} item={post} planetCount={countFor(post)} onPlanetCount={setCountFor(post)} />
    : <SocialItem key={post._repeat ? `${post.id}-repeat` : post.id} post={post} user={user} likes={likes[nativePostId(post) || post.id]} onHidden={onHidden} planetCount={countFor(post)} onPlanetCount={setCountFor(post)} />);
}
