import "@/styles-sacred-social.css";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getCampaignDetail, listPublicVideoCampaigns } from "@/api/publicData";
import { unifiedSocialEntries } from "@/lib/unifiedSocialFeed.js";
import { publicShareOrigin } from "@/lib/campaignShare";
import { getPublishedStory, getFinalPublication } from "@/lib/editorial";
import { authClient } from "@/api/auth";
import { useAuthSession } from "@/hooks/useAuthSession";
import { canMemberPost, publishPost, MAX_POST_LENGTH, extractHashtags, normalizeTag } from "@/lib/socialPosts.js";
import { FEED_PAGE_SIZE, listPublicPosts } from "@/lib/publicSocialFeed";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";
import { useEnumParam } from "@/hooks/useUrlState";
import SocialPostList from "@/components/SocialPostList";
import CommunityDirectory from "@/components/community/CommunityDirectory";
import OrbitShorts from "@/pages/OrbitShorts";
import Blogs from "@/pages/Blogs";
import { loadServerSocialDraft, saveServerSocialDraft, clearServerSocialDraft } from "@/lib/socialCommunity";
import { listMyMedia, uploadMyMedia, validateLibraryFile } from "@/api/memberMedia";
import MediaLibraryLink, { MediaKindIcon } from "@/components/media/MediaLibraryLink";
import { socialComposeTargets } from "@/lib/socialComposeTargets.mjs";
import { mergeCarryCaption } from "@/lib/donationPage.mjs";
import PlanetLeaderboard from "@/components/planets/PlanetLeaderboard";
import { getActiveFeatured, getPlanetCounts, planetTargetForEntry } from "@/lib/planetApi";
import { rankFeed, chronologicalFeed } from "@/lib/planets.mjs";
import { myFriends } from "@/lib/socialCommunity";
import HubbleArt from "@/components/cosmic/HubbleArt";

// Sprint 8 (2026-11-25): IFund Social tabs (40-page list). Posts, Shorts,
// Stories and News live on this one page; /blogs and /news redirect here
// (see App.jsx). Stories renders the existing Blogs list and News renders
// its news variant — both fetch their own data, so this page adds no
// editorial fetching. Pattern follows MediaStudio/AgentsTeam: tab state
// lives in the URL (?tab=stories) so tabs are deep-linkable.
const SOCIAL_FEED_TABS = Object.freeze([
  { id: "posts", label: "Posts" },
  { id: "shorts", label: "Shorts" },
  { id: "stories", label: "Stories" },
  { id: "news", label: "News" },
]);

// Unknown or missing ?tab= values fall back to the Posts feed and are
// normalized away by useEnumParam (B4).

export default function SocialFeedPage({ community = false }) {
  const [posts, setPosts] = useState([]);
  const [campaignVideos, setCampaignVideos] = useState([]);
  const [campaignFeedError, setCampaignFeedError] = useState(false);
  const [params, setParams] = useSearchParams();
  // B4: shared tab pattern — switching pushes history (Back returns to
  // the previous tab), compose params/hash are preserved, and invalid
  // ?tab= values are normalized away with a replace.
  const [tab, setTab] = useEnumParam({ param: "tab", allowed: SOCIAL_FEED_TABS, fallback: "posts" });
  // ?tag= filters the Posts feed to one hashtag, validated to the stored
  // tag form; anything else is ignored. Campaign videos carry no tags and
  // are left out while a tag filter is active, so "Showing #x" stays true.
  const tag = normalizeTag(params.get("tag"));
  // Tag filter state also lives in the URL with history push, so Back
  // returns to the unfiltered feed; compose params are preserved.
  function setTag(next) {
    const nextParams = new URLSearchParams(params);
    if (next) nextParams.set("tag", next);
    else nextParams.delete("tag");
    setParams(nextParams);
  }
  const { user, status } = useAuthSession();
  const rawTimeline = useMemo(() => unifiedSocialEntries(posts, community || tag ? [] : campaignVideos), [posts, campaignVideos, community, tag]);
  const [feedMode, setFeedMode] = useEnumParam({ param: "feed", allowed: [{id:"foryou"},{id:"following"}], fallback: "foryou" });
  const [planetSignals, setPlanetSignals] = useState({});
  const [featuredIds, setFeaturedIds] = useState(new Set());
  const [friendIds, setFriendIds] = useState(null);
  useEffect(() => {
    let active = true;
    getPlanetCounts(rawTimeline.map(planetTargetForEntry).filter(Boolean)).then(counts => {
      if (!active) return;
      const signals = {};
      for (const entry of rawTimeline) { const t = planetTargetForEntry(entry);
        if (t) signals[entry.id] = { planets: counts[`${t.type}:${t.id}`] || 0 }; }
      setPlanetSignals(signals);
    });
    getActiveFeatured().then(rows => { if (active)
      setFeaturedIds(new Set(rows.map(r => r.type === "campaign" ? `campaign-${r.id}` : `post-${r.id}`))); });
    return () => { active = false; };
  }, [rawTimeline]);
  useEffect(() => {
    if (!user || feedMode !== "following") return;
    let active = true;
    myFriends().then(rows => { if (active)
      setFriendIds(new Set((rows || []).map(r => r.member_id || r.id).filter(Boolean))); })
      .catch(() => { if (active) setFriendIds(new Set()); });
    return () => { active = false; };
  }, [user, feedMode]);
  const timeline = useMemo(() => {
    if (community || tag) return rawTimeline;
    if (feedMode === "following") {
      const mine = new Set([...(friendIds || []), user?.id].filter(Boolean));
      return chronologicalFeed(rawTimeline.filter(e => e.profile_id && mine.has(e.profile_id)));
    }
    return rankFeed(rawTimeline, planetSignals, { featuredIds });
  }, [rawTimeline, community, tag, feedMode, friendIds, user?.id, planetSignals, featuredIds]);
  // The Posts feed is the default view. The community variant has no
  // tablist (as before), so its feed is never wrapped as a tab panel.
  const showFeed = community || tab === "posts";
  const postsPanelProps = community
    ? {}
    : { role: "tabpanel", id: "social-panel-posts", "aria-labelledby": "social-tab-posts" };
  // One tablist shared by the Shorts branch and the main return. Four
  // min-h-11 (44px) buttons in a wrapping row: no horizontal overflow at
  // 320px, and the active/inactive pairing matches AgentsTeam
  // (bg-primary/text-primary-foreground vs bg-card) for contrast.
  const socialTabList = (
    <div role="tablist" aria-label="Social feed views" className="ifund-tabbar" onKeyDown={(e)=>handleTablistKeyDown(e,setTab)}>
      {SOCIAL_FEED_TABS.map((item, index) => (
        <button key={item.id} type="button" role="tab" id={`social-tab-${item.id}`} data-tab-id={item.id} tabIndex={tab === item.id ? 0 : -1}
          aria-selected={tab === item.id} aria-controls={`social-panel-${item.id}`}
          className={`ifund-interactive ifund-hub-tab min-h-11 rounded-xl border px-4 py-2 font-semibold ${tab === item.id ? "bg-primary text-primary-foreground" : "bg-card"}`}
          onClick={() => setTab(item.id)}>
          {index + 1}. {item.label}
        </button>
      ))}
    </div>
  );
  const campaignToShare = params.get("shareCampaign");
  // Carry-over from Media Studio Post: ?attachMedia=<library id>&caption=
  // attaches that exact video/image/audio and prefills the caption.
  const attachMediaId = params.get("attachMedia");
  const carryCaption = params.get("caption");
  const sharingUpdate = params.get("kind") === "update";
  const storyToShare = params.get("shareStory");
  const publicationToShare = params.get("sharePublication");
  const [hasMore, setHasMore] = useState(false);
  const [canPost, setCanPost] = useState(false);
  const [body, setBody] = useState("");
  const detectedTags = useMemo(() => extractHashtags(body), [body]);
  const [shareSuggestion, setShareSuggestion] = useState("");
  // Title of the story/publication the visitor came to discuss, so the
  // signed-out gate can name it instead of dead-ending generically.
  const [discussContext, setDiscussContext] = useState(null);
  const draftKey = user?.id ? `ifund-social-draft:${user.id}` : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedError, setFeedError] = useState("");
  const [publishError, setPublishError] = useState("");
  const [notice, setNotice] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachError, setAttachError] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryPanelId = useId();
  const [libraryItems, setLibraryItems] = useState(null);

  const load = useCallback(async (before) => {
    setLoading(true);
    setFeedError("");
    try {
      const data = await listPublicPosts({ before, tag });
      setPosts(previous => before ? [...previous, ...data] : data);
      setHasMore(data.length === FEED_PAGE_SIZE);
    } catch {
      setFeedError("Posts could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [tag]);

  useEffect(() => {
    let active = true;
    setCanPost(false);
    if (user) Promise.resolve().then(() => canMemberPost(authClient(), user))
      .then(gate => { if (active) setCanPost(gate.ok); })
      .catch(() => { if (active) setCanPost(false); });
    return () => { active = false; };
  }, [user]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (community) return;
    let active = true;
    listPublicVideoCampaigns({ limit: 150 }).then(items => {
      if (active) { setCampaignVideos(items); setCampaignFeedError(false); }
    }).catch(() => { if (active) setCampaignFeedError(true); });
    return () => { active = false; };
  }, [community]);

  const lastDraftKey = useRef(null);
  useEffect(() => {
    if (!draftKey) { if (lastDraftKey.current) setBody(""); lastDraftKey.current = null; return; }
    let stored = "";
    try { stored = localStorage.getItem(draftKey) || ""; } catch { stored = ""; }
    // Session resolves after mount: restoring the saved draft must not
    // wipe a studio carry-over caption that already landed — merge it
    // onto the saved draft (donation link exactly once). An account
    // switch still replaces the previous account's draft outright.
    const switched = lastDraftKey.current && lastDraftKey.current !== draftKey;
    lastDraftKey.current = draftKey;
    if (attachMediaId && carryCaption)
      setBody(() => mergeCarryCaption(stored, carryCaption, MAX_POST_LENGTH));
    else if (switched)
      setBody(stored);
    else
      setBody(previous => previous || stored);
  }, [draftKey, attachMediaId, carryCaption]);

  useEffect(() => {
    const id = campaignToShare;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    let active = true;
    setShareSuggestion("");
    getCampaignDetail(id).then(async campaign => {
      if (!active || !campaign) return;
      let ownerUpdate = false;
      if (sharingUpdate && user) {
        try {
          const { data, error } = await authClient().rpc("ifund_member_owns_active_campaign", { p_campaign: campaign.id });
          ownerUpdate = !error && data === true;
        } catch { /* Never imply ownership without verification */ }
      }
      if (!active) return;
      const url = `${publicShareOrigin(window.location.origin)}/campaign/${encodeURIComponent(campaign.id)}`;
      const intro = ownerUpdate ? `Campaign update: ${campaign.title}\n\n` : `Support ${campaign.title} on Interplanetary Fund!\n`;
      const suggested = `${intro}${url}`.slice(0, MAX_POST_LENGTH);
      setShareSuggestion(suggested);
      setBody(previous => previous || suggested);
    }).catch(() => {});
    return () => { active = false; };
  }, [campaignToShare, sharingUpdate, user?.id]);

  async function shareDraftExternally() {
    if (!body.trim()) return;
    const payload = { title: "Interplanetary Fund update", text: body.trim() };
    if (navigator.share) {
      try { await navigator.share(payload); setNotice("Your device accepted the share request. Check the destination before assuming it was published."); }
      catch (cause) { if (cause?.name !== "AbortError") setPublishError("External share was not completed."); }
      return;
    }
    try {
      await navigator.clipboard.writeText(body.trim());
      setNotice("Draft copied. Paste and publish it manually in the account you choose.");
    } catch {
      setPublishError("Copy was unavailable on this device.");
    }
  }

  useEffect(() => {
    const id = storyToShare;
    if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    let active = true;
    getPublishedStory(id).then(story => {
      if (!active || !story) return;
      setDiscussContext({ title: story.title, href: `/blogs/${encodeURIComponent(story.id)}` });
      const url = `${publicShareOrigin(window.location.origin)}/blogs/${encodeURIComponent(story.id)}`;
      setBody(previous => previous || `Let's discuss: ${story.title}\n${url}`.slice(0,MAX_POST_LENGTH));
    }).catch(() => {});
    return () => { active = false; };
  }, [storyToShare]);

  useEffect(() => {
    const id = publicationToShare;
    if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    let active = true;
    getFinalPublication(id).then(item => {
      if (!active || !item) return;
      setDiscussContext({ title: item.title, href: `/publications/${encodeURIComponent(item.id)}` });
      const url = `${publicShareOrigin(window.location.origin)}/publications/${encodeURIComponent(item.id)}`;
      setBody(previous => previous || `Discuss this IFund update: ${item.title}\n${url}`.slice(0,MAX_POST_LENGTH));
    }).catch(() => {});
    return () => { active = false; };
  }, [publicationToShare]);

  useEffect(() => {
    if (!draftKey || !canPost) return;
    let active = true;
    loadServerSocialDraft().then(saved => {
      if (!active || !saved) return;
      setBody(previous => {
        if (!previous) return saved;
        // Carry-over landed before the account draft: append its
        // caption (with donation link) to that draft, not instead of it.
        if (attachMediaId && carryCaption && previous.trim() === carryCaption.trim())
          return mergeCarryCaption(saved, carryCaption, MAX_POST_LENGTH);
        return previous;
      });
    }).catch(() => {});
    return () => { active = false; };
  }, [draftKey, canPost, attachMediaId, carryCaption]);

  useEffect(() => {
    if (!carryCaption) return;
    // Studio Post carry-over (attachMedia): append its caption — with
    // the donation link — to an existing draft instead of dropping it,
    // unless that link is already in the draft.
    if (attachMediaId)
      setBody(previous => mergeCarryCaption(previous, carryCaption, MAX_POST_LENGTH));
    else
      setBody(previous => previous || carryCaption.slice(0, MAX_POST_LENGTH));
  }, [carryCaption, attachMediaId]);

  useEffect(() => {
    if (!attachMediaId || !/^[0-9a-f-]{36}$/i.test(attachMediaId) || !user) return;
    let active = true;
    listMyMedia(authClient()).then(items => {
      if (!active) return;
      const item = items.find(entry => entry.id === attachMediaId && !entry.deletion_requested_at
        && ["video", "image", "audio"].includes(entry.content_kind));
      if (item) {
        setAttachment({ id: item.id, name: item.file_name, kind: item.content_kind });
        setLibraryItems(items.filter(entry => ["video", "image", "audio"].includes(entry.content_kind) && !entry.deletion_requested_at));
        setNotice("Your media is attached below — add or edit the caption, then publish.");
      } else {
        setAttachError("That media could not be attached — it is not in your library. Choose it from your library below.");
      }
    }).catch(() => { if (active) setAttachError("Your media library could not be loaded to attach that item."); });
    return () => { active = false; };
  }, [attachMediaId, user?.id]);

  async function saveDraft() {
    if (!draftKey || !body.trim()) return;
    let localSaved = false;
    try { localStorage.setItem(draftKey, body); localSaved = true; } catch { /* browser storage disabled */ }
    try {
      await saveServerSocialDraft(body);
      setNotice("Private draft saved to your IFund account. Not published or shared.");
    } catch {
      setNotice(localSaved
        ? "Draft saved on this device only. Account sync is unavailable; nothing was published."
        : "Draft could not be saved. Copy your text before leaving; nothing was published.");
    }
  }

  async function attachFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || attachBusy) return;
    const invalid = validateLibraryFile(file);
    if (invalid) { setAttachError(invalid); return; }
    if (!["video", "image", "audio"].includes(file.type.split("/")[0])) {
      setAttachError("Attach a video, image, or audio file.");
      return;
    }
    setAttachBusy(true);
    setAttachError("");
    try {
      const saved = await uploadMyMedia(authClient(), file);
      setAttachment({ id: saved.id, name: file.name, kind: saved.kind });
      setLibraryOpen(false);
    } catch (cause) {
      setAttachError(cause?.message || "The file could not be uploaded.");
    } finally {
      setAttachBusy(false);
    }
  }

  async function toggleLibrary() {
    if (libraryOpen) { setLibraryOpen(false); return; }
    setLibraryOpen(true);
    if (libraryItems !== null) return;
    setAttachError("");
    try {
      const items = await listMyMedia(authClient());
      setLibraryItems(items.filter(item => ["video", "image", "audio"].includes(item.content_kind) && !item.deletion_requested_at));
    } catch (cause) {
      setLibraryItems([]);
      setAttachError(cause?.message || "Your media library could not be loaded.");
    }
  }

  async function publish(event) {
    event.preventDefault();
    if (busy || !canPost || !body.trim()) return;
    setBusy(true);
    setPublishError("");
    setNotice("");
    try {
      await publishPost(authClient(), user, body, attachment?.id ?? null);
      setAttachment(null);
      setBody("");
      try { if (draftKey) localStorage.removeItem(draftKey); } catch { /* local storage unavailable */ }
      let cleared = true;
      try { await clearServerSocialDraft(); } catch { cleared = false; }
      setNotice(cleared
        ? "Post published to IFund. External accounts have not been posted to."
        : "Post published to IFund, but your account draft could not be cleared. External accounts were not posted to.");
      await load();
    } catch (cause) {
      setPublishError(cause?.message || "Your post was not published. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  // The video feed is a view of Social, not a separate top-level destination.
  // Keep the existing /shorts deep link working through its route redirect.
  if (!community && tab === "shorts") return <main className="ifund-sacred-social ifund-shorts-page mx-auto max-w-3xl space-y-5 px-4 py-8">
    <header className="ifund-shorts-page-header"><h1 className="font-display text-3xl font-bold">IFund Social Feed</h1>
      <p className="mt-2 text-muted-foreground">Community posts and campaign videos in one place.</p></header>
    {socialTabList}
    <div role="tabpanel" id="social-panel-shorts" aria-labelledby="social-tab-shorts" className="ifund-shorts-panel">
      <OrbitShorts />
    </div>
  </main>;

  return <main className="ifund-sacred-social mx-auto max-w-3xl space-y-6 px-4 py-8">
    <header className="ifund-art-integrated">
      <HubbleArt surface="socialAccent" decorative>
        <div className="ifund-art-overlay">
          <h1 className="font-display text-3xl font-bold">{community ? "IFund Community" : "IFund Social Feed"}</h1>
          <p className="mt-2 text-muted-foreground">Share updates and discover community conversations.</p>
          <Link to="/donation-page" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground">Build your donation page draft</Link>
        </div>
      </HubbleArt>
    </header>
    {!community && socialTabList}
    <nav aria-label="Community pages" className="flex flex-wrap gap-2 border-b border-border pb-3">
      <Link to="/social" aria-current={community ? undefined : "page"} className={`ifund-interactive inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${!community ? "bg-primary text-primary-foreground" : "border-border bg-card text-primary"}`}>1. Social Feed</Link>
      <Link to="/community" aria-current={community ? "page" : undefined} className={`ifund-interactive inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${community ? "bg-primary text-primary-foreground" : "border-border bg-card text-primary"}`}>2. Community</Link>
      <Link to="/social?tab=shorts" className="ifund-interactive inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold text-primary">3. Orbit Shorts</Link>
      <Link to="/social?tab=stories" className="ifund-interactive inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold text-primary">4. Stories &amp; Blogs</Link>
      <Link to="/social?tab=news" className="ifund-interactive inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold text-primary">5. IFund Newscaster</Link>
    </nav>
    {community && <section className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-card to-cyan-500/5 p-5" aria-label="Fund your Mission community opportunities">
      <p className="text-xs font-semibold uppercase tracking-widest text-primary">Make progress on your goals</p>
      <h2 className="mt-2 text-xl font-bold">Fund your Mission</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Grants, resources, your fundraisers. No paid sponsor tasks until terms + funding are verified.</p>
      <Link to="/fund-your-mission" className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-border px-4 py-2 font-semibold text-primary">Explore funding opportunities</Link>
    </section>}
    {community && <CommunityDirectory />}
    {!community && tab === "stories" && <div role="tabpanel" id="social-panel-stories" aria-labelledby="social-tab-stories">
      <Blogs />
    </div>}
    {!community && tab === "news" && <div role="tabpanel" id="social-panel-news" aria-labelledby="social-tab-news">
      <Blogs news />
    </div>}
    {showFeed && <div {...postsPanelProps} className="space-y-6">
    {canPost ? <form onSubmit={publish} className="space-y-3 rounded-2xl border border-border bg-card p-5">
      {shareSuggestion && body.trim() && !body.includes(shareSuggestion.split("\n").at(-1)) && <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
        <p>Your saved draft was preserved. Add this campaign to your post when you’re ready.</p>
        <button type="button" className="mt-2 min-h-11 text-primary underline disabled:opacity-50" disabled={body.trim().length + 2 + shareSuggestion.length > MAX_POST_LENGTH} onClick={() => setBody(current => `${current.trim()}\n\n${shareSuggestion}`)}>Add campaign reference to draft</button>
      </div>}
      <label htmlFor="ifund-post" className="font-semibold">Share a post or video</label>
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary underline underline-offset-4">How posting and media work</summary>
        <p className="mt-1 text-xs text-muted-foreground">Attach your own uploaded video or image and it plays right here and in Shorts after publishing. You can also paste a public YouTube or Vimeo video link into your post. Media from connected external accounts is not imported without permission.</p>
        <p className="mt-2 text-xs text-muted-foreground">External compose links open a review screen in your own network account. Nothing is submitted until you publish there.</p>
        <p className="mt-2 text-xs text-muted-foreground">Drafts sync privately to your IFund account when available; otherwise they stay on this device. Manage external accounts under <Link className="underline" to="/connections">Connections</Link>; publishing here does not automatically post elsewhere.</p>
      </details>
      <textarea id="ifund-post" required maxLength={MAX_POST_LENGTH} rows={4} value={body}
        onChange={e => setBody(e.target.value)} className="w-full rounded-xl border border-input bg-background p-3" />
      <p className="text-xs text-muted-foreground">Add #ifund to your post so it shows in the IFund tag feed.</p>
      {detectedTags.length > 0 && <p className="text-xs text-muted-foreground">Tags in this post: {detectedTags.map(tagName => `#${tagName}`).join(" ")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{body.length}/{MAX_POST_LENGTH}</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !body.trim()} onClick={shareDraftExternally} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-50">Share to another app</button>
          <button type="button" disabled={busy || !body.trim()} onClick={saveDraft} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-50">Save draft</button>
          <button type="submit" disabled={busy || !body.trim()} className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 text-primary-foreground disabled:opacity-50">{busy ? "Publishing…" : "Publish to IFund"}</button>
        </div>
      </div>
      <div className="space-y-2 rounded-xl border border-border p-3">
        <p className="text-sm font-medium">Attach media from your library</p>
        {attachment ? <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 break-words text-sm">{attachment.kind === "video" ? "Video" : attachment.kind === "audio" ? "Audio" : "Image"} attached: <strong>{attachment.name}</strong>. It becomes public with this post; removing the post or deleting the file stops playback.</p>
          <button type="button" disabled={busy} onClick={() => setAttachment(null)} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-50">Remove attachment</button>
        </div> : <div className="flex flex-wrap gap-2">
          <label className={`inline-flex min-h-11 items-center rounded-xl border border-border px-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cyan-500 ${attachBusy ? "opacity-50" : "cursor-pointer"}`}>
            {attachBusy ? "Uploading…" : "Upload a video, image, or audio"}
            <input type="file" accept="video/mp4,video/webm,image/png,image/jpeg,image/webp,image/gif,audio/mpeg,audio/wav,audio/ogg,audio/mp4" className="sr-only" disabled={attachBusy || busy} onChange={attachFile} />
          </label>
          <button type="button" aria-expanded={libraryOpen} aria-controls={libraryPanelId} disabled={attachBusy || busy} onClick={toggleLibrary} className="min-h-11 rounded-xl border border-border px-4 disabled:opacity-50">{libraryOpen ? "Hide my library" : "Choose from my library"}</button>
        </div>}
        {attachError && <p role="alert" className="text-sm text-destructive">{attachError}</p>}
        {libraryOpen && !attachment && <div id={libraryPanelId}>{libraryItems === null
          ? <p role="status" className="text-sm text-muted-foreground">Loading your library…</p>
          : libraryItems.length === 0
            ? <div className="space-y-2"><p className="text-sm text-muted-foreground">No videos, images, or audio in your library yet. Upload one above, or generate media — it auto-saves to your library.</p><MediaLibraryLink /></div>
            : <ul className="space-y-2">
                {libraryItems.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2 text-sm"><MediaKindIcon kind={item.content_kind} className="size-8 [&>svg]:size-4" /><span className="min-w-0 break-words">{item.content_kind === "video" ? "Video" : item.content_kind === "audio" ? "Audio" : "Image"} · {item.file_name}</span></span>
                  <button type="button" disabled={busy} onClick={() => { setAttachment({ id: item.id, name: item.file_name, kind: item.content_kind }); setLibraryOpen(false); }} className="min-h-11 rounded-lg bg-primary px-4 text-primary-foreground disabled:opacity-50">Attach</button>
                </li>)}
              </ul>}</div>}
      </div>
      <div className="flex flex-wrap gap-3" aria-label="Review draft on another platform">
        {socialComposeTargets(body).map(target =>
          <a key={target.id} href={target.href} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-medium text-primary">
            {target.label}
          </a>
        )}
        {body.trim() && socialComposeTargets(body).length === 0 &&
          <p className="text-xs text-muted-foreground">This draft exceeds X and Bluesky's short-post limits. Use Share to another app or shorten the draft without losing your text.</p>}
      </div>
    </form> : status !== "loading" && <div className="rounded-xl border border-border p-4">
      {discussContext && <p className="mb-2">You came here to discuss <Link className="font-semibold text-primary underline" to={discussContext.href}>{discussContext.title}</Link>. Discussion happens in a public post that links back to it — there is no separate comment thread on the article.</p>}
      <p>{user ? "Posting requires a verified, active account." : <><Link className="text-primary underline" to={`/login?returnTo=${encodeURIComponent(`/social?${params.toString()}`)}`}>Sign in</Link> {discussContext ? "to start the discussion — you will return here with the story link ready to post." : "to share a post."}</>}</p>
    </div>}
    {publishError && <p role="alert" className="ifund-feedback-error">{publishError}</p>}
    {notice && <p role="status" className="ifund-feedback-success">{notice}</p>}
    {!community && <PlanetLeaderboard />}
    {!community && !tag && <div className="flex flex-wrap gap-2" role="group" aria-label="Feed order">
      {[["foryou", "For You"], ["following", "Following"]].map(([id, label]) =>
        <button key={id} type="button" aria-pressed={feedMode === id} onClick={() => setFeedMode(id)}
          className={`ifund-interactive min-h-11 rounded-xl border px-4 font-semibold ${feedMode === id ? "bg-primary text-primary-foreground" : "bg-card"}`}>{label}</button>)}
    </div>}
    {feedMode === "following" && !user && <p className="text-sm text-muted-foreground"><Link className="text-primary underline" to="/login?returnTo=%2Fsocial%3Ffeed%3Dfollowing">Sign in</Link> to see people you follow.</p>}
    <section aria-labelledby="recent-posts" className="space-y-4">
      <h2 id="recent-posts" className="text-xl font-semibold">{community ? "1. Recent updates" : "1. Public timeline"}</h2>
      {!community && <p className="text-sm text-muted-foreground">Posts, images, updates, video. External content only via approved sources.</p>}
      {tag
        ? <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-primary px-3 py-1 font-semibold text-primary-foreground">Showing #{tag}</span>
            <button type="button" onClick={() => setTag(null)} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 font-medium">Clear filter</button>
          </p>
        : !community && <p><button type="button" onClick={() => setTag("ifund")} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-primary">#ifund</button></p>}
      {!community && campaignFeedError && <p role="status" className="text-sm text-muted-foreground">Campaign videos could not be loaded. Community posts are still available.</p>}
      <SocialPostList posts={timeline} onHidden={postId => setPosts(current => current.filter(post => post.id !== postId))} />
      {loading && <p role="status" className="ifund-feedback-loading">Loading updates…</p>}
      {feedError && <p role="alert" className="ifund-feedback-error">{feedError}{!user ? " Public posts do not require an account, so this is a loading problem, not a sign-in problem." : ""} <button type="button" onClick={() => load(posts.length ? posts.at(-1) : undefined)} className="min-h-11 text-primary underline">Retry loading posts</button></p>}
      {!loading && !feedError && timeline.length === 0 && <p className="rounded-xl border border-border p-5 text-muted-foreground">{tag ? `No posts tagged #${tag} yet.` : feedMode === "following" && user ? "Nothing from people you follow yet." : "No public updates yet."}</p>}
      {!loading && !feedError && hasMore && <button type="button" className="min-h-11 rounded-xl border border-border px-4" onClick={() => load(posts.at(-1))}>Load older posts</button>}
    </section>
    </div>}
  </main>;
}
