import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { BookOpen, Newspaper, Radio } from "lucide-react";
import { listFinalPublications, listPublishedStories } from "@/lib/editorial";
import { approvedCoverMedia } from "@/lib/editorialContracts.js";
import { Image } from "@/components/ui/image";
import PlanetButton from "@/components/planets/PlanetButton";

export default function Blogs({ news = false }) {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const author = news ? "" : params.get("author") || "";
  const [result, setResult] = useState({ loading: true });
  const [revision, retry] = useState(0);

  const load = useCallback(async () => {
    const [stories, publications] = await Promise.allSettled([
      listPublishedStories({ author }),
      news ? listFinalPublications() : Promise.resolve([]),
    ]);
    return { stories, publications, loading: false };
  }, [author, news]);

  useEffect(() => {
    let active = true;
    let timer;
    setResult({ loading: true });
    // First direct load race (2026-12-17): arriving cold at
    // /social?tab=publications redirects to the News tab and this fetch
    // fires while the persisted Supabase session is still initializing /
    // refreshing, so the first request can reject (stale-token 401) even
    // though a refresh or a second in-app navigation — session warm —
    // succeeds. Retry a rejected first attempt exactly once after a
    // short delay before surfacing the error; a genuine outage still
    // reaches the honest error + manual Retry below, just 700ms later.
    const attempt = (isRetry) => {
      load().then(data => {
        if (!active) return;
        const rejected = data.stories?.status === "rejected" || data.publications?.status === "rejected";
        if (rejected && !isRetry) {
          timer = setTimeout(() => { if (active) attempt(true); }, 700);
          return;
        }
        setResult(data);
      }).catch(() => {
        // load() settles via allSettled and should never reject; if it
        // somehow does, land in the same rejected shape the render
        // already handles instead of sticking on "Loading…" forever.
        if (active) setResult({
          stories: { status: "rejected" },
          publications: { status: "rejected" },
          loading: false,
        });
      });
    };
    attempt(false);
    return () => { active = false; clearTimeout(timer); };
  }, [load, revision]);

  // Deep link /social?tab=publications -> /social?tab=news#publications:
  // the section only exists after the async load, long after ScrollToTop's
  // hash timer fires, so scroll to it here once loading settles.
  useEffect(() => {
    if (!news || hash !== "#publications" || result.loading) return;
    const target = document.getElementById("publications");
    if (!target) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [news, hash, result.loading]);

  // Guard every row field the render dereferences: one malformed row
  // (missing blog, non-string title/summary) must degrade to an empty
  // card, never throw into the route error boundary — which only
  // resets on a pathname change, and the publications -> news redirect
  // keeps pathname "/social", so a throw here latched the error card
  // until a manual refresh (2026-12-17).
  const stories = (Array.isArray(result.stories?.value) ? result.stories.value : [])
    .filter(entry => entry && entry.id != null);
  const reporter = stories.filter(entry => entry?.blog?.type === "official");
  const community = stories.filter(entry => entry?.blog?.type !== "official");
  const publications = (Array.isArray(result.publications?.value) ? result.publications.value : [])
    .filter(item => item && typeof item.title === "string");
  const hasError = result.stories?.status === "rejected" || result.publications?.status === "rejected";
  // Honest freshness (B9/D13): label News with the newest actual publish
  // date. No date is invented and nothing is presented as fresh when the
  // latest official item is old.
  const latestNewsAt = news ? [...reporter, ...publications]
    .map(entry => Date.parse(entry.published_at || ""))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0] : undefined;
  const newsIsStale = Number.isFinite(latestNewsAt) && Date.now() - latestNewsAt > 30 * 24 * 60 * 60 * 1000;

  return <section className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
    <header>
      <h2 className="font-display text-3xl font-bold">{news ? "IFund Newscaster" : "IFund Stories & Blogs"}</h2>
      <p className="mt-2 text-muted-foreground">{news ? "Official updates, newsletters, and announcements from Interplanetary Fund." : "Member stories, fundraising ideas, and the Interplanetary Fund Reporter."}</p>
      {news && !result.loading && (Number.isFinite(latestNewsAt)
        ? <p role="status" className="mt-2 text-sm text-muted-foreground">Latest official update: <time dateTime={new Date(latestNewsAt).toISOString()}>{new Date(latestNewsAt).toLocaleDateString()}</time>.{newsIsStale ? " No newer official update has been published since then — this page shows the most recent items, not breaking news." : ""}</p>
        : <p role="status" className="mt-2 text-sm text-muted-foreground">No dated official updates are available yet.</p>)}
    </header>
    <nav aria-label="Editorial pages" className="flex flex-wrap gap-x-5 gap-y-2 border-b border-border pb-3 text-primary underline">
      <Link className="inline-flex min-h-11 items-center" to="/social?tab=stories" aria-current={news ? undefined : "page"}>Stories &amp; Blogs</Link>
      <Link className="inline-flex min-h-11 items-center" to="/social?tab=news" aria-current={news ? "page" : undefined}>Newscaster</Link>
      <Link className="inline-flex min-h-11 items-center" to="/my-blog">My Blog</Link>
      <Link className="inline-flex min-h-11 items-center" to="/social">IFund Social</Link>
    </nav>
    {author && <Link to="/social?tab=stories" className="inline-flex min-h-11 items-center text-primary underline">See all stories</Link>}
    {result.loading && <p role="status">{news ? "Loading news…" : "Loading stories…"}</p>}
    {hasError && <p role="alert">Some content could not be loaded. <button type="button" className="min-h-11 text-primary underline" onClick={() => retry(n => n + 1)}>Retry</button></p>}
    {result.stories?.status === "fulfilled" && <>
      {(!author || reporter.length > 0) && <StorySection title="Interplanetary Fund Reporter" icon={Newspaper}
        entries={reporter} empty="No published reporter stories yet." />}
      {!news && <StorySection title="Community Blogs" icon={BookOpen}
        entries={community} empty="No published member stories yet." />}
    </>}
    {/* The section always renders in News mode — loading, empty, and
        error states live inside it. Gating it on a fulfilled fetch made
        a rejected first-load request erase the very section the
        ?tab=publications deep link (and its #publications anchor)
        points at (2026-12-17). */}
    {news && <section id="publications" aria-labelledby="publications-heading" className="scroll-mt-24 space-y-3">
      <h3 id="publications-heading" className="flex items-center gap-2 text-xl font-semibold"><Radio aria-hidden="true" /> Official publications</h3>
      {result.loading
        ? <p role="status" className="text-muted-foreground">Loading official publications…</p>
        : publications.length ? <div className="ifund-card-grid grid gap-4 sm:grid-cols-2">{publications.map(item =>
        <Link className="block rounded-2xl border border-border bg-card p-5 hover:border-primary" key={item.id} to={`/publications/${encodeURIComponent(item.id)}`}>
          {(() => { const cover = approvedCoverMedia(item.cover_image_url); return cover ? (cover.kind === "video"
            ? <video src={cover.url} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} className="mb-3 aspect-[16/9] w-full rounded-xl object-contain bg-slate-950" />
            : <Image src={cover.url} fittingType="fit" alt="" loading="lazy" className="mb-3 aspect-[16/9] w-full rounded-xl object-contain bg-slate-950" />) : null; })()}
          <h4 className="break-words text-lg font-semibold">{item.title}</h4>
          {typeof item.summary === "string" && item.summary && <p className="mt-2 line-clamp-3 text-muted-foreground">{item.summary}</p>}
          {typeof item.published_at === "string" && item.published_at && <time className="mt-3 block text-xs text-muted-foreground" dateTime={item.published_at}>{new Date(item.published_at).toLocaleDateString()}</time>}
        </Link>
      )}</div> : <p className="text-muted-foreground">No approved announcements or reports are available yet.</p>}
    </section>}
  </section>;
}

function StorySection({ title, icon: Icon, entries, empty }) {
  return <section className="space-y-3">
    <h3 className="flex items-center gap-2 text-xl font-semibold"><Icon aria-hidden="true" /> {title}</h3>
    {entries.length ? <div className="ifund-card-grid grid gap-4 sm:grid-cols-2">{entries.map(entry =>
      <article key={entry.id} className="rounded-2xl border border-border bg-card p-5">
        <Link to={`/blogs/${encodeURIComponent(entry.id)}`} className="block hover:text-primary">
        {typeof entry.blog?.cover_image_url === "string" && entry.blog?.cover_image_url && <Image src={entry.blog?.cover_image_url} fittingType="fit" alt="" loading="lazy" className="mb-3 aspect-[16/9] w-full rounded-xl object-contain bg-slate-950" />}
        <p className="text-xs font-semibold uppercase text-primary">{entry.type === "newsletter" ? "Newsletter" : (typeof entry.blog?.title === "string" ? entry.blog?.title : "Story")}</p>
        <h4 className="mt-2 break-words text-lg font-semibold">{typeof entry.title === "string" ? entry.title : "Untitled story"}</h4>
        {typeof entry.summary === "string" && entry.summary && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{entry.summary}</p>}
        {typeof entry.published_at === "string" && entry.published_at && <time className="mt-3 block text-xs text-muted-foreground" dateTime={entry.published_at}>{new Date(entry.published_at).toLocaleDateString()}</time>}
        </Link>
        <PlanetButton type="story" id={entry.id} />
      </article>
    )}</div> : <p className="text-muted-foreground">{empty}</p>}
  </section>;
}
