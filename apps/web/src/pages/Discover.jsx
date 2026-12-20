import React, { useRef, useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import CampaignCard, { categoryLabels, sortDisasterReliefFirst } from "@/components/campaigns/CampaignCard";
import { listActiveCampaigns } from "@/api/publicData";
import { authClient } from "@/api/auth";
import { Search, LifeBuoy, Globe2, Clapperboard } from "lucide-react";
import { Input } from "@/components/ui/input";
import RecommendedCampaigns from "@/components/discover/RecommendedCampaigns";
import PullToRefresh from "@/components/mobile/PullToRefresh";
import { CampaignGridSkeleton } from "@/components/mobile/Skeletons";
import PageError from "@/components/PageError";
import PageTips from "@/components/coach/PageTips";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";
import { campaignMatchesSearch, normalizeCategoryParam, rankTrendingCampaigns } from "@/lib/urlState.mjs";
import { useEnumParam, useScrollRestoration, useSearchParamInput } from "@/hooks/useUrlState";
import Atlas from "./Atlas";
import SearchableSelect from "@/components/ui/SearchableSelect";
import SectorFilter, { NatureCredits } from "@/components/campaigns/SectorFilter";
import { SECTORS, filterBySector } from "@/lib/sectorThemes.mjs";
import HubbleArt from "@/components/cosmic/HubbleArt";

// Funding totals are not in the public preview data yet; show a neutral
// placeholder instead of a misleading zero.
const money = (v) => (v === null || v === undefined || v === "" ? "Not shown yet" : `$${Number(v).toLocaleString()}`);
const count = (v) => (v === null || v === undefined || v === "" ? "Not shown yet" : Number(v).toLocaleString());

// Sprint 8 (2026-11-25): Discover is one tabbed page. "Discover" holds the
// entire existing campaign grid; "Globe" renders the existing Atlas page
// component as-is. The /globe route redirects to /discover?tab=globe (App.jsx).
export const DISCOVER_TABS = Object.freeze([
  { id: "discover", label: "Discover" },
  { id: "globe", label: "Globe" },
]);

// Disaster-relief campaigns rank first in Discover. The sort is stable:
// flagged campaigns keep their existing relative order, and so do the rest.
// (Defined in CampaignCard.jsx so the web test harness can import it
// without pulling in publicData.js, whose import.meta.env read is
// undefined under Node.)
export { sortDisasterReliefFirst } from "@/components/campaigns/CampaignCard";

// Tab state lives in the URL (?tab=globe) so Discover tabs are deep-linkable.
// Unknown or missing values fall back to Discover.
export function tabFromParam(value) {
  const found = DISCOVER_TABS.find((tab) => tab.id === String(value || "").toLowerCase());
  return found ? found.id : "discover";
}

export default function Discover() {
  const [campaigns, setCampaigns] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // B4: category is case-insensitive (?category=MEDICAL works) and a
  // bogus/non-canonical value is cleaned from the URL with a replace.
  const { category, clean: categoryNeedsClean } = normalizeCategoryParam(searchParams.get("category"), categoryLabels);
  useEffect(() => {
    if (!categoryNeedsClean) return;
    const nextParams = new URLSearchParams(searchParams);
    if (category === "all") nextParams.delete("category");
    else nextParams.set("category", category);
    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryNeedsClean, category]);
  // B4: shared tab pattern — push history, preserve other params/hash,
  // normalize invalid ?tab= values away (see hooks/useUrlState).
  const [tab, setTab] = useEnumParam({ param: "tab", allowed: DISCOVER_TABS, fallback: "discover" });
  // B4: restore scroll on Back/reload to this filtered URL once loaded.
  useScrollRestoration({ ready: Boolean(campaigns) && tab === "discover" });
  // Category switches keep the current tab instead of wiping the query.
  const setCategory = (c) => {
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      if (c === "all") nextParams.delete("category");
      else nextParams.set("category", c);
      return nextParams;
    });
  };
  // Search text is local state mirrored into ?q= (useSearchParamInput):
  // binding the input value to the URL param ate characters when typing
  // outran the router's async replace navigation.
  const [search, setSearch, syncSearchLocal] = useSearchParamInput("q");
  const [sector, setSector] = useState("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [editorialIds, setEditorialIds] = useState([]);
  useEffect(() => {
    let active = true;
    // Editorial picks are a paid-Premium entitlement, distinct from planet
    // featuring. Failure here never blocks Discover.
    authClient().rpc("ifund_editorial_featured_active")
      .then(({ data, error }) => {
        if (active && !error && Array.isArray(data))
          setEditorialIds(data.map((row) => row.campaign_id).filter(Boolean));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [refreshKey]);
  const [error, setError] = useState(null);
  const [compareIds, setCompareIds] = useState([]);
  const [compareNotice, setCompareNotice] = useState("");
  const compareStatusRef = useRef(null);
  // Clearing unmounts the panel (and the Clear button with it): announce the
  // change and move focus to the persistent status line instead of dropping
  // keyboard focus to <body>.
  const clearCompare = () => {
    setCompareIds([]);
    setCompareNotice("Comparison cleared.");
    requestAnimationFrame(() => compareStatusRef.current?.focus());
  };
  const shortsLink = <Link to="/social?tab=shorts" className="ifund-interactive inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyan-400/40 px-4 text-sm font-semibold text-cyan-700 dark:text-cyan-300"><Clapperboard className="h-4 w-4" aria-hidden="true" /> Orbit Shorts</Link>;
  const helpLink = (
    <Link to="/help" className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-cyan-400/30 bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500" aria-label="Open Help Center">
      <LifeBuoy className="h-4 w-4 shrink-0" aria-hidden="true" /> Help Center
    </Link>
  );

  // The cosmic header and tab bar are the stable page chrome: they render in
  // every state (loading, error, loaded) so the Globe tab stays reachable
  // even while Discover's own campaign fetch is pending or has failed.
  const header = (
    <section className="ifund-night-card ifund-cosmic-panel ifund-art-integrated mb-6 rounded-2xl border border-border p-5 sm:p-6" aria-label="Discover campaigns">
      <HubbleArt surface="discoverNebula" decorative>
      <div className="ifund-art-overlay flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="ifund-page-heading text-foreground mb-2">Star Map — Missions in Orbit</h1>
          <p className="text-muted-foreground">
            Discover campaigns by Star Chart sector. Published campaigns. Tap one to help.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{shortsLink}<Link to="/globe" className="ifund-interactive inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyan-400/50 px-4 text-sm font-semibold text-cyan-700 dark:text-cyan-300"><Globe2 className="h-4 w-4"/> Campaign Atlas</Link>{helpLink}<PageTips pageId="discover" /></div>
      </div>
      </HubbleArt>
    </section>
  );

  const tabList = (
    <div role="tablist" aria-label="Discover sections" className="ifund-tabbar mb-6" onKeyDown={(e)=>handleTablistKeyDown(e,setTab)}>
      {DISCOVER_TABS.map((item, index) => (
        <button key={item.id} type="button" role="tab" id={`discover-tab-${item.id}`} data-tab-id={item.id} tabIndex={tab === item.id ? 0 : -1}
          aria-selected={tab === item.id} aria-controls={`discover-panel-${item.id}`}
          onClick={() => setTab(item.id)}
          className={`ifund-interactive ifund-hub-tab min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold ${
            tab === item.id
              ? "border-transparent bg-primary text-primary-foreground shadow-md"
              : "border-border bg-card text-foreground hover:border-primary/40 hover:text-primary"
          }`}>
          {index + 1}. {item.label}
        </button>
      ))}
    </div>
  );

  useEffect(() => {
    let active = true;
    setError(null);
    setCampaigns(null);
    listActiveCampaigns({ limit: 100 })
      .then((items) => { if (active) setCampaigns(items); })
      .catch((e) => {
        if (!active) return;
        console.error("Discover load failed:", e?.name || "UnknownError");
        setError("We couldn't load campaigns. Please try again.");
      });
    return () => { active = false; };
  }, [refreshKey]);

  // The Globe tab renders Atlas on its own data, so it must not wait on
  // Discover's campaign fetch. It renders before the loading/error returns
  // below; Atlas carries its own loading, signed-out and error states.
  // Atlas renders a max-w-6xl <section> shell, so the header and tab bar sit
  // in a sibling container instead of nesting Atlas inside another padded
  // shell (which would double the page gutters on this tab).
  if (tab === "globe") {
    return (
      <main>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-10">{header}{tabList}</div>
        <div role="tabpanel" id="discover-panel-globe" aria-labelledby="discover-tab-globe">
          <Atlas />
        </div>
      </main>
    );
  }

  if (error) {
    return <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">{header}{tabList}<PageError message={error} onRetry={() => { setError(null); setCampaigns(null); setRefreshKey((k) => k + 1); }} /></main>;
  }
  if (!campaigns) {
    return <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">{header}{tabList}<CampaignGridSkeleton count={6} /></main>;
  }

  // B6: search matches title/summary/story, the category label (e.g.
  // "Planet & Environment"), organizer name when present, and location —
  // punctuation/diacritic-insensitive, multi-token (see urlState.mjs).
  const sectorCounts = Object.fromEntries(SECTORS.map((s) => [s.id, filterBySector(campaigns, s.id).length]));
  const filtered = sortDisasterReliefFirst(
    filterBySector(category === "all" ? campaigns : campaigns.filter((c) => c.category === category), sector)
      .filter((c) => campaignMatchesSearch(c, search, categoryLabels)));
  // Flagged campaigns are already first in `filtered` (see
  // sortDisasterReliefFirst); the section below names them so a visitor can
  // reach them directly, and the grid keeps them in the same order.
  const reliefCampaigns = filtered.filter((c) => c.disaster_relief === true);
  const editorialCampaigns = editorialIds
    .map((id) => campaigns.find((c) => c.id === id)).filter(Boolean);
  // Audit repair 2026-12-15: trending/editorial highlights must not repeat
  // as cards in the grid below. On the unfiltered view the grid excludes
  // highlighted ids (search/category views show every match, highlights
  // hidden). Relief list is text links, not cards, so it stays.
  const unfiltered = !search && category === "all" && sector === "all";
  const trendingCampaigns = unfiltered ? rankTrendingCampaigns(campaigns, 3) : [];
  const highlightedIds = new Set(unfiltered
    ? [...trendingCampaigns, ...editorialCampaigns].map((c) => c.id) : []);
  const gridCampaigns = filtered.filter((c) => !highlightedIds.has(c.id));
  const categories = ["all", ...Object.keys(categoryLabels)];
  const compared = compareIds.map((id) => campaigns.find((campaign) => campaign.id === id)).filter(Boolean);
  // B6/B5: every compare change announces the campaign and the N-of-3
  // count/limit; the status line below is the live region.
  const toggleCompare = (campaign) => {
    if (compareIds.includes(campaign.id)) {
      const next = compareIds.filter((value) => value !== campaign.id);
      setCompareIds(next);
      setCompareNotice(`${campaign.title} removed from comparison. ${next.length} of 3 selected.`);
    } else if (compareIds.length < 3) {
      const next = [...compareIds, campaign.id];
      setCompareIds(next);
      setCompareNotice(next.length >= 3
        ? `${campaign.title} added to comparison. 3 of 3 selected — comparison limit reached.`
        : `${campaign.title} added to comparison. ${next.length} of 3 selected.`);
    } else {
      setCompareNotice(`Comparison limit reached: 3 of 3 selected. Remove one to compare ${campaign.title}.`);
    }
  };
  const clearSearchAndFilters = () => {
    syncSearchLocal("");
    setSector("all");
    setSearchParams((current) => {
      const nextParams = new URLSearchParams(current);
      nextParams.delete("q");
      nextParams.delete("category");
      return nextParams;
    });
  };

  return (
    <main><PullToRefresh onRefresh={() => setRefreshKey((k) => k + 1)} className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Cosmic header (Sprint 2, 2026-11-25): Discover previously had no space
          hero and read as the only plain light page. The shared cosmic panel
          gives it the site's cosmic identity in both themes — dark cosmic in
          dark mode, light with the cosmic wash in light mode — without forcing
          a dark hero in light mode (see the html:not(.dark) .deep-space rule). */}
      {header}

      {tabList}

      <div role="tabpanel" id="discover-panel-discover" aria-labelledby="discover-tab-discover">
        {unfiltered && <RecommendedCampaigns campaigns={trendingCampaigns} />}

        <div className="relative mb-6">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search campaigns by name, cause, or organizer" placeholder="Search campaigns by name or cause…" className="pl-9 max-w-md" />
        </div>
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-foreground">Star Chart sectors</h2>
          <SectorFilter value={sector} onChange={setSector} counts={sectorCounts} />
        </div>
        <details className="ifund-stage ifund-stage-1 ifund-stage-outline ifund-stage-card mb-6 rounded-2xl bg-card px-4 py-2" open={category !== "all"}>
          <summary className="text-sm font-semibold text-foreground">1. Filter by category{category !== "all" ? `: ${categoryLabels[category]}` : ""}</summary>
        <SearchableSelect label="1. Filter by category — type to find" value={category}
          options={categories.map((c) => ({ value: c, label: c === "all" ? "All categories" : categoryLabels[c] }))}
          onChange={setCategory} className="mt-3 max-w-md" />
        <div className="mt-3 flex flex-wrap gap-2 pb-2 mb-6" role="group" aria-label="Filter campaigns by category">
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
              className={`ifund-interactive min-h-11 shrink-0 rounded-full px-4 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                category === c
                  ? "bg-primary font-semibold text-primary-foreground shadow-md ring-2 ring-primary/50"
                  : "border border-border bg-transparent font-medium text-muted-foreground hover:border-primary/40 hover:text-primary"
              }`}>
              {c === "all" ? "All" : categoryLabels[c]}
            </button>
          ))}
        </div>
        </details>

        <p ref={compareStatusRef} tabIndex={-1} role="status" aria-live="polite" className={compareNotice || compareIds.length ? "mb-4 text-sm text-muted-foreground" : "sr-only"}>{compareNotice || (compareIds.length ? `${compareIds.length} of 3 selected for comparison${compareIds.length >= 3 ? " — comparison limit reached" : ""}.` : "")}</p>
        {compared.length > 0 && (
          <section className="mb-6 rounded-2xl border border-border bg-card p-4 shadow-sm" aria-label="Campaign comparison">
            <div className="flex items-center justify-between gap-3 mb-3"><div><h2 className="font-display text-xl text-foreground">Compare campaigns</h2><p className="text-xs text-muted-foreground">Pick up to three to compare.</p></div><button type="button" onClick={clearCompare} className="ifund-interactive min-h-11 px-2 text-sm font-semibold text-primary underline underline-offset-4">Clear comparison</button></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><caption className="sr-only">Campaign comparison</caption><thead><tr className="text-left text-muted-foreground"><th scope="col" className="py-2 pr-3">Campaign</th><th scope="col" className="py-2 px-3">Category</th><th scope="col" className="py-2 px-3">Raised</th><th scope="col" className="py-2 px-3">Goal</th><th scope="col" className="py-2 pl-3">Supporters</th></tr></thead><tbody>{compared.map((campaign) => <tr key={campaign.id} className="border-t border-border"><td className="py-3 pr-3 font-medium text-foreground">{campaign.title}</td><td className="py-3 px-3">{categoryLabels[campaign.category] || "Other"}</td><td className="py-3 px-3">{money(campaign.raised_amount)}</td><td className="py-3 px-3">{money(campaign.goal_amount)}</td><td className="py-3 pl-3">{count(campaign.donor_count)}</td></tr>)}</tbody></table></div>
          </section>
        )}

        {editorialCampaigns.length > 0 && !search && category === "all" && sector === "all" && (
          <section className="ifund-stage ifund-stage-4 ifund-stage-outline mb-6 rounded-2xl bg-card p-4 sm:p-5" aria-label="Editorial picks">
            <h2 className="font-display text-xl text-foreground">2. Editorial picks</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Paid Premium campaigns chosen by IFund editors. Featuring does not guarantee donations.
            </p>
            <div className="ifund-card-grid mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {editorialCampaigns.map((c) => (
                <div key={c.id} className="min-w-0">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-300">Editorial pick</p>
                  <CampaignCard campaign={c} />
                </div>
              ))}
            </div>
          </section>
        )}

        {reliefCampaigns.length > 0 && (
          <section className="ifund-stage ifund-stage-2 ifund-stage-outline mb-6 rounded-2xl bg-card p-4 sm:p-5" aria-label="Disaster relief campaigns">
            <h2 className="font-display text-xl text-foreground">3. Disaster relief — verified area</h2>
            <p className="mt-1 text-sm text-muted-foreground">The area is verified. The need is each owner&rsquo;s own statement, not independently verified.</p>
            <details className="mt-2">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary underline underline-offset-4">What &ldquo;verified area&rdquo; means</summary>
              <p className="mt-1 text-sm text-muted-foreground">These campaigns are in areas with a verified disaster alert. Their owners say they need emergency help. They appear first below.</p>
            </details>
            <ul className="mt-3 space-y-1">
              {reliefCampaigns.map((c) => (
                <li key={c.id}>
                  <Link to={`/campaign/${c.id}`} className="text-sm font-semibold text-primary underline underline-offset-2">{c.title}</Link>
                  {c.location ? <span className="text-sm text-muted-foreground"> · {c.location}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        )}

        {gridCampaigns.length === 0 && highlightedIds.size === 0 ? (
          <div role="status" aria-live="polite" className="py-16 text-center">
            <p className="text-muted-foreground text-sm">
              {search || category !== "all" || sector !== "all"
                ? "No campaigns match your search and filters. Try different words, or clear them to see every campaign."
                : "No active campaigns in this category yet. Yours could be the first."}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {(search || category !== "all" || sector !== "all") && (
                <button type="button" onClick={clearSearchAndFilters} className="ifund-interactive inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground">
                  Clear search and filters
                </button>
              )}
              <Link to="/create" className="ifund-interactive inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">
                Start a campaign
              </Link>
            </div>
          </div>
        ) : gridCampaigns.length === 0 ? null : (
          <div className="ifund-card-grid grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {gridCampaigns.map((c) => <div key={c.id} className="min-w-0"><CampaignCard campaign={c} /><button type="button" onClick={() => toggleCompare(c)} disabled={!compareIds.includes(c.id) && compareIds.length >= 3} aria-pressed={compareIds.includes(c.id)} aria-label={compareIds.includes(c.id) ? `Remove ${c.title} from comparison` : `Compare ${c.title}`} className="ifund-interactive mt-2 min-h-11 w-full rounded-xl border border-cyan-400/40 bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60">{compareIds.includes(c.id) ? "Remove from comparison" : "Compare campaign"}</button></div>)}
          </div>
        )}
        <div className="mt-8"><NatureCredits /></div>
      </div>
    </PullToRefresh></main>
  );
}
