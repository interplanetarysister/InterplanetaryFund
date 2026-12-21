import React, { useState, useEffect, useCallback } from "react";
import { Link, useParams, useLocation, useNavigate } from "react-router-dom";
import CampaignLaunchSuccess from "@/components/campaigns/CampaignLaunchSuccess";
import { authClient } from "@/api/auth";
import { getCampaignDetail, listRelatedCampaigns, mapCampaign } from "@/api/publicData";
import { loadOwnerCampaign } from "@/api/ownerCampaigns";
import { Image } from "@/components/ui/image";
import { Badge } from "@/components/ui/badge";
import CampaignFundingCard from "@/components/campaigns/CampaignFundingCard";
import CampaignDonationDialog from "@/components/payments/CampaignDonationDialog";
import CampaignFollowButton from "@/components/campaigns/CampaignFollowButton";
import CampaignShareButton from "@/components/campaigns/CampaignShareButton";
import CampaignVisual from "@/components/campaigns/CampaignVisual";
import CampaignCard, { categoryLabels } from "@/components/campaigns/CampaignCard";
import { WaysToHelp } from "@/components/campaigns/WaysToHelp";
import { categoryDesign, resolveDesignChoice, templateCallout, templateCategory, templateStyle } from "@/lib/campaignTemplates";
import { Loader2, Heart, MapPin } from "lucide-react";
import PullToRefresh from "@/components/mobile/PullToRefresh";
import PrelaunchNotice from "@/components/prelaunch/PrelaunchNotice";
import { usePublicCampaignFundraising } from "@/lib/useFundraisingMode";
import PageError from "@/components/PageError";
import { CampaignFundingDonut, CampaignAgentFocus } from "@/components/analytics/CampaignMetrics";
import usePageMeta from "@/hooks/usePageMeta";
import { campaignMeta } from "@/lib/pageMeta.mjs";
import PlanetButton, { PlanetFeatureButton } from "@/components/planets/PlanetButton";
import { StepLinkCard } from "@/components/ui/StageKit";
import { milestoneBlooms, sectorForCategory } from "@/lib/sectorThemes.mjs";
import { campaignTheme, isCampaignVideo } from "@/lib/campaignTheme.mjs";
import { verifiedFundingProgress } from "@/lib/fundingTotals";
import { NatureCredits } from "@/components/campaigns/SectorFilter";


// Public-site port of the Base44 CampaignDetail page. Owner and admin tools
// (editing, distribution, outreach agents, AI coach, translations, supporter
// list, donation dialog) need a signed-in member and are not part of this
// slice. Following and sharing are available. Campaign checkout is live when
// the production payment health gate confirms verified-ledger availability.
export default function CampaignDetail() {
  const platformOnlyMode = !usePublicCampaignFundraising();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [campaign, setCampaign] = useState(null);
  const [ownerPreview, setOwnerPreview] = useState(false);
  const [donationOpen, setDonationOpen] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [related, setRelated] = useState([]);
  const [blogAuthor, setBlogAuthor] = useState(null);
  const [error, setError] = useState("");
  const requestVersion = React.useRef(0);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setError("");
    setNotFound(false);
    setCampaign(null);
    setRelated([]);
    setBlogAuthor(null);
    try {
      let c = await getCampaignDetail(id);
      if (version !== requestVersion.current) return;
      if (!c) {
        // Owner preview: a signed-in owner opening their own draft/paused
        // link sees it privately; everyone else still gets not-found.
        // loadOwnerCampaign is owner-scoped (owner_id = auth.uid()).
        try {
          const own = await loadOwnerCampaign(authClient(), id);
          if (version !== requestVersion.current) return;
          c = { ...mapCampaign(own), preview_only: own.status !== "active" };
          setOwnerPreview(own.status !== "active");
        } catch {
          if (version !== requestVersion.current) return;
          setNotFound(true); setCampaign(null); return;
        }
      } else setOwnerPreview(false);
      setNotFound(false);
      setCampaign(c);
      // Author is published-only; no unpublished blog or draft ownership leaks.
      authClient().rpc("ifund_public_campaign_blog_author", { p_campaign: c.id })
        .then(({ data, error }) => { if (version === requestVersion.current && !error) setBlogAuthor(data || null); })
        .catch(() => {});
      const rel = await listRelatedCampaigns(c.category, c.id).catch(() => []);
      if (version === requestVersion.current) setRelated(rel || []);
    } catch {
      if (version === requestVersion.current) setError("We couldn't load this campaign. Please try again.");
    }
  }, [id]);

  useEffect(() => { load(); return () => { requestVersion.current += 1; }; }, [load]);
  // B2: campaign name as document title + OG/Twitter/canonical/JSON-LD
  // once loaded (generic route title while loading/not found).
  usePageMeta(campaign ? campaignMeta(campaign) : null);

  useEffect(() => {
    if (!campaign || !location.hash) return;
    const targetId = location.hash.slice(1);
    if (!/^campaign-[a-z-]+$/.test(targetId)) return;
    const frame = window.requestAnimationFrame(() => {
      const responsiveId = targetId === "campaign-funding"
        ? (window.matchMedia("(min-width: 1024px)").matches ? "campaign-funding-desktop" : "campaign-funding-mobile")
        : targetId;
      const section = document.getElementById(responsiveId);
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
        section.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [campaign?.id, location.hash, location.key]);

  if (error) return <PageError message={error} onRetry={load} />;
  if (notFound) return <div role="status" className="text-center py-24 text-stone-500">Campaign not found.</div>;
  if (!campaign) return <div role="status" className="flex items-center justify-center h-[60vh]"><Loader2 className="w-6 h-6 animate-spin text-primary" aria-hidden="true" /><span className="sr-only">Loading campaign…</span></div>;

  const displayed = campaign;
  // The published page keeps the owner's chosen look: a deliberately picked
  // style, otherwise the category signature. The callout renders only from
  // stored template parameters — never from an empty or invented value.
  const detailStyle = templateStyle(campaign.template_style || templateCategory(campaign.category).style);
  const detailDark = detailStyle.id === "cosmic";
  // Story/callout cards are white in light mode (dark card token in dark
  // mode): the cosmic accent text-cyan-300 is 1.45:1 on white, so those
  // headings deepen to cyan-700 in light mode (5.36:1) and keep cyan-300
  // on the dark card (11.72:1). Other accents already pass on white.
  const cardAccent = detailDark ? "text-cyan-700 dark:text-cyan-300" : detailStyle.accent;
  const detailCallout = templateCallout(campaign.category, campaign.template_params || {});
  // The published page honours the stored design choice where it has a
  // rendering: the callout layout (list vs paragraph) and the emergency
  // hero banner. Section order is a preview/gallery property — this page
  // keeps its fixed accessible layout (title, funding, story, help,
  // sharing). The callout itself already honours toggle-callout and
  // toggle-line through templateCallout.
  const detailChoice = resolveDesignChoice(campaign.category, campaign.template_params || {});
  const detailDesign = categoryDesign(campaign.category);
  const showUrgentBanner = detailDesign.choice.effect === "hero" && detailDesign.choice.id === "hero_emphasis" && detailChoice === "banner";
  const campaignCanDonate = !platformOnlyMode && campaign.status === "active" && !campaign.preview_only;
  const textDirection = "auto";
  const scrollToFunding = () => {
    const section = document.getElementById("campaign-funding-mobile");
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    section?.focus({ preventScroll: true });
  };

  const sector = sectorForCategory(campaign.category);
  const theme = campaignTheme(campaign);
  const progress = verifiedFundingProgress(campaign);
  const blooms = milestoneBlooms(progress?.percentage);
  const gallery = [...new Set([campaign.cover_image_url, ...(Array.isArray(campaign.gallery_images) ? campaign.gallery_images : []), ...(Array.isArray(campaign.images) ? campaign.images : [])].filter(Boolean))];

  return (
    <main className="ifund-campaign-page ifund-campaign-theme" data-campaign-style={theme.style} data-campaign-sector={theme.sector}><PullToRefresh onRefresh={load} className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {location.state?.justPublished === true && campaign.status === "active" && <CampaignLaunchSuccess onClose={() => navigate(location.pathname + location.search, { replace: true, state: null })} />}
      {ownerPreview && <div role="status" className="mb-6 rounded-2xl border border-border bg-card p-4 text-sm">
        <strong>Private {campaign.status} preview — only you can see this.</strong>{" "}
        This link opens for you as the owner; it stays hidden from everyone else until you publish.{" "}
        <Link className="font-semibold text-primary underline" to={`/workspace/campaign/${campaign.id}`}>Open workspace to edit or publish</Link>
      </div>}
      {platformOnlyMode && <PrelaunchNotice className="mb-6" />}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Main column */}
        <div className="ifund-campaign-main lg:col-span-2 space-y-6">
          {showUrgentBanner && (
            <p className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white">Urgent · Emergency assistance</p>
          )}
          {/* Theme artwork is a header treatment, never a campaign upload.
              The actual photo/video (or clearly labelled sector scenery)
              occupies its own unobstructed visual slot below the title. */}
          <div data-sector={sector.id} className="ifund-sector ifund-campaign-hero rounded-2xl border p-5 sm:p-7">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge variant="outline" className="border-white/40 bg-white/10 text-white">{sector.label} sector · {categoryLabels[campaign.category] || "Other"}</Badge>
              {campaign.location && <Badge variant="outline" className="border-white/40 bg-white/10 text-white"><MapPin className="w-3 h-3 mr-1" />{campaign.location}</Badge>}
              {campaign.status && campaign.status !== "active" && <Badge variant="outline" className="capitalize border-white/40 bg-white/10 text-white">{campaign.status}</Badge>}
              {campaign.preview_only && <Badge variant="outline" className="border-amber-300/60 bg-amber-400/15 text-amber-100">Preview</Badge>}
              {campaign.disaster_relief === true && <Badge variant="outline" className="border-amber-300/60 bg-amber-400/15 text-amber-100">Disaster relief — verified area</Badge>}
            </div>
            {campaign.disaster_relief === true && (
              <p className="mb-2 text-sm text-slate-100">
                This campaign&rsquo;s area was verified against an authoritative disaster alert, and the owner confirmed they need emergency assistance because of it. The need described here is the owner&rsquo;s own statement — it has not been independently verified.
              </p>
            )}
            <div className="flex items-start justify-between gap-3">
              <h1 dir={textDirection} className="font-display text-3xl sm:text-4xl font-black leading-tight text-white drop-shadow-[0_1px_0_rgba(0,0,0,.4)]">{displayed.title}</h1>
            </div>
            {displayed.summary && <p dir={textDirection} className="mt-2 text-lg font-medium leading-relaxed whitespace-pre-wrap text-slate-100">{displayed.summary}</p>}
            {/* Inline on phones/tablets, so neither the cover nor global
                Account/ZENITH controls can be obscured by a floating CTA. */}
            <button type="button"
              onClick={campaignCanDonate ? () => setDonationOpen(true) : scrollToFunding}
              className="ifund-campaign-fuel lg:hidden mt-4 min-h-11 rounded-full px-5 py-3 font-bold flex items-center justify-center gap-2"
              aria-haspopup={campaignCanDonate ? "dialog" : undefined}
              aria-label={campaignCanDonate ? "Fuel This Mission — donate to this campaign" : "Donations are unavailable. Show funding details"}>
              <Heart className="w-5 h-5 shrink-0" aria-hidden="true" /> {campaignCanDonate ? <span>Fuel This Mission <span className="block text-xs font-semibold opacity-85">Donate Now</span></span> : "Funding details"}
            </button>
          </div>
          <CampaignVisual key={campaign.id} campaign={campaign} />
          <nav aria-label="Campaign sections" className="ifund-campaign-tabs grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StepLinkCard n={1} name="Story" hint="Mission Log — why this matters" to="#campaign-story" className="!p-4" />
            <StepLinkCard n={2} name="Updates" hint="Transmissions from the creator" to="#campaign-updates" className="!p-4" />
            <StepLinkCard n={3} name="Photos" hint="Visual Log — photos & media" to="#campaign-images" className="!p-4" />
            <StepLinkCard n={4} name="Timeline" hint="Launch, milestones & updates" to="#campaign-timeline" className="!p-4" />
            <StepLinkCard n={5} name="Supporters" hint="Verified supporters" to="#campaign-supporters" className="!p-4" />
            <StepLinkCard n={6} name="Flight Plan" hint="Ways to help" to="#campaign-support" className="!p-4" />
          </nav>
          {/* Phones: funding progress sits directly under the title. */}
          <div id="campaign-funding-mobile" tabIndex={-1} className="scroll-mt-24 lg:hidden">
            <CampaignFundingCard campaign={campaign} onDonate={() => setDonationOpen(true)} className="ifund-campaign-surface" />
          </div>
          {displayed.story && (
            <div id="campaign-story" tabIndex={-1} className="scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm">
              <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Mission Log — 1. The story</h2>
              <div className="ifund-editorial"><p dir={textDirection} className="text-stone-600 leading-relaxed whitespace-pre-wrap">{displayed.story}</p></div>
            </div>
          )}
          {detailCallout && !detailCallout.empty && (
            <div className="ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm">
              <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>{detailCallout.heading}</h2>
              {detailCallout.layout === "paragraph" ? (
                <p className="text-sm leading-relaxed text-stone-600">
                  {detailCallout.lines.map((line) => (line.list ? line.value.join(", ") : line.value)).join(" · ")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {detailCallout.lines.map((line) => (
                    <li key={line.key} className="text-sm leading-relaxed text-stone-600">
                      <span className="font-semibold text-stone-900">{line.label}: </span>
                      {line.list ? line.value.join(" · ") : line.value}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div data-sector={sector.id} className="ifund-sector space-y-3">
            <details className="ifund-log ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 px-6 py-3 shadow-sm">
              <summary className="font-display text-lg text-stone-900">Where the fuel goes<span className="text-sm font-medium text-stone-500"> — budget &amp; plan</span></summary>
              {detailCallout && !detailCallout.empty ? (
                <p className="mt-2 text-sm leading-relaxed text-stone-600">The creator&rsquo;s plan details are in the Mission Log above. IFund does not invent a budget breakdown the creator has not published.</p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-stone-600">No budget breakdown has been published for this campaign yet. The story above is the creator&rsquo;s own description of the need.</p>
              )}
              {progress && <p className="ifund-tabular mt-2 text-sm text-stone-600">Verified so far: ${progress.raised.toLocaleString()} of ${progress.goal.toLocaleString()} goal ({Math.round(progress.percentage)}%).</p>}
            </details>
            <details className="ifund-log ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 px-6 py-3 shadow-sm">
              <summary className="font-display text-lg text-stone-900">Planets &amp; thank-yous</summary>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">Planets are $1 lifetime points and status only — never cash. Giving a planet thanks the creator and funds IFund maintenance; it is separate from donating to this campaign.</p>
              <div className="mt-3"><PlanetButton type="campaign" id={campaign.id} /></div>
            </details>
            <details className="ifund-log ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 px-6 py-3 shadow-sm">
              <summary className="font-display text-lg text-stone-900">Common questions<span className="text-sm font-medium text-stone-500"> — FAQ</span></summary>
              <div className="mt-2 space-y-2 text-sm leading-relaxed text-stone-600">
                <p><strong className="text-stone-900">Where does my donation go?</strong> To this campaign through secure checkout. Optional platform support is separate and unchecked by default.</p>
                <p><strong className="text-stone-900">When can the creator withdraw?</strong> Eligible withdrawals start at $10. The platform fee (7% Free, 3% Premium, 1% Unlimited) is deducted once from the eligible withdrawal, not added to your checkout.</p>
                <p><strong className="text-stone-900">Are totals verified?</strong> Raised and donor totals shown here come from provider-verified donations only.</p>
              </div>
            </details>
            <section className="ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Campaign creator">
              <h2 className={`font-display text-xl mb-2 ${cardAccent}`}>Creator</h2>
              {blogAuthor ? (
                <>
                  <p className="text-sm text-stone-600">Published by <span className="font-semibold text-stone-900">{blogAuthor}</span> on IFund.</p>
                  <Link to={`/social?tab=stories&author=${encodeURIComponent(blogAuthor)}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4">Read the creator&rsquo;s blog</Link>
                </>
              ) : (
                <p className="text-sm leading-relaxed text-stone-600">Creator identity details are shared by the campaign owner on their IFund profile and posts. IFund does not publish a creator name it cannot verify here.</p>
              )}
            </section>
          </div>
          <section id="campaign-updates" tabIndex={-1} className="scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Campaign updates">
            <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Transmissions — 2. Updates</h2>
            <div data-sector={sector.id} className="ifund-sector mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Funding milestones">
              {blooms.map((bloom) => (
                <p key={bloom.mark} data-reached={bloom.reached} className="ifund-bloom rounded-xl px-3 py-2 text-center text-sm">
                  <span aria-hidden="true">{bloom.reached ? "✿ " : "· "}</span>
                  <span className="ifund-tabular font-bold">{bloom.mark}%</span>{" "}
                  <span className="text-stone-600">{bloom.known ? (bloom.reached ? "bloomed" : "not yet") : "awaiting verified totals"}</span>
                </p>
              ))}
            </div>
            {Array.isArray(campaign.updates) && campaign.updates.length > 0 ? (
              <ol className="space-y-4">{campaign.updates.map((u, i) => (
                <li key={u.id || i} className="rounded-xl border border-stone-200/70 p-4">
                  {u.title && <p className="font-semibold text-stone-900">{u.title}</p>}
                  {u.image_url && <img src={u.image_url} alt="" loading="lazy" className="mt-2 aspect-[16/9] w-full rounded-xl object-contain object-center bg-slate-950" />}
                  <p className="mt-2 text-sm leading-relaxed text-stone-600 whitespace-pre-wrap">{u.body || u.text || ""}</p>
                  <p className="mt-1 text-xs text-stone-500">
                    {u.source === "delegated_admin" ? "Shared by an IFund administrator on behalf of the creator"
                      : u.source === "executive" ? "Posted by the creator's executive agent"
                      : "Posted by the creator"}
                    {u.created_at ? " · " + new Date(u.created_at).toLocaleDateString() : ""}
                  </p>
                </li>))}</ol>
            ) : <p className="text-sm text-stone-600">No transmissions yet — watch this campaign orbit to hear when the creator posts an update.</p>}
          </section>
          <section id="campaign-images" tabIndex={-1} className="scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Campaign images">
            <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Visual Log — 3. Images</h2>
            {gallery.length === 0 && <p className="text-sm text-stone-600">No campaign images have been published yet.</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {gallery.map((src, i) => {
                // A single gallery item spans and centers in the frame
                // instead of sitting half-width at the left edge; the
                // whole uploaded image stays visible (contain, no crop).
                const solo = gallery.length === 1 ? "col-span-2 sm:col-span-3 mx-auto w-full max-w-2xl" : "";
                return isCampaignVideo(src)
                  ? <video key={i} src={src} controls playsInline preload="metadata" aria-label={`${displayed.title} video ${i + 1}`} className={`aspect-[4/3] w-full rounded-xl object-contain object-center bg-slate-950 ${solo}`} />
                  : <a key={i} href={src} target="_blank" rel="noopener noreferrer" aria-label={`Enlarge ${displayed.title} image ${i + 1} (opens full image in a new tab)`} className={`block rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${solo}`}>
                      <Image src={src} fittingType="fit" alt={`${displayed.title} image ${i + 1}`} className="aspect-[4/3] w-full rounded-xl object-contain object-center bg-slate-950" />
                    </a>;
              })}
            </div>
            {campaign.cover_image_is_ai && <p className="mt-2 text-xs text-muted-foreground">AI-generated illustration · People shown may represent the campaign subjects.</p>}
          </section>
          <section id="campaign-timeline" tabIndex={-1} className="scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Campaign timeline">
            <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Timeline — 4. The journey so far</h2>
            <ol className="space-y-3 text-sm text-stone-600">
              {campaign.created_at && <li><span className="font-semibold text-stone-900">{new Date(campaign.created_at).toLocaleDateString()}</span> — Mission launched on IFund.</li>}
              {campaign.disaster_relief === true && campaign.disaster_relief_since && <li><span className="font-semibold text-stone-900">{new Date(campaign.disaster_relief_since).toLocaleDateString()}</span> — Disaster-relief area verified against an authoritative alert.</li>}
              {blooms.filter((b) => b.reached).map((b) => (
                <li key={b.mark}><span className="font-semibold text-stone-900">{b.mark}% milestone</span> — reached on provider-verified donations.</li>
              ))}
              {Array.isArray(campaign.updates) && campaign.updates.filter((u) => u.created_at).map((u, i) => (
                <li key={u.id || i}><span className="font-semibold text-stone-900">{new Date(u.created_at).toLocaleDateString()}</span> — {u.title || "Creator update posted."}</li>
              ))}
            </ol>
            {!campaign.created_at && blooms.every((b) => !b.reached) && <p className="mt-2 text-sm text-stone-600">Timeline events appear here as the mission launches, updates and reaches verified milestones.</p>}
          </section>
          <section id="campaign-supporters" tabIndex={-1} className="scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Campaign supporters">
            <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Supporters — 5. Verified backing</h2>
            {progress ? (
              <p className="text-sm leading-relaxed text-stone-600">
                {Number.isInteger(Number(campaign.donor_count)) && campaign.donor_count !== null && campaign.donor_count !== "" && Number(campaign.donor_count) >= 0 && <><span className="ifund-tabular font-bold text-stone-900">{Number(campaign.donor_count)}</span> verified supporter{Number(campaign.donor_count) === 1 ? "" : "s"} · </>}<span className="ifund-tabular font-bold text-stone-900">${progress.raised.toLocaleString()}</span> raised of ${progress.goal.toLocaleString()} goal.
                Supporter names are shown only when a supporter chooses to share them; anonymous gifts stay anonymous. Every gift is recorded in the signed ledger and receipted to the giver.
              </p>
            ) : (
              <p className="text-sm leading-relaxed text-stone-600">Verified supporter totals appear here once provider-confirmed donations are recorded. IFund never shows invented supporter counts.</p>
            )}
          </section>
          <section id="campaign-support" tabIndex={-1} data-sector={sector.id} className="ifund-sector scroll-mt-24 ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 p-6 shadow-sm" aria-label="Flight Plan — ways to help">
            <h2 className={`font-display text-xl mb-3 ${cardAccent}`}>Flight Plan</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <a href="#campaign-story" className="ifund-interactive flex min-h-11 flex-col justify-center rounded-xl border border-stone-200 px-4 py-3 font-semibold text-stone-900">Chart it<span className="text-xs font-medium text-stone-500">Read the Mission Log</span></a>
              <a href="#campaign-share" className="ifund-interactive flex min-h-11 flex-col justify-center rounded-xl border border-stone-200 px-4 py-3 font-semibold text-stone-900">Signal Boost<span className="text-xs font-medium text-stone-500">Share this campaign</span></a>
              <div className="flex min-h-11 flex-col justify-center rounded-xl border border-stone-200 px-4 py-3"><CampaignFollowButton campaignId={campaign.id} status={campaign.status} /></div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-stone-500">Creators can withdraw eligible funds from $10. Watching a campaign is free and never charges you.</p>
            {Array.isArray(campaign.support_types) && campaign.support_types.length > 0 && (
              <div className="mt-4"><WaysToHelp supportTypes={campaign.support_types} groceryList={campaign.template_params?.grocery_list || ""} /></div>
            )}
          </section>
          <div data-sector={sector.id} className="ifund-sector space-y-3">
            <details className="ifund-log ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 px-6 py-3 shadow-sm">
              <summary className="font-display text-lg text-stone-900">Fuel costs<span className="text-sm font-medium text-stone-500"> — fees, in plain words</span></summary>
              <div className="mt-2 space-y-2 text-sm leading-relaxed text-stone-600">
                <p>Optional IFund platform support (10%) is unchecked by default and separate from your gift to this campaign.</p>
                <p>PayPal fees &amp; handling are 2.89% + $0.29 on one-time donations. Covering them is optional and can be reduced to $0 in checkout.</p>
                <p>The platform fee — 7% Free, 3% Premium, 1% Unlimited — is deducted once from the creator&rsquo;s eligible withdrawal (from $10), never added again to your checkout total.</p>
              </div>
            </details>
            <details className="ifund-log ifund-campaign-surface bg-white rounded-2xl border border-stone-200/70 px-6 py-3 shadow-sm">
              <summary className="font-display text-lg text-stone-900">Shields<span className="text-sm font-medium text-stone-500"> — trust &amp; safety</span></summary>
              <div className="mt-2 space-y-2 text-sm leading-relaxed text-stone-600">
                <p>Totals on this page are provider-verified donations only. Checkout happens in the secure payment dialog; IFund never asks for card details on this page.</p>
                <p>A campaign&rsquo;s story is the creator&rsquo;s own statement unless a section says otherwise. Disaster-relief areas are verified against authoritative alerts; the need itself is not independently verified.</p>
                <p>Something wrong with this campaign? <Link to="/help" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">Contact IFund support</Link></p>
              </div>
            </details>
          </div>
        </div>

        {/* Sidebar */}
        <div className="ifund-campaign-side space-y-5 lg:sticky lg:top-8 self-start">
          <div id="campaign-funding-desktop" tabIndex={-1} className="scroll-mt-24 hidden lg:block">
            <CampaignFundingCard campaign={campaign} onDonate={() => setDonationOpen(true)} className="ifund-campaign-surface" />
          </div>
          <div id="campaign-share" tabIndex={-1} className="scroll-mt-24"><CampaignShareButton campaign={campaign} /></div>
          <div className="ifund-campaign-surface rounded-xl border border-primary/30 bg-card px-4 py-2">
            <PlanetButton type="campaign" id={campaign.id} /> <PlanetFeatureButton type="campaign" id={campaign.id} />
          </div>
          <Link to={`/social?shareCampaign=${encodeURIComponent(campaign.id)}`} className="ifund-campaign-surface ifund-interactive block rounded-xl border border-primary/30 bg-card px-4 py-3 text-center text-sm font-semibold text-primary hover:bg-muted">Share this campaign on IFund Social</Link>
          <CampaignFollowButton campaignId={campaign.id} status={campaign.status} />
        </div>
      </div>

      <details className="ifund-campaign-surface ifund-stage ifund-stage-5 ifund-stage-outline ifund-stage-card mt-9 rounded-2xl bg-card px-5 py-4">
        <summary className="font-display text-xl text-foreground">Mission telemetry — 2. Campaign analytics</summary>
        <section className="mt-4 grid gap-5 lg:grid-cols-2" aria-label="Campaign analytics">
          <CampaignFundingDonut campaign={campaign} />
          <CampaignAgentFocus campaignId={campaign.id} />
        </section>
      </details>

      {related.length > 0 && (
        <details className="ifund-campaign-surface ifund-stage ifund-stage-6 ifund-stage-outline ifund-stage-card mt-10 rounded-2xl bg-card px-5 py-4">
          <summary className="font-display text-xl text-foreground">Nearby orbits — 3. Related campaigns</summary>
          <div className="ifund-card-grid mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {related.map((c) => <CampaignCard key={c.id} campaign={c} />)}
          </div>
        </details>
      )}

      <div className="mt-8"><NatureCredits /></div>

      <CampaignDonationDialog campaign={campaign} open={donationOpen} onOpenChange={setDonationOpen}
        onPaid={async () => { try { const fresh = await getCampaignDetail(id); if (fresh) setCampaign(fresh); } catch (_) {} }} />

    </PullToRefresh></main>
  );
}
