import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, RefreshCw, Search } from "lucide-react";
import CampaignShareConnections from "@/components/connections/CampaignShareConnections";
import PublishComposer from "@/components/connections/PublishComposer";
import ConnectionDetailPanel, { BUTTON, INPUT, PRIMARY, BrandMark } from "@/components/connections/ConnectionDetailPanel";
import { useConnectionWorkspace } from "@/hooks/useConnectionWorkspace";
import { CONNECTION_PLATFORMS, OAUTH_PLATFORM_IDS, PLATFORM_KIND_NAMES, selectedConnectionPlatform, matchesStoredConnection } from "@/lib/connectionCatalog.mjs";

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
    connected,
    knownConnections,
    activity,
    readyToAdd,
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

  function choosePlatform(platform) {
    setParams({connect:platform.id});
  }

  return (
    <main className="mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.17em] text-cyan-600 dark:text-cyan-300">Your accounts</p>
          <h1 className="font-display text-3xl font-bold">Connections</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">Keep the fundraising pages, social profiles, and accounts you use together. Select a platform to see the steps for that account.</p>
        </div>
        <Link to="/profile" className={BUTTON}>
          Back to profile
        </Link>
      </header>

      <section aria-label="iFund campaign email identity" className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/5 to-violet-500/5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-lg font-bold">Connect using your iFund campaign email</h2>
            <p className="text-sm text-muted-foreground">
              A unique @interplanetaryfund.com address is an optional account identity for paid iFund subscribers. Basic members must explicitly select the additional $1/month email option. A reserved address cannot be used until recurring payment and incoming mail routing are verified; it is not a separate sign-in.
            </p>
          </div>
          <Link to="/subscriptions#campaign-email" className={PRIMARY}>
            Manage email option
          </Link>
        </div>
      </section>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Connection overview">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Actively connected</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{connected.length}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Available to add</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{readyToAdd}</p>
        </div>
        <div className="col-span-2 rounded-2xl border border-border bg-card p-4 sm:col-span-1">
          <p className="text-xs text-muted-foreground">Saved public pages</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{links.length}</p>
        </div>
      </section>

      {knownConnections.length > 0 && (
        <section className="space-y-2" aria-label="Active connected platforms">
          <h2 className="text-lg font-semibold">Your connected accounts</h2>
          <div className="flex flex-wrap gap-2">
            {knownConnections.map(({ provider, row }) => (
              <button
                key={row.id}
                type="button"
                onClick={()=>choosePlatform(provider)}
                className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-emerald-500/30 bg-card px-3 text-sm font-semibold hover:border-primary"
              >
                <BrandMark platform={provider} />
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
            <h2 className="text-xl font-semibold">Choose a platform</h2>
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
          <input type="search" aria-label="Search platforms" className={INPUT + " pl-10"} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a platform…" />
        </label>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-8" aria-label="Platform icons">
          {tiles.map((platform) => {
            const active = selected.id === platform.id;
            const savedLink = links.some((link) => link.provider === platform.id);
            const verified = records.some((row) => row.status === "connected" && row.verified_at && matchesStoredConnection(row, OAUTH_PLATFORM_IDS[platform.id]));
            return (
              <button
                type="button"
                key={platform.id}
                aria-pressed={active}
                aria-controls="connection-details"
                onClick={()=>choosePlatform(platform)}
                title={"View " + platform.name + " connection steps"}
                className={
                  "relative flex min-h-28 flex-col items-center justify-start gap-2 rounded-2xl border bg-card px-2 py-3 text-center text-xs font-semibold leading-tight hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " +
                  (active ? "border-primary ring-2 ring-primary/30" : "border-border")
                }
              >
                <BrandMark platform={platform} />
                <span className="break-words">{platform.name}</span>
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

      <section className="space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Optional iFund connection guidance">
        <h2 className="text-xl font-semibold">iFund connection help</h2>
        <p className="text-sm text-muted-foreground">
          Choose whether iFund can help you prepare platform connection steps and drafts when you ask. You can change this choice at any time. This never signs in to your outside accounts, sends messages, or publishes posts for you.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">{helpConsent?.enabled === true ? "Help is on" : "Help is off"}</span>
          <button type="button" disabled={Boolean(busy) || loading} className={BUTTON} onClick={()=>chooseHelp(helpConsent?.enabled!==true)}>
            {busy === "help" ? "Saving…" : helpConsent?.enabled === true ? "Turn off help" : "Turn on help"}
          </button>
          <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" to="/agents">
            Open the iFund team
          </Link>
        </div>
      </section>
      <CampaignShareConnections campaigns={campaigns} />
      <PublishComposer connected={connected} providerReady={providerReady} campaigns={campaigns} user={user}/>
      <section className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-label="Your connection activity">
        <h2 className="text-xl font-semibold">Recent connection activity</h2>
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
      </section>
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
          <p>Explore the platforms above. Sign in when you&apos;re ready to save your account links and sharing preferences.</p>
          <Link className="mt-2 inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fconnections">
            Sign in to iFund
          </Link>
        </div>
      )}
      <section className="flex flex-wrap gap-3 border-t border-border pt-5 text-sm">
        <Link to="/agents" className={BUTTON}>
          Ask the iFund team for help
        </Link>
        <Link to="/social" className={BUTTON}>
          Social Feed
        </Link>
        <Link to="/help" className={BUTTON}>
          Connection help
        </Link>
      </section>
    </main>
  );
}
