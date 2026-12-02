import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight, Link2, RefreshCw, ShieldCheck, Unplug, UsersRound } from "lucide-react";
import { validatePublicConnectionLink } from "@/lib/connectionLinkValidation.mjs";
import { connectionCapabilityReadiness } from "@/lib/connectionCapabilityReadiness.mjs";
import { OAUTH_CONSENT_SHARED, persistentLinkAgreement } from "@/lib/oauthConsent.mjs";

export const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40";
export const PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
export const INPUT = "min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";

const ICON_OVERRIDES = {
  wordpress_com: "wordpress",
  google_contacts: "googlecontacts",
  google_photos: "googlephotos",
  one_drive: "onedrive",
  microsoft_teams: "microsoftteams",
  outlook: "microsoftoutlook",
};
const SHARING_CHOICES = [
  { value: "manual", label: "I'll share it myself" },
  { value: "draft", label: "Help me prepare a draft" },
  { value: "review", label: "Ask me to review first" },
  { value: "off", label: "Don't suggest this platform" },
];

export function BrandMark({ platform, size = "small" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [platform.id]);
  const slug = ICON_OVERRIDES[platform.id] || platform.icon || platform.id;
  const source = "https://api.iconify.design/simple-icons/" + encodeURIComponent(slug) + ".svg";
  const letters =
    platform.name
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0])
      .join("")
      .toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className={
        "inline-flex shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-white text-slate-900 shadow-sm " +
        (size === "large" ? "size-16" : "size-12")
      }
      style={{ borderBottomColor: platform.accent }}
    >
      {failed ? (
        <span className="font-bold">{letters}</span>
      ) : (
        <img
          src={source}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className={size === "large" ? "size-9 object-contain" : "size-7 object-contain"}
        />
      )}
    </span>
  );
}

function VerifiedLabel({ row, link }) {
  if (row?.status === "connected" && row.verified_at)
    return (
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 size={15} /> Securely connected
      </span>
    );
  if (row && row.status !== "disconnected") return <span className="text-sm text-amber-700 dark:text-amber-300">Finish connecting</span>;
  if (link) return <span className="text-sm text-cyan-700 dark:text-cyan-300">Public page saved</span>;
  return <span className="text-sm text-muted-foreground">Choose how to connect</span>;
}

// The per-platform connection detail panel, shared by the Connections page
// and the onboarding connections step. Moved verbatim from
// apps/web/src/pages/Connections.jsx; the connect flow itself lives in
// useConnectionWorkspace, so both surfaces run the exact same logic:
// authorization request + persistent-link tick first, provider sign-in only
// after the tick, host-checked redirect, owner-scoped RPCs.
export default function ConnectionDetailPanel({ workspace }) {
  const {
    selected,
    user,
    adminStatus,
    campaigns,
    providerReady,
    loading,
    diagnosticError,
    busy,
    notice,
    error,
    confirmDisconnect,
    setConfirmDisconnect,
    consent,
    consentOpen,
    consentChecked,
    setConsentChecked,
    setConsentProvider,
    linkInput,
    setLinkInput,
    linkLabel,
    setLinkLabel,
    pairedCampaign,
    setPairedCampaign,
    selectedOAuth,
    account,
    saved,
    canStart,
    isLinked,
    selectedChoice,
    sourcePlatform,
    canSaveLink,
    instructions,
    requestConnect,
    manage,
    saveLink,
    removeLink,
    saveChoice,
  } = workspace;
  if (!selected) return null;
  return (
    <section id="connection-details" className="space-y-5 rounded-3xl border border-border bg-card p-5 sm:p-7" aria-label={selected.name + " connection instructions"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <BrandMark platform={selected} size="large" />
          <div>
            <h2 className="text-2xl font-bold">{selected.name}</h2>
            <p className="text-sm text-muted-foreground">
              {selected.kind === "crowdfunding" ? "Fundraising page" : selected.kind === "social" ? "Social profile" : "Account connection"}
            </p>
          </div>
        </div>
        <VerifiedLabel row={account} link={saved} />
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        {selected.kind === "crowdfunding"
          ? "Add an existing fundraiser from " + sourcePlatform + " so you can return to its public page and pair it with an iFund campaign."
          : selected.kind === "social"
            ? "Keep your " + sourcePlatform + " profile close to your campaigns and choose how you want to prepare future updates."
            : "Access your " + sourcePlatform + " account through its official sign-in page."}
      </p>
      <div className="rounded-2xl border border-border/70 bg-muted/20 p-4">
        <h3 className="font-semibold">How to connect</h3>
        <ol className="mt-3 space-y-2 text-sm">
          {instructions.map((step, i) => (
            <li className="flex gap-3" key={i}>
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap gap-3">
        {canStart && <button type="button" className={PRIMARY} disabled={Boolean(busy)||loading} onClick={()=>requestConnect()}>
          <ShieldCheck size={17} />
          {busy === "start" ? "Opening sign-in…" : consentOpen ? (consentChecked ? "Continue to " + selected.name + " sign-in" : "Review the request below") : isLinked ? "Reconnect securely" : "Connect securely"}
        </button>}
        {selected.site && (
          <a href={selected.site} target="_blank" rel="noopener noreferrer" className={BUTTON}>
            Open {selected.name} <ChevronRight size={16} />
          </a>
        )}
        {isLinked && (
          <button type="button" className={BUTTON} disabled={Boolean(busy)} onClick={() => manage("refresh")}>
            <RefreshCw size={16} />
            {busy === "refresh" ? "Checking…" : "Check connection"}
          </button>
        )}
      </div>
      {consentOpen && consent && (
        <div role="group" aria-label={"Authorization request for " + selected.name} className="space-y-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
          <h3 className="font-semibold">Authorization request — {selected.name}</h3>
          <p className="text-sm text-muted-foreground">
            Before you sign in on {selected.name}, here is what IFund is asking for. You will still review and approve this request on {selected.name} itself, with your own account.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {consent.requests.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="text-sm">{OAUTH_CONSENT_SHARED.stored}</p>
          <p className="text-sm">{OAUTH_CONSENT_SHARED.persistent}</p>
          <p className="text-sm">{OAUTH_CONSENT_SHARED.publishing}</p>
          <p className="text-sm">{OAUTH_CONSENT_SHARED.financial}</p>
          <p className="text-sm">{OAUTH_CONSENT_SHARED.disconnect}</p>
          <label className="flex items-start gap-2 text-sm font-medium">
            <input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary" />
            <span>{persistentLinkAgreement(selected.name)}</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={PRIMARY} disabled={!consentChecked || Boolean(busy) || loading} onClick={() => manage("start")}>
              <ShieldCheck size={17} />Continue to {selected.name} sign-in
            </button>
            <button
              type="button"
              className={BUTTON}
              onClick={() => {
                setConsentProvider(null);
                setConsentChecked(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {selectedOAuth && !loading && !canStart && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-200">
        Secure sign-in for {selected.name} isn&apos;t set up yet. IFund still needs to register its {selected.name} app and connect it here. You can still save a public page link or open the official site.
      </p>}
      {isLinked && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm">
          Your {selected.name} account is securely connected. Review each share before posting outside iFund.
        </div>
      )}
      {account && (
        <div className="space-y-3 rounded-xl border border-border p-4">
          {confirmDisconnect ? (
            <>
              <p className="text-sm">Disconnect {selected.name} from iFund? Your existing posts on {selected.name} will remain there.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => manage("disconnect")} disabled={Boolean(busy)} className={BUTTON + " text-destructive"}>
                  <Unplug size={16} /> {busy === "disconnect" ? "Disconnecting…" : "Confirm disconnect"}
                </button>
                <button type="button" className={BUTTON} onClick={() => setConfirmDisconnect(false)}>
                  Keep connected
                </button>
              </div>
            </>
          ) : (
            <button type="button" className={BUTTON} onClick={() => setConfirmDisconnect(true)}>
              Disconnect {selected.name}
            </button>
          )}
        </div>
      )}

      {canSaveLink && (
        <form className="space-y-4 rounded-2xl border border-border p-4" onSubmit={saveLink}>
          <div>
            <h3 className="font-semibold">Save a public {selected.kind === "crowdfunding" ? "fundraiser" : "profile"} link</h3>
            <p className="mt-1 text-xs text-muted-foreground">This saves a page address privately. It does not sign in to the outside service or read your earnings.</p>
          </div>
          <label className="block space-y-1 text-sm font-medium">
            Public page address
            <input
              type="url"
              required
              value={linkInput}
              maxLength={1500}
              placeholder={selected.site || "https://example.com/my-page"}
              onChange={(event) => setLinkInput(event.target.value)}
              className={INPUT}
              autoComplete="url"
            />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            My label (optional)
            <input type="text" value={linkLabel} maxLength={100} onChange={(event) => setLinkLabel(event.target.value)} className={INPUT} placeholder="My fundraising page" />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Pair with an iFund campaign (optional)
            <select value={pairedCampaign} className={INPUT} onChange={(event) => setPairedCampaign(event.target.value)}>
              <option value="">Keep this page separate</option>
              {campaigns.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title || "Untitled campaign"}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            {user ? (
              <button disabled={Boolean(busy) || loading} className={PRIMARY} type="submit">
                <Link2 size={16} />
                {busy === "save-link" ? "Saving…" : saved ? "Update saved link" : "Save public link"}
              </button>
            ) : (
              <Link to="/login?returnTo=%2Fconnections" className={PRIMARY}>
                Sign in to save
              </Link>
            )}
            {saved && validatePublicConnectionLink(selected.id,saved.page_url).ok && (
              <a className={BUTTON} href={saved.page_url} target="_blank" rel="noopener noreferrer">
                Open saved page
              </a>
            )}
            {saved && (
              <button type="button" disabled={Boolean(busy)} className={BUTTON} onClick={removeLink}>
                Remove saved link
              </button>
            )}
          </div>
        </form>
      )}

      {selected.kind === "social" && (
        <div className="space-y-3 rounded-2xl border border-border p-4">
          <h3 className="font-semibold">How do you want help sharing?</h3>
          <p className="text-xs text-muted-foreground">Choose the type of suggestions you prefer. This setting does not post to outside accounts or grant anyone permission to post for you.</p>
          <label className="block space-y-2 text-sm font-medium">
            My sharing preference
            <select className={INPUT} value={selectedChoice} disabled={!user || Boolean(busy)} onChange={(event) => saveChoice(event.target.value)}>
              {SHARING_CHOICES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <Link to="/social" className={BUTTON}>
            Write a Social Feed update
          </Link>
        </div>
      )}

      {selected.kind === "crowdfunding" && (
        <div className="flex flex-wrap gap-3">
          <Link to="/campaigns" className={BUTTON}>
            <UsersRound size={16} /> Manage iFund campaigns
          </Link>
          <Link to="/discover" className={BUTTON}>
            Explore campaigns
          </Link>
        </div>
      )}
      {notice && <p role="status" className="rounded-xl border border-emerald-500/30 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {error && (
        <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {adminStatus==="admin" && <details className="rounded-xl border border-border p-4 text-xs">
        <summary className="cursor-pointer font-semibold">Administrator diagnostics</summary>
          <div className="mt-3 space-y-2 break-words">
            <p>Provider ID: {selectedOAuth || selected.id}</p>
            <p>Secure sign-in ready: {selectedOAuth ? String(providerReady[selectedOAuth] === true) : "not applicable"}</p>
            <p>Provider grant: {account?.status || "no stored record"}</p>
            <p>LINK publishing check: {connectionCapabilityReadiness({record:account,authorizationEnabled:canStart}).reason}</p>
            {diagnosticError && <p>Read errors: {diagnosticError}</p>}
            <Link to="/admin/integrations" className="inline-flex min-h-11 items-center underline">
              Open admin integrations
            </Link>
          </div>
        </details>}
    </section>
  );
}
