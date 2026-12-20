import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, RefreshCw, Search } from "lucide-react";
import CampaignShareConnections from "@/components/connections/CampaignShareConnections";
import EclipseGeminiCard from "@/components/media/EclipseGeminiCard";
import PublishComposer from "@/components/connections/PublishComposer";
import ConnectionDetailPanel, { BUTTON, INPUT, PRIMARY, BrandMark } from "@/components/connections/ConnectionDetailPanel";
import { useConnectionWorkspace } from "@/hooks/useConnectionWorkspace";
import { CONNECTION_PLATFORMS, OAUTH_PLATFORM_IDS, PLATFORM_KIND_NAMES, selectedConnectionPlatform, matchesStoredConnection, connectedGlowStyle, connectionStatus } from "@/lib/connectionCatalog.mjs";

// The Connections page is a shell over useConnectionWorkspace +
// ConnectionDetailPanel: the connect flow (authorization request, host-checked
// provider sign-in, owner-scoped RPCs) lives in the shared hook and panel so
// the onboarding connections step runs the exact same logic.
export default function Connections() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("connect") || params.get("platform") || params.get("provider");
  const selected = selectedConnectionPlatform(requested) || CONNECTION_PLATFORMS[0];
  const workspace = useConnectionWorkspace(selected);
  const {
    user,
    sessionStatus,
    records,
    links,
    campaigns,
    providerReady,
    runtimeReady,
    connected,
    knownConnections,
    activity,
    loading,
    recordError,
    helpConsent,
    chooseHelp,
    busy,
    refresh,
  } = workspace;
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");

  const tiles = useMemo(
    () =>
      CONNECTION_PLATFORMS.filter(
        (p) => (category === "all" || p.kind === category) && (!search || (p.name + " " + p.kind).toLowerCase().includes(search.trim().toLowerCase())),
      ),
    [category, search],
  );

  // One status source (connectionStatus over live readiness + verified
  // records), shared with the analysis Groups stage: Connected /
  // Available to connect / Secure sign-in not set up yet. Readiness is
  // only "known" once the signed-in load finished; before that (or signed
  // out) secure platforms read as status-unavailable, never as ready or
  // as definitively unset up.
  const readinessKnown = !loading && sessionStatus !== "signed-out" && Boolean(user?.id);
  const statusFor = (platform) => connectionStatus(platform, {
    connected: records.some((row) => row.status === "connected" && row.verified_at && matchesStoredConnection(row, OAUTH_PLATFORM_IDS[platform.id])),
    providerReady, runtimeReady, readinessKnown,
  });
  const secureAvailable = CONNECTION_PLATFORMS.filter((p) => p.method === "secure" && statusFor(p).state === "available").length;
  const secureNotSetUp = CONNECTION_PLATFORMS.filter((p) => p.method === "secure" && statusFor(p).state === "not_set_up").length;

  function choosePlatform(platform) {
    // Merge into existing params: this panel is embedded in
    // /permissions?section=platforms, and replacing the whole query
    // string would drop section= and bounce the member to AI settings.
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("connect", platform.id);
      return next;
    });
  }

  // Bottom padding clears the fixed Account / Ask IFund pills (mobile pill
  // zone is ~130px tall, desktop ~80px) so content scrolled to the end of
  // the page is never hidden under them.
  // Embedded-only panel: renders inside the ManagePermissions platforms
  // section (/connections renders ManagePermissions), under the host page
  // h1 — section + h2 keep a single main landmark and heading outline.
  return (
    <section className="mx-auto max-w-6xl space-y-7 px-4 pb-36 pt-8 sm:px-6 sm:pt-10 md:pb-28">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.17em] text-cyan-700 dark:text-cyan-300">Your accounts</p>
          <h2 className="font-display text-3xl font-bold">Connections</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">Your fundraising pages and accounts, together. Pick a platform for its steps.</p>
        </div>
        <Link to="/profile" className={BUTTON}>
          Back to profile
        </Link>
      </header>

      <details className="ifund-stage-card rounded-2xl border border-cyan-700/40 bg-card p-5 sm:p-6"><summary className="font-semibold">Campaign email identity</summary><section aria-label="IFund campaign email identity" className="mt-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h3 className="text-lg font-bold">Connect using your IFund campaign email</h3>
            <p className="text-sm text-muted-foreground">
              A unique @interplanetaryfund.com address is an optional account identity for paid IFund subscribers. Premium members must explicitly select the additional $1/month email option. A reserved address cannot be used until recurring payment and incoming mail routing are verified; it is not a separate sign-in.
            </p>
          </div>
          <Link to="/subscriptions#campaign-email" className={PRIMARY}>
            Manage email option
          </Link>
        </div>
      </section></details>
      <section className="ifund-card-grid grid max-w-3xl grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Connection overview">
        <div className="min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-[11px] leading-tight text-muted-foreground">Actively connected</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums" aria-busy={loading}>{loading ? "—" : connected.length}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-[11px] leading-tight text-muted-foreground">Available to connect</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums" aria-busy={loading}>{loading ? "—" : secureAvailable}</p>
          <p className="text-[11px] leading-tight text-muted-foreground">secure sign-in ready</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-[11px] leading-tight text-muted-foreground">Secure sign-in not set up yet</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums" aria-busy={loading}>{loading ? "—" : secureNotSetUp}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-[11px] leading-tight text-muted-foreground">Saved public pages</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums" aria-busy={loading}>{loading ? "—" : links.length}</p>
        </div>
      </section>

      <EclipseGeminiCard />

      {knownConnections.length > 0 && (
        <section className="space-y-2" aria-label="Active connected platforms">
          <h3 className="text-lg font-semibold">1. Your connected accounts</h3>
          <div className="flex flex-wrap gap-2">
            {knownConnections.map(({ provider, row }) => (
              <button
                key={row.id}
                type="button"
                onClick={()=>choosePlatform(provider)}
                data-connection-state="connected" aria-label={provider.name+" — Securely connected"}
                style={connectedGlowStyle(provider)}
                className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-emerald-500/30 bg-card px-3 text-sm font-semibold hover:border-primary"
              >
                <BrandMark platform={provider} tone="color" />
                <span>{provider.name}</span>
                <CheckCircle2 size={16} className="text-emerald-600" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4" aria-label="Choose a platform">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold">2. Choose a platform</h3>
            <p className="text-sm text-muted-foreground">Select an icon to see the connection options and account instructions.</p>
          </div>
          <button type="button" disabled={loading} onClick={() => refresh()} className={BUTTON}>
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            Refresh accounts
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Platform categories">
          {Object.entries(PLATFORM_KIND_NAMES).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)} className={BUTTON + (category === id ? " border-primary bg-primary/10" : "")}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative block max-w-lg">
          <Search size={17} className="pointer-events-none absolute left-3 top-3 text-muted-foreground" />
          <input type="search" inputMode="search" autoComplete="off" aria-label="Search platforms" className={INPUT + " pl-10"} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a platform…" />
        </label>
        {/* Compact tiles (owner 2026-12-17): 3 across on phones, container-sized
          auto-fill from sm; cards size to content, never row-stretched. */}
        <div className="ifund-card-grid grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(112px,1fr))]" aria-label="Platform icons">
          {tiles.map((platform) => {
            const active = selected.id === platform.id;
            const savedLink = links.some((link) => link.provider === platform.id);
            const verified = records.some((row) => row.status === "connected" && row.verified_at && matchesStoredConnection(row, OAUTH_PLATFORM_IDS[platform.id]));
            const status=statusFor(platform);
            const state=status.state;
            const stateLabel=sessionStatus==="signed-out" && state==="checking" ? "Sign in to check connection status" : status.label;
            return (
              <button
                type="button"
                key={platform.id}
                aria-pressed={active}
                aria-controls="connection-details"
                aria-label={platform.name+" — "+stateLabel} data-connection-state={state}
                onClick={()=>choosePlatform(platform)}
                title={"View " + platform.name + " connection steps — " + stateLabel}
                style={state==="connected"?connectedGlowStyle(platform):undefined}
                className={
                  "relative flex min-h-[6rem] min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border bg-card px-1.5 py-2 text-center text-xs font-semibold leading-tight hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
                  (active ? "border-primary ring-2 ring-primary/30" : state==="connected" ? "border-emerald-500/50" : "border-border")
                }
              >
                <BrandMark platform={platform} size="tile" tone={state==="not_set_up"||state==="checking"?"muted":"color"} />
                <span title={platform.name} className="w-full min-w-0 break-normal">{platform.name}</span>
                <span className="w-full min-w-0 break-normal text-[10px] font-medium leading-tight text-muted-foreground">{sessionStatus==="signed-out" && state==="checking" ? "Sign in to check" : status.shortLabel}</span>
                {(verified || savedLink) && (
                  <span className={"absolute right-1 top-1 size-2.5 rounded-full " + (verified ? "bg-emerald-500" : "bg-cyan-500")} aria-label={verified ? "Securely connected" : "Saved page link"} />
                )}
              </button>
            );
          })}
        </div>
        {tiles.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No matching platforms. Try another name or category.</p>}
      </section>

      <ConnectionDetailPanel workspace={workspace} />

      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-5"><summary className="font-semibold">3. IFund connection help</summary><section className="mt-3 space-y-4" aria-label="Optional IFund connection guidance">
        <p className="text-sm text-muted-foreground">
          Choose whether IFund can help you prepare platform connection steps and drafts when you ask. You can change this choice at any time. This never signs in to your outside accounts, sends messages, or publishes posts for you.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">{helpConsent?.enabled === true ? "Help is on" : "Help is off"}</span>
          <button type="button" disabled={Boolean(busy) || loading} className={BUTTON} onClick={()=>chooseHelp(helpConsent?.enabled!==true)}>
            {busy === "help" ? "Saving…" : helpConsent?.enabled === true ? "Turn off help" : "Turn on help"}
          </button>
          <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" to="/agents">
            Open the IFund team
          </Link>
        </div>
      </section></details>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">4. Share a campaign</summary><div className="mt-3"><CampaignShareConnections campaigns={campaigns} /></div></details>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">5. Post to a connected platform</summary><div className="mt-3"><PublishComposer connected={connected} providerReady={providerReady} campaigns={campaigns} user={user}/></div></details>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-5"><summary className="font-semibold">6. Recent connection activity</summary><section className="mt-3 space-y-3" aria-label="Your connection activity">
        {activity.length === 0 ? (
          <p className="text-sm text-muted-foreground">Your connected accounts and saved pages will appear here after you add them.</p>
        ) : (
          <ol className="space-y-3">
            {activity.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm">
                <span>{item.text}</span>
                <time className="text-xs text-muted-foreground" dateTime={item.created_at}>
                  {new Date(item.created_at).toLocaleDateString()}
                </time>
              </li>
            ))}
          </ol>
        )}
      </section></details>
      {recordError && (
        <div role="alert" className="rounded-xl border border-amber-500/30 p-4 text-sm">
          {recordError}
        </div>
      )}
      {loading && (
        <div role="status" className="flex items-center gap-2 text-sm">
          <Loader2 size={16} className="animate-spin" />
          Updating your connections…
        </div>
      )}
      {sessionStatus === "signed-out" && (
        <div className="rounded-2xl border border-border p-4 text-sm">
          <p>Sign in to save links + sharing preferences.</p>
          <Link className="mt-2 inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fconnections">
            Sign in to IFund
          </Link>
        </div>
      )}
      <section className="flex flex-wrap gap-3 border-t border-border pt-5 text-sm">
        <Link to="/agents" className={BUTTON}>
          Ask the IFund team for help
        </Link>
        <Link to="/social" className={BUTTON}>
          Social Feed
        </Link>
        <Link to="/help" className={BUTTON}>
          Connection help
        </Link>
      </section>
    </section>
  );
}
