import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ChevronDown, Compass, LifeBuoy, LogIn, Sparkles } from "lucide-react";
import BrandLogo from "@/components/brand/BrandLogo";
import PromptComposer from "@/components/prompt/PromptComposer";
import LegalFooter from "@/components/LegalFooter";
import ThemeToggle from "@/components/ThemeToggle";
import MobileBottomNav from "@/components/MobileBottomNav";
import QuickActions from "@/components/QuickActions";
import { listActiveCampaigns } from "@/api/publicData";
import { useAuthSession } from "@/hooks/useAuthSession";
import HomeCampaignCards from "@/components/home/HomeCampaignCards";
import { splitHomeCampaigns } from "@/lib/homeCampaigns.mjs";
import { StepLinkCard } from "@/components/ui/StageKit";
import HubbleArt from "@/components/cosmic/HubbleArt";

// Public entry is deliberately focused. The full story lives at /our-story
// as a standalone page, while the established three-step creator remains at /create.
export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuthSession();
  const signedIn = Boolean(user && !user.is_anonymous);
  // Disaster-relief section (Phase 1): flagged campaigns appear on the
  // homepage, per the disaster-response spec. The fetch is opportunistic —
  // the section renders only when flagged campaigns exist, and a failed or
  // unconfigured public-data read must never break or shift the homepage,
  // so failures resolve silently to an empty section.
  const [homeCampaigns, setHomeCampaigns] = useState([]);
  useEffect(() => {
    let active = true;
    listActiveCampaigns({ limit: 100 })
      .then((items) => { if (active) setHomeCampaigns(items); })
      .catch(() => { if (active) setHomeCampaigns([]); });
    return () => { active = false; };
  }, []);
  // Relief keeps its own section; general campaigns render as cards below
  // it (splitHomeCampaigns excludes relief rows so nothing shows twice).
  const { relief: reliefCampaigns, general: generalCampaigns } = splitHomeCampaigns(homeCampaigns);
  function begin(prompt) {
    navigate("/create?manual=1", { state: { prompt, source: "home-what-if" } });
  }
  return <div className="ifund-public ifund-eclipse-deck relative min-h-dvh bg-[#080c18] text-white pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-28">
    <QuickActions user={signedIn ? user : null} />
    <MobileBottomNav user={signedIn ? user : null} />
    {/* Audit repair 2026-12-15: one <main> landmark covers the hero,
        campaign and explainer regions. The hero backdrop is an absolute
        layer behind header + main so the header stays outside <main>
        without splitting the landmark. */}
    <div aria-hidden="true" className="ifund-eclipse" />
    <div aria-hidden="true" className="ifund-motif" />
    <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8" aria-label="Home navigation">
        <Link to="/" aria-label="Interplanetary Fund home" className="inline-flex min-h-11 items-center"><BrandLogo size="sm" nameClassName="text-slate-100 text-sm" /></Link>
        <nav className="flex flex-wrap items-center justify-end gap-2 sm:gap-3" aria-label="Primary">
          <Link to="/our-story" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-slate-200 hover:bg-white/10">Our Story</Link>
          <Link to="/discover" className="hidden min-h-11 items-center rounded-xl px-3 text-sm font-medium text-slate-200 hover:bg-white/10 sm:inline-flex">Star Map</Link>
          <Link to="/help" className="hidden min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-200 hover:bg-white/10 sm:inline-flex"><LifeBuoy className="h-4 w-4" aria-hidden="true" /> Help Center</Link>
          <ThemeToggle className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-cyan-200/35 bg-white/10 px-3 text-white hover:bg-white/20" />
          <Link to={signedIn ? "/dashboard" : "/login"} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-cyan-200/35 bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/20">
            {signedIn ? "Mission Control" : <><LogIn className="h-4 w-4" aria-hidden="true" /> Log in</>}
          </Link>
        </nav>
      </header>
      <main id="main-content" tabIndex={-1} className="relative z-10">
      <section aria-label="Start a campaign" className="mx-auto flex min-h-[calc(100dvh-5rem)] max-w-5xl flex-col items-center justify-center px-5 py-14 text-center sm:px-8 sm:py-20"><div className="ifund-hero-text-scrim flex w-full flex-col items-center">
        <h1 className="ifund-marketing-hero max-w-4xl font-semibold tracking-tight">
          What if <span className="brand-gradient-text">anything</span> were possible?
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
          Start with an idea. Shape it into something real.
        </p>
        <PromptComposer id="home-what-if" variant="hero" label="What would you like to make possible?"
          placeholder="Describe what you want to make possible…"
          submitLabel="Launch Campaign" maxLength={1500}
          note="Your idea stays private until you choose to publish."
          onSubmit={begin} className="mt-9 w-full max-w-2xl !rounded-3xl !border-cyan-100/25 !bg-[#111a30]/95 !p-5 sm:!p-7" />
        {/* Hero strip well: dark in BOTH themes. Portrait hero content
            is taller than 100dvh, so this strip can fall past the
            eclipse layer onto the light surface — pale cyan/slate
            text there failed contrast. The well guarantees AA. */}
        <div className="ifund-home-hero-strip mt-7 w-full max-w-3xl">
        <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
          <Link to="/create?manual=1" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-cyan-300/40 px-5 font-semibold text-cyan-100 hover:bg-cyan-100/10"><Sparkles className="h-4 w-4" /> Launch Campaign</Link>
          <Link to="/discover" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/20 px-5 font-semibold text-slate-200 hover:bg-white/10"><Compass className="h-4 w-4" /> Star Map — explore campaigns</Link>
        </div>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {!signedIn && <Link to="/register" className="ifund-strip-cta inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyan-300 px-6 font-bold text-slate-950 hover:bg-cyan-200"><Sparkles className="h-5 w-5" /> Create free account</Link>}
          <Link to="/walkthrough" className="inline-flex min-h-12 items-center rounded-xl border border-cyan-200/50 px-5 font-semibold text-cyan-100 hover:bg-cyan-100/10">New? Take the walkthrough</Link>
          <Link to="/download" className="inline-flex min-h-12 items-center rounded-xl px-4 font-semibold text-cyan-200 underline underline-offset-4 hover:text-white">Get the IFund app</Link>
        </div>
        {/* One fetch, two labelled counts: the hero total is every active
            campaign loaded (capped at the 100-row fetch, hence "100+"),
            while the cards below show only the general subset — the same
            set the sector filter's "All" chip counts. Naming the subset
            keeps 28-vs-6 from reading as a contradiction. */}
        {homeCampaigns.length > 0 && <p className="mt-6 text-sm text-slate-200"><span className="ifund-tabular font-bold">{homeCampaigns.length >= 100 ? "100+" : homeCampaigns.length}</span> active missions in orbit right now{generalCampaigns.length < homeCampaigns.length ? <> — showing <span className="ifund-tabular font-bold">{generalCampaigns.length}</span> below, explore all on the Star Map</> : ""}.</p>}
        <a href="#missions-in-orbit" className="ifund-scroll-cue mt-4 text-sm font-semibold text-cyan-100">Missions in Orbit <ChevronDown className="h-4 w-4" aria-hidden="true" /></a>
        <p className="mt-2 text-xs text-slate-300">Eclipse artwork generated in-browser with CSS for Interplanetary Fund; no photograph.</p>
        {!signedIn && <p className="mt-6 text-sm text-slate-300">Already a member? <Link to="/login" className="inline-flex min-h-11 items-center font-semibold text-cyan-200 underline underline-offset-4">Log in</Link></p>}
        </div>
        </div>
      </section>
    {reliefCampaigns.length > 0 && (
      <section className="mx-auto max-w-6xl px-5 pb-2 pt-2 sm:px-8" aria-label="Disaster relief campaigns">
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 sm:p-6">
          <h2 className="text-xl font-semibold text-foreground">Disaster relief — verified area</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            These campaigns are in areas with a verified disaster alert. Their owners say they need emergency help. The area is verified. The need is each owner&rsquo;s own statement, not independently verified.
          </p>
          <ul className="mt-3 space-y-1">
            {reliefCampaigns.map((c) => (
              <li key={c.id}>
                <Link to={`/campaign/${c.id}`} className="text-sm font-semibold text-primary underline underline-offset-2">{c.title}</Link>
                {c.location ? <span className="text-sm text-muted-foreground"> · {c.location}</span> : null}
              </li>
            ))}
          </ul>
          <Link to="/discover" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4">See all disaster-relief campaigns <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>
    )}
    <section className="mx-auto max-w-6xl px-5 pt-10 sm:px-8" aria-label="Featured cosmic art">
      <div className="ifund-art-banner ifund-art-integrated">
        <HubbleArt surface="communityFeatured">
        <div className="ifund-art-overlay">
          <p className="text-sm font-semibold">A reef of new stars, a community of new beginnings</p>
          <p className="mt-1 text-sm text-muted-foreground">Every mission below is real and live. Campaign photos are each organizer&rsquo;s own — theme art never replaces them.</p>
        </div>
        </HubbleArt>
      </div>
      <div className="ifund-art-integrated mx-auto mt-4 max-w-sm sm:hidden"><HubbleArt surface="homeHeroMobile" decorative><div className="ifund-art-overlay"><p className="text-sm font-semibold">Missions in Orbit</p><a href="#missions-in-orbit" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">See real campaigns below</a></div></HubbleArt></div>
    </section>
    <div id="missions-in-orbit"><HomeCampaignCards campaigns={generalCampaigns} /></div>
    <section className="mx-auto grid max-w-6xl gap-4 px-5 py-12 sm:grid-cols-3 sm:px-8" aria-label="How IFund helps">
      {[
        [1, "Start with an idea", "Tell us what matters.", "/create?manual=1"],
        [2, "Make it your own", "Adjust it. Choose what to share.", "/templates"],
        [3, "Grow with support", "Connections, outreach, guidance.", "/agents"]
      ].map(([number,title,description,to])=><StepLinkCard key={number} n={number} name={title} hint={description} to={to} />)}
    </section>
    <div className="mx-auto flex max-w-6xl flex-wrap justify-center gap-5 px-5 pb-12 text-sm"><Link to="/our-story" className="inline-flex min-h-11 items-center gap-2 text-primary underline underline-offset-4">Our story <ArrowRight className="h-4 w-4" /></Link><Link to="/fundraising-partners" className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4">Fundraising partners</Link><Link to="/templates" className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4">Templates</Link><Link to="/plans" className="inline-flex min-h-11 items-center text-muted-foreground underline underline-offset-4">Warp Plans</Link></div>
    </main>
    {/* Default (theme-token) tone: the root's effective background is the
        theme-aware .ifund-public surface (light pastel / dark cosmic), which
        overrides bg-[#080c18] — only the hero keeps its own dark gradient.
        The dark tone's slate-300 links were 1.37:1 on the light surface. */}
    <LegalFooter />
  </div>;
}
