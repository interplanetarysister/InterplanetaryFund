import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { listPublicVideoCampaigns } from "@/api/publicData";
import { authClient } from "@/api/auth";
import { accessibilityIds, validateShortAccessibility, installCaptionTrack } from "@/lib/shortsAccessibility";
import { listPublicPosts } from "@/lib/publicSocialFeed";
import { createShortsFeedController, loadPublicVideoPosts, loadShortsFeed, moveShortIndex } from "@/lib/shortsFeed";
import { publicMediaDirectSources } from "@/lib/videoLinks.js";
import PlanetButton from "@/components/planets/PlanetButton";

const initialFeed = { phase: "loading", items: [], partial: false };
const loadPublicFeed = () => loadShortsFeed({
  loadCampaigns: () => listPublicVideoCampaigns({ limit: 150 }),
  loadPosts: () => loadPublicVideoPosts({ loadPage: listPublicPosts }),
  // Attached post media plays from this site's own public media route;
  // approve exactly that origin + prefix as a direct video source.
  options: typeof window === "undefined" ? undefined : {
    origin: window.location.origin,
    directSources: publicMediaDirectSources(window.location.origin),
  },
});

export function ShortsCaptionStatus({loaded, accessibilityPhase, captionState, onRetry}) {
  if (!loaded) return <p className="text-sm text-slate-100">Caption availability is checked when you load this clip.</p>;
  const pending = accessibilityPhase === "idle" || accessibilityPhase === "loading";
  const failed = accessibilityPhase === "unavailable" || captionState === "unavailable";
  const message = pending ? "Checking caption availability…" : failed ? "Selectable captions could not be loaded. The video can still play." : accessibilityPhase === "none" ? "Selectable captions are not supplied for this clip." : captionState === "available" ? "Selectable captions are available." : "Preparing selectable captions…";
  return <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-2">
    <p role="status" className="min-w-0 break-words text-sm text-slate-100">{message}</p>
    <button type="button" aria-disabled={pending} onClick={()=>{if(!pending)onRetry();}}
      className="min-h-11 max-w-full whitespace-normal rounded-xl border border-slate-400 px-3 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 aria-disabled:opacity-60">Check captions again</button>
  </div>;
}

export function ShortsVideo({ item, descriptionId }) {
  const [phase, setPhase] = useState("idle");
  const direct = item.video.type === "direct";
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const extraDescriptionId = useId();
  const [accessibility,setAccessibility] = useState({phase:"idle"});
  const [captionsOn,setCaptionsOn] = useState(false);
  const [captionState,setCaptionState] = useState("idle");
  const [captionAttempt,setCaptionAttempt] = useState(0);
  const loaded = phase === "loading" || phase === "ready";
  useEffect(() => {
    if (phase !== "loading" || !direct) return;
    const timer = setTimeout(() => setPhase(current => current === "loading" ? "failed" : current), 20000);
    return () => clearTimeout(timer);
  }, [phase, direct]);
  useEffect(()=>{
    if (!loaded || !direct) {setAccessibility({phase:"idle"});return;}
    const ids=accessibilityIds(item,window.location.origin);
    if(!ids){setAccessibility({phase:"none"});return;}
    let active=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>{controller.abort();if(active)setAccessibility({phase:"unavailable"});active=false;},10000);
    setAccessibility({phase:"loading"});
    (async()=>{
      try{
        const {data,error}=await authClient().rpc("ifund_public_post_accessibility",ids).abortSignal(controller.signal);
        if(error)throw error;
        const metadata=validateShortAccessibility(data);
        if(active)setAccessibility(metadata?{phase:"ready",metadata}:{phase:"none"});
      }catch{if(active)setAccessibility({phase:"unavailable"});}
      finally {clearTimeout(timeout);}
    })();
    return ()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[loaded,direct,item.id,item.video.src,captionAttempt]);
  useEffect(()=>{
    if(phase!=="ready"||accessibility.phase!=="ready") {setCaptionState("idle");return;}
    const video=videoRef.current;
    let installed, syncMode;
    try{
      const previous=trackRef.current?.video===video?trackRef.current.track:null;
      installed=installCaptionTrack(video,accessibility.metadata,globalThis.VTTCue,previous);
      trackRef.current={video,track:installed.track};
      syncMode=()=>setCaptionsOn(installed.track.mode==="showing");
      video.textTracks?.addEventListener("change",syncMode);
      setCaptionState("available");syncMode();
    }catch{setCaptionState("unavailable");}
    return ()=>{if(syncMode)video.textTracks?.removeEventListener("change",syncMode);installed?.dispose();};
  },[phase,accessibility]);
  const fail = () => setPhase("failed");
  return <div className="bg-slate-950">
    <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-3">
      <button type="button" onClick={() => setPhase(loaded ? "idle" : "loading")}
        aria-describedby={descriptionId}
        className="min-h-12 max-w-full rounded-xl bg-cyan-400 px-4 py-2 text-center font-semibold text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200">
        {loaded ? "Close player" : `${phase === "failed" ? "Retry" : "Load"} ${direct ? item.video.provider : item.video.provider + " video"}`}
      </button>
      {phase === "loading" && direct && <p role="status" className="text-sm text-slate-100">Loading video information…</p>}
      {phase === "loading" && !direct && <p role="status" className="text-sm text-slate-100">Use the embedded player or open the original page.</p>}
      {phase === "ready" && <p role="status" className="text-sm text-slate-100">Video information loaded. Use the player controls to play.</p>}
      {phase === "failed" && <p role="alert" className="text-sm text-amber-200">Video unavailable. Retry or open the original page.</p>}
      {captionState==="available" && <button type="button" aria-pressed={captionsOn} className="min-h-11 rounded-xl border border-slate-400 px-3 text-slate-100" onClick={()=>{
        const track=trackRef.current?.track;if(!track)return;const next=track.mode!=="showing";track.mode=next?"showing":"hidden";setCaptionsOn(next);
      }}>Captions</button>}
      {direct && <ShortsCaptionStatus loaded={loaded} accessibilityPhase={accessibility.phase} captionState={captionState} onRetry={()=>{
        setAccessibility({phase:"loading"});setCaptionState("idle");setCaptionAttempt(value=>value+1);
      }}/>}
      {accessibility.phase==="ready" && <p id={extraDescriptionId} className="w-full break-words text-sm text-slate-100">Video description: {accessibility.metadata.description}</p>}
    </div>
    <div className="relative aspect-[9/16] max-h-[65dvh] w-full">
      {!loaded ? <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-slate-100">
        <p className="text-sm">{phase === "failed" ? "The video could not be loaded. Try again or open its original page." : `Loading this clip connects your browser to ${item.video.provider}. Nothing plays until you choose to load it.`}</p>
      </div> : direct ? <video ref={videoRef} src={item.video.src} controls playsInline preload="metadata"
        aria-label={item.title} aria-describedby={accessibility.phase==="ready"?[descriptionId,extraDescriptionId].filter(Boolean).join(" "):descriptionId} onLoadedMetadata={() => setPhase("ready")} onError={fail}
        className="h-full w-full object-contain" /> :
        <iframe src={item.video.src} title={item.title + " — " + item.video.provider}
          aria-describedby={descriptionId}
          allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="no-referrer" onError={fail}
          className="h-full w-full border-0" />}
    </div>
  </div>;
}

export function ShortsCard({ item, index, count, onMove }) {
  const touch = useRef(null);
  const descriptionId = useId();
  return <section aria-label="Swipeable video shorts" aria-roledescription="video carousel" tabIndex={0}
    onKeyDown={event => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") { event.preventDefault(); onMove(1); }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") { event.preventDefault(); onMove(-1); }
    }}
    onTouchStart={event => { touch.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null; }}
    onTouchCancel={() => { touch.current = null; }}
    onTouchEnd={event => {
      const start = touch.current, end = event.changedTouches[0]; touch.current = null;
      if (!start || !end) return;
      const dy = start.y - end.clientY, dx = start.x - end.clientX;
      if (Math.abs(dy) > 55 && Math.abs(dy) > Math.abs(dx)) onMove(dy > 0 ? 1 : -1);
    }}
    className="overflow-hidden rounded-3xl border border-cyan-400/25 bg-slate-950 text-slate-100 shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
    <ShortsVideo key={item.id+":"+item.video.src} item={item} descriptionId={descriptionId} />
    <div className="space-y-3 p-4">
      <p role="status" aria-atomic="true" className="text-xs font-semibold uppercase tracking-widest text-cyan-200">{item.kind} · {index + 1} of {count}</p>
      <h2 className="text-xl font-semibold">{item.title}</h2>
      <p id={descriptionId} className="break-words text-sm text-slate-200">{item.description || "No written description is available."}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onMove(-1)} disabled={index <= 0}
          className="min-h-11 rounded-xl border border-slate-500 px-4 disabled:opacity-40">Previous</button>
        <button type="button" onClick={() => onMove(1)} disabled={index >= count - 1}
          className="min-h-11 rounded-xl border border-slate-500 px-4 disabled:opacity-40">Next</button>
        <Link to={item.href} className="inline-flex min-h-11 items-center rounded-xl bg-cyan-400 px-4 font-semibold text-slate-950">{item.kind === "Campaign" ? "Full campaign story" : "View community post"}</Link>
        {item.kind === "Campaign"
          ? <PlanetButton type="campaign" id={String(item.id).replace(/^campaign-/, "")} />
          : <PlanetButton type="post" id={String(item.id).replace(/^post-post-/, "").replace(/^post-/, "")} />}
        <a href={item.video.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          className="inline-flex min-h-11 items-center px-2 text-cyan-200 underline">Open on {item.video.provider}</a>
      </div>
    </div>
  </section>;
}

export default function OrbitShorts({ loadFeed = loadPublicFeed }) {
  const [feed, setFeed] = useState(initialFeed);
  const [index, setIndex] = useState(0);
  const controller = useRef(null);
  useEffect(() => {
    const current = createShortsFeedController({ load: loadFeed, onChange: next => { setFeed(next); setIndex(0); } });
    controller.current = current;
    void current.reload();
    return () => { current.dispose(); if (controller.current === current) controller.current = null; };
  }, [loadFeed]);
  const item = feed.items[index];
  return <main className="mx-auto max-w-xl space-y-5 px-3 py-6 sm:px-5">
    <header className="space-y-2">
      <h1 className="font-heading text-3xl font-bold">Orbit Shorts</h1>
      <p className="text-sm text-muted-foreground">Discover videos linked in published campaigns and public community posts.</p>
      <nav aria-label="Public discovery" className="flex flex-wrap items-center gap-4 text-sm text-primary underline">
        <Link className="inline-flex min-h-11 items-center" to="/discover">Campaign grid</Link>
        <Link className="inline-flex min-h-11 items-center" to="/social">Social feed</Link>
        <button type="button" disabled={feed.phase === "loading"} onClick={() => { void controller.current?.reload(); }}
          className="min-h-11 disabled:opacity-40">{feed.phase === "error" ? "Retry videos" : "Refresh videos"}</button>
      </nav>
    </header>
    {feed.phase === "loading" && <p role="status" className="rounded-xl border border-border p-6">Loading public videos…</p>}
    {feed.phase === "error" && <p role="alert" className="rounded-xl border border-destructive p-6">Public videos could not be loaded. Use Retry videos to try again.</p>}
    {feed.partial && <p role="status" className="rounded-xl border border-amber-400/40 p-4 text-sm">One public feed is unavailable. These clips come from the source that could be loaded.</p>}
    {feed.phase === "ready" && !item && <div role="status" className="rounded-2xl border border-dashed border-border p-6 text-center">
      <h2 className="text-lg font-semibold">No Orbit Shorts yet</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">No supported public clips are available in the loaded feed. Shorts appear here when a published campaign or public community post includes a supported video — nothing is added automatically.</p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <Link to="/discover" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground">Explore campaigns</Link>
        <Link to="/social" className="inline-flex min-h-11 items-center rounded-xl border border-border px-5 font-semibold">Share a video on Social</Link>
      </div>
    </div>}
    {item && <ShortsCard item={item} index={index} count={feed.items.length}
      onMove={step => setIndex(current => moveShortIndex(current, step, feed.items.length))} />}
    <p className="text-xs leading-relaxed text-muted-foreground">Swipe up for next, down for previous. Focus the video card and use arrow keys, or use the Previous and Next buttons. Players load only after your choice; no clip starts automatically. A video link is not evidence of a donation or campaign outcome.</p>
  </main>;
}
