import { useEffect, useState } from "react";
import { Bot, Compass, PlusCircle, FolderKanban, ArrowUpRight, Sparkles } from "lucide-react";
import FollowFeed from "@/components/dashboard/FollowFeed";
import ReferralRewards from "@/components/referrals/ReferralRewards";
import PremiumOpportunity from "@/components/subscriptions/PremiumOpportunity";
import TrialCreationBalance from "@/components/subscriptions/TrialCreationBalance";
import { Link, useNavigate } from "react-router-dom";
import { authClient } from "@/api/auth";
import { listActiveCampaigns } from "@/api/publicData";
import { listMyCampaigns } from "@/api/ownerCampaigns";
import CampaignCard, { campaignCardHref } from "@/components/campaigns/CampaignCard";
import CampaignPickerRow from "@/components/campaigns/CampaignPickerRow";
import AnalyzeButton from "@/components/campaigns/AnalyzeButton";
import EventsDashboardSection from "@/components/dashboard/EventsDashboardSection";
import PromptComposer from "@/components/prompt/PromptComposer";
import { AgentIdentityIcon, AGENT_IDENTITIES } from "@/components/agents/AgentIdentityIcon";
import { AGENT_WORKSPACES } from "@/lib/agentWorkspaces.mjs";
import { agentToolHref } from "@/lib/agentFeatureRoutes.mjs";
import { observeDashboardSession } from "@/lib/dashboardSession";
import { TERMS_VERSION } from "@/lib/legalPolicy";
import { hasGuestNotice } from "@/lib/guestAccess";
import HubbleArt from "@/components/cosmic/HubbleArt";

export default function Dashboard() {
  const navigate = useNavigate();
  const [account, setAccount] = useState({ phase: "loading", user: null, campaigns: [], error: "", campaignsPending: true });
  const { user, phase: state, campaigns: myCampaigns, error: myCampaignError, campaignsPending } = account;
  // observeDashboardSession publishes "ready" twice per sign-in: first
  // with the verified user and campaigns still in flight ([]), then with
  // the loaded rows (or the load error). Rendering counts from the first
  // emission flashed 0/0/0 before the real numbers. The first ready for a
  // user therefore keeps campaignsPending on (skeleton, no numbers); the
  // next ready for the same user is the single resolved fetch state every
  // count below derives from.
  const applyAccount = (next) => setAccount((prev) => ({
    ...next,
    campaignsPending: next.phase === "ready"
      ? !(prev.phase === "ready" && prev.user?.id === next.user?.id)
      : next.phase === "loading",
  }));
  const [campaigns, setCampaigns] = useState([]);
  const [campaignError, setCampaignError] = useState("");
  const [publicPending, setPublicPending] = useState(true);
  useEffect(() => {
    let alive = true;
    let stopAccount;
    try {
      const client = authClient();
      stopAccount = observeDashboardSession(client, {
        // Preserve the verified owner transport and its lifecycle/RLS checks.
        loadCampaigns: () => listMyCampaigns(client),
        onChange: next => { if (alive) applyAccount(next); },
      });
      listActiveCampaigns({ limit: 12 }).then(items => {
        if (alive) { setCampaigns(items); setPublicPending(false); }
      }).catch(() => { if (alive) { setCampaignError("Public campaigns could not be loaded."); setPublicPending(false); } });
    } catch { setAccount({ phase: "error", user: null, campaigns: [], error: "" }); }
    return () => { alive = false; stopAccount?.(); };
  }, [navigate]);
  async function signOut() {
    try { const { error } = await authClient().auth.signOut(); if (error) throw error; navigate("/dashboard", { replace: true }); }
    catch { setAccount({ phase: "error", user: null, campaigns: [], error: "" }); }
  }
  if (state === "loading") return <main className="mx-auto max-w-5xl p-8"><h1 role="status" className="font-display text-3xl font-bold">Verifying your session…</h1></main>;
  if (state === "guest") return <main className="ifund-dashboard mx-auto max-w-5xl space-y-6 px-5 py-10 sm:px-8">
    <h1 className="font-display text-3xl font-bold">Welcome to IFund</h1>
    <p className="max-w-2xl text-muted-foreground">Browse freely. Sign up with email to create or publish. 2FA only at first withdrawal.</p>
    {typeof sessionStorage !== "undefined" && hasGuestNotice(sessionStorage, TERMS_VERSION) && <p className="rounded-xl border border-cyan-500/30 p-4 text-sm">Guest mode. Verified email needed to write or publish.</p>}
    <div className="flex flex-wrap gap-4"><Link className="min-h-12 rounded-xl bg-cyan-700 px-5 py-3 font-semibold text-white" to="/register?returnTo=%2Fwhat-if">Start a Mission with email</Link><Link to="/discover" className="min-h-12 rounded-xl border px-5 py-3 font-semibold">Explore campaigns</Link><Link to="/register" className="min-h-12 rounded-xl border px-5 py-3 font-semibold">Sign up with email</Link></div>
    <p className="text-sm"><Link to="/withdrawals" className="inline-flex min-h-11 items-center underline">Withdrawal identity verification</Link> is only needed before a payout can be requested.</p>
  </main>;
  if (state === "error") return <main role="alert" className="mx-auto max-w-5xl p-8"><h1 className="font-display text-3xl font-bold">Account services are unavailable.</h1><p className="mt-3"><Link className="inline-flex min-h-11 items-center underline" to="/login">Return to sign in</Link>.</p></main>;
  return <main className="ifund-dashboard mx-auto max-w-7xl space-y-7 px-4 py-6 sm:px-8 sm:py-9">
    <header className="ifund-dashboard-hero">
      <div className="relative z-10 max-w-2xl">
        <p className="ifund-dashboard-eyebrow !text-cyan-200">Your workspace</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">Make your what if happen.</h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-200">Campaigns, people, AI specialists — pick up where you left off.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/what-if" className="ifund-interactive ifund-dashboard-primary"><PlusCircle size={18}/> Start a Mission</Link>
          <button type="button" className="ifund-interactive ifund-dashboard-secondary" onClick={() => window.dispatchEvent(new CustomEvent("ifund-open-agent", { detail: { agent: "nexus" } }))}><Bot size={18}/> Ask your AI Team</button>
        </div>
        <PromptComposer
          id="dashboard-prompt"
          variant="hero"
          label="What would you like to make possible?"
          placeholder="Describe a need, an idea or a question. Nothing is published without you."
          submitLabel="Continue"
          note="Private by default. Turn on AI assistance in Permissions if you want suggestions."
          onSubmit={(prompt) => navigate("/create?manual=1", { state: { prompt, source: "home-what-if" } })}
          className="mt-5 max-w-2xl"
        />
      </div>
      <Sparkles size={170} strokeWidth={0.65} className="pointer-events-none absolute -right-4 -top-12 text-cyan-300/20 sm:right-10" aria-hidden="true"/>
    </header>
    <section className="ifund-art-banner ifund-art-integrated" aria-label="Mission Control horizon">
      <HubbleArt surface="dashboardHorizon" decorative>
      <div className="ifund-art-overlay">
        <p className="text-sm font-semibold">Mission Control</p>
        <p className="mt-1 text-sm text-muted-foreground">Your campaigns, people and AI specialists — one horizon. Nothing publishes, posts or pays without your approval.</p>
      </div>
      </HubbleArt>
    </section>
    <details className="ifund-stage-card ifund-night-card ifund-dashboard-card ifund-dashboard-module space-y-3 rounded-2xl border border-border bg-card p-4">
      <summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-semibold">1. Start here</h2></summary>
      <p className="text-sm text-muted-foreground">Private Mission from an idea. Fundraiser optional; nothing publishes without your review.</p>
      <div className="flex flex-wrap gap-3">
        <Link to="/what-if" className="ifund-interactive ifund-dashboard-primary">Open What If</Link>
        <Link to="/missions" className="ifund-interactive ifund-dashboard-secondary">My Missions</Link>
      </div>
    </details>
    <div className="ifund-dashboard-shortcuts">
      <Link to="/missions" className="ifund-interactive-card ifund-dashboard-shortcut"><FolderKanban size={21}/><span>My Missions</span><ArrowUpRight size={15} className="ml-auto"/></Link>
      <Link to="/discover" className="ifund-interactive-card ifund-dashboard-shortcut"><Compass size={21}/><span>Discover</span><ArrowUpRight size={15} className="ml-auto"/></Link>
      <Link to="/fund-your-mission" className="ifund-interactive-card ifund-dashboard-shortcut"><Compass size={21}/><span>Fund your Mission</span><ArrowUpRight size={15} className="ml-auto"/></Link>
      <Link to="/messaging" className="ifund-interactive-card ifund-dashboard-shortcut"><Bot size={21}/><span>Messaging</span><ArrowUpRight size={15} className="ml-auto"/></Link>
      <Link to="/analytics" className="ifund-interactive-card ifund-dashboard-shortcut"><Sparkles size={21}/><span>Command Center</span><ArrowUpRight size={15} className="ml-auto"/></Link>
    </div>
    <div className="ifund-card-grid grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={campaignsPending ? "Campaign snapshot — loading your campaign counts" : "Campaign snapshot"} aria-busy={campaignsPending || undefined}>
      {[
        { label: "Saved campaigns", value: myCampaigns.length },
        { label: "Active campaigns", value: myCampaigns.filter(c => c.status === "active").length },
        { label: "Drafts to finish", value: myCampaigns.filter(c => c.status === "draft").length },
      ].map(stat => (
        <div key={stat.label} className="ifund-dashboard-stat p-4">
          {campaignsPending
            ? <p className="flex h-9 items-center"><span className="block h-7 w-12 rounded-md bg-muted motion-safe:animate-pulse" /></p>
            : <p className="ifund-tabular text-3xl font-bold">{myCampaignError ? "—" : stat.value}</p>}
          <p className="text-xs text-muted-foreground">{stat.label}</p>
        </div>
      ))}
    </div>
    <details className="ifund-stage-card ifund-night-card ifund-dashboard-card ifund-dashboard-module rounded-2xl border border-border bg-card p-4">
      <summary className="flex min-h-11 cursor-pointer items-center"><h2 id="dashboard-agent-team-heading" className="text-xl font-bold">2. Ten agents, one workspace</h2></summary>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="ifund-dashboard-eyebrow">Your AI team</p>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">One chat with ZENITH; specialists work behind it. Nothing posts, sends, pays, or publishes without your approval.</p>
        </div>
        <Link to="/agents" className="ifund-interactive ifund-dashboard-secondary">Meet the team <ArrowUpRight size={15}/></Link>
      </div>
      <details className="ifund-stage-card mt-4 rounded-2xl border border-border p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">Meet your specialists</summary><ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {AGENT_WORKSPACES.map((role) => (
          <li key={role.identity}>
            <Link to={agentToolHref(role.identity)} className="flex min-h-[76px] flex-col gap-1.5 rounded-2xl border border-border p-3 transition hover:border-cyan-500/60 hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500">
              <AgentIdentityIcon identity={role.identity} size={40} />
              <span className="text-sm font-bold leading-none">{AGENT_IDENTITIES[role.identity].name}</span>
              <span className="text-xs leading-snug text-muted-foreground">{AGENT_IDENTITIES[role.identity].role}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">AI assistance is one switch for the whole team. Manage it in <Link to="/permissions?section=ai" className="inline-flex min-h-11 items-center underline">Permissions</Link>. Turning it off stops suggestions everywhere.</p></details>
    </details>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(260px,340px)]">
      <details className="ifund-stage-card ifund-night-card ifund-dashboard-card ifund-dashboard-module space-y-4 rounded-2xl border border-border bg-card p-4">
        <summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-bold">3. Your fundraising hub</h2></summary>
        <div><p className="ifund-dashboard-eyebrow">Build and manage</p>
          <p className="mt-2 text-sm text-muted-foreground">Campaigns, external fundraisers, verified finances. Only provider-confirmed totals shown.</p></div>
        <div className="ifund-card-grid grid gap-2 sm:grid-cols-2">
          <Link to="/campaigns" className="ifund-dashboard-mini-link">Manage campaigns <ArrowUpRight size={15}/></Link>
          <Link to="/fundraising-hub" className="ifund-dashboard-mini-link">Connected fundraisers <ArrowUpRight size={15}/></Link>
          <Link to="/ledger" className="ifund-dashboard-mini-link">Verified finances <ArrowUpRight size={15}/></Link>
          <Link to="/giving" className="ifund-dashboard-mini-link">My giving <ArrowUpRight size={15}/></Link>
        </div>
      </details>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">4. Following</summary><div className="mt-3"><FollowFeed ownerId={user?.id}/></div></details>
    </div>
    <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">5. Referrals &amp; rewards</summary><div className="mt-3"><ReferralRewards ownerId={user?.id} /></div></details>
    <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">6. Plan &amp; trial</summary><div className="mt-3 space-y-4"><PremiumOpportunity context="dashboard" /><TrialCreationBalance /></div></details>
    <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">7. Events &amp; experiences</summary><div className="mt-3"><EventsDashboardSection /></div></details>
    {myCampaignError && <p role="alert">{myCampaignError}</p>}
    {myCampaigns.length > 0 && <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center"><h2 className="text-xl font-semibold">8. Your saved campaigns ({myCampaigns.length})</h2></summary><p className="mb-3 mt-3 text-sm text-muted-foreground">Tap a campaign to continue, or Analyze for a full report.</p><ul className="space-y-2">{myCampaigns.map(c => <li key={c.id} className="flex items-center gap-2"><div className="min-w-0 flex-1"><CampaignPickerRow campaign={c} to={campaignCardHref(c)} /></div><AnalyzeButton id={c.id} /></li>)}</ul></details>}
    {campaignError && <p role="alert">{campaignError}</p>}
    {publicPending && <details aria-busy="true" className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 items-center font-semibold">9. Discover active campaigns</summary><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map(i => <span key={i} className="block h-28 rounded-2xl bg-muted motion-safe:animate-pulse" />)}</div></details>}
    {!publicPending && campaigns.length > 0 && <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">9. Discover active campaigns</summary><div className="mt-4 ifund-card-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{campaigns.map(c => <CampaignCard key={c.id} campaign={c} />)}</div></details>}
    <div className="flex justify-end"><button onClick={signOut} className="min-h-11 rounded-xl border border-border px-5 py-2 text-sm">Sign out</button></div>
  </main>;
}
