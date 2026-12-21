import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight, Link2, RefreshCw, ShieldCheck, Unplug, UsersRound } from "lucide-react";
import { validatePublicConnectionLink } from "@/lib/connectionLinkValidation.mjs";
import { connectionCapabilityReadiness } from "@/lib/connectionCapabilityReadiness.mjs";
import { OAUTH_CONSENT_SHARED, persistentLinkAgreement } from "@/lib/oauthConsent.mjs";
import { brandIconColor, connectedGlowStyle, platformBrandColor } from "@/lib/connectionCatalog.mjs";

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
// Instagram's brand is a gradient, not a flat color, so no single ?color=
// value can render it: the glyph is drawn inline from the simple-icons
// Instagram path (single path, CC0) filled with the official brand
// gradient (#FEDA75 -> #FA7E1E -> #D62976 -> #962FBF -> #4F5BD5).
const INSTAGRAM_ICON_PATH = "M7.03.084c-1.277.06-2.149.264-2.91.563a5.9 5.9 0 0 0-2.124 1.388a5.9 5.9 0 0 0-1.38 2.127C.321 4.926.12 5.8.064 7.076s-.069 1.688-.063 4.947s.021 3.667.083 4.947c.061 1.277.264 2.149.563 2.911c.308.789.72 1.457 1.388 2.123a5.9 5.9 0 0 0 2.129 1.38c.763.295 1.636.496 2.913.552c1.278.056 1.689.069 4.947.063s3.668-.021 4.947-.082c1.28-.06 2.147-.265 2.91-.563a5.9 5.9 0 0 0 2.123-1.388a5.9 5.9 0 0 0 1.38-2.129c.295-.763.496-1.636.551-2.912c.056-1.28.07-1.69.063-4.948c-.006-3.258-.02-3.667-.081-4.947c-.06-1.28-.264-2.148-.564-2.911a5.9 5.9 0 0 0-1.387-2.123a5.9 5.9 0 0 0-2.128-1.38c-.764-.294-1.636-.496-2.914-.55C15.647.009 15.236-.006 11.977 0S8.31.021 7.03.084m.14 21.693c-1.17-.05-1.805-.245-2.228-.408a3.7 3.7 0 0 1-1.382-.895a3.7 3.7 0 0 1-.9-1.378c-.165-.423-.363-1.058-.417-2.228c-.06-1.264-.072-1.644-.08-4.848c-.006-3.204.006-3.583.061-4.848c.05-1.169.246-1.805.408-2.228c.216-.561.477-.96.895-1.382a3.7 3.7 0 0 1 1.379-.9c.423-.165 1.057-.361 2.227-.417c1.265-.06 1.644-.072 4.848-.08c3.203-.006 3.583.006 4.85.062c1.168.05 1.804.244 2.227.408c.56.216.96.475 1.382.895s.681.817.9 1.378c.165.422.362 1.056.417 2.227c.06 1.265.074 1.645.08 4.848c.005 3.203-.006 3.583-.061 4.848c-.051 1.17-.245 1.805-.408 2.23c-.216.56-.477.96-.896 1.38a3.7 3.7 0 0 1-1.378.9c-.422.165-1.058.362-2.226.418c-1.266.06-1.645.072-4.85.079s-3.582-.006-4.848-.06m9.783-16.192a1.44 1.44 0 1 0 1.437-1.442a1.44 1.44 0 0 0-1.437 1.442M5.839 12.012a6.161 6.161 0 1 0 12.323-.024a6.162 6.162 0 0 0-12.323.024M8 12.008A4 4 0 1 1 12.008 16A4 4 0 0 1 8 12.008";
const INSTAGRAM_GRADIENT_STOPS = Object.freeze(["#FEDA75", "#FA7E1E", "#D62976", "#962FBF", "#4F5BD5"]);
const SHARING_CHOICES = [
  { value: "manual", label: "I'll share it myself" },
  { value: "draft", label: "Help me prepare a draft (free)" },
  { value: "review", label: "Review each post first (free)" },
  { value: "off", label: "Don't suggest this platform" },
];
// Agent auto-posting is Premium (paid subscribers) and only exists for
// platforms with a publish adapter — today Facebook Pages. The server
// enforces both; this option is never shown for other platforms.
const AUTO_POST_CHOICE = { value: "auto", label: "Auto-post agent drafts (Premium)" };
const AUTO_POST_PLATFORMS = new Set(["facebook"]);

export function BrandMark({ platform, size = "small", tone = "muted", glow = false }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [platform.id]);
  // useId contains colons; strip them so the gradient id is a plain fragment.
  const gradientId = "ig-" + useId().replace(/:/g, "");
  const slug = ICON_OVERRIDES[platform.id] || platform.icon || platform.id;
  // Brand color is ALWAYS requested: gating ?color= on tone === "color"
  // rendered every not-yet-set-up secure platform (Facebook, Instagram,
  // Pinterest, Twitch) black, because the glyph then fell back to
  // currentColor. "Unavailable" is conveyed by dimming the chip, never by
  // removing the brand color.
  const displayColor = brandIconColor(platformBrandColor(platform));
  const source = "https://api.iconify.design/simple-icons/" + encodeURIComponent(slug) + ".svg" +
    "?color=" + encodeURIComponent(displayColor);
  const letters =
    platform.name
      .replace(/[^a-zA-Z0-9 ]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((x) => x[0])
      .join("")
      .toUpperCase() || "?";
  const iconSize = size === "large" ? "size-9" : size === "tile" ? "size-6" : "size-7";
  // Instagram is the one gradient brand: an inline SVG filled with its
  // official gradient. Every other platform uses the colored Iconify SVG;
  // the letters fallback keeps the brand color too.
  const icon = platform.id === "instagram" && !failed
    ? <svg viewBox="0 0 24 24" aria-hidden="true" className={iconSize + " shrink-0"}>
        <defs><linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          {INSTAGRAM_GRADIENT_STOPS.map((stop, i) => <stop key={stop} offset={(i / (INSTAGRAM_GRADIENT_STOPS.length - 1)) * 100 + "%"} stopColor={stop}/>)}
        </linearGradient></defs>
        <path fill={"url(#" + gradientId + ")"} d={INSTAGRAM_ICON_PATH}/>
      </svg>
    : failed
      ? <span className="font-bold" style={{color: displayColor}}>{letters}</span>
      : <img src={source} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className={iconSize + " object-contain"}/>;
  // .brand-mark-disc (index.css) is a white chip in BOTH themes: the global
  // dark-mode remap turns plain bg-white surfaces dark, which left
  // near-black glyphs (X, Threads, GitHub, Notion, TikTok, …) as black
  // marks on a dark disc. The disc keeps the true brand glyph readable in
  // dark mode without lightening any brand. Same size in both themes, so
  // no layout shift; 48px/64px chips keep the 44px touch target.
  return (
    <span
      aria-hidden="true"
      className={
        "brand-mark-disc inline-flex shrink-0 items-center justify-center rounded-2xl border border-border/70 shadow-sm " +
        (size === "large" ? "size-16" : size === "tile" ? "size-10" : "size-12") + (tone === "muted" ? " opacity-60" : "")
      }
      style={{ borderBottomColor: platform.accent, ...(glow ? connectedGlowStyle(platform) : {}) }}
    >
      {icon}
    </span>
  );
}

function VerifiedLabel({ row, link }) {
  if (row?.status === "connected" && row.verified_at)
    return (
      <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 size={15} aria-hidden="true" /> Securely connected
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
    runtimeReady,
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
    selectedState,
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
  const disconnectConfirmId = useId();
  const sharingChoices = selected && AUTO_POST_PLATFORMS.has(selected.id)
    ? [...SHARING_CHOICES.slice(0, 3), AUTO_POST_CHOICE, SHARING_CHOICES[3]]
    : SHARING_CHOICES;
  if (!selected) return null;
  return (
    <section id="connection-details" className="space-y-5 rounded-3xl border border-border bg-card p-5 text-card-foreground sm:p-7" aria-label={selected.name + " connection instructions"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <BrandMark platform={selected} size="large" tone={selectedState==="unavailable"?"muted":"color"} glow={selectedState==="connected"} />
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
          ? "Add an existing fundraiser from " + sourcePlatform + " so you can return to its public page and pair it with an IFund campaign."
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
          <ShieldCheck size={17} aria-hidden="true" />
          {busy === "start" ? "Opening sign-in…" : consentOpen ? (consentChecked ? "Continue to " + selected.name + " sign-in" : "Review the request below") : isLinked ? "Reconnect securely" : "Connect securely"}
        </button>}
        {selected.site && (
          <a href={selected.site} target="_blank" rel="noopener noreferrer" className={BUTTON}>
            Open {selected.name} <ChevronRight size={16} aria-hidden="true" />
          </a>
        )}
        {isLinked && (
          <button type="button" className={BUTTON} disabled={Boolean(busy)} onClick={() => manage("refresh")}>
            <RefreshCw size={16} aria-hidden="true" />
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
              <ShieldCheck size={17} aria-hidden="true" />Continue to {selected.name} sign-in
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
        {isLinked
          ? <>Your {selected.name} account is already securely connected. Reconnect is unavailable right now, so there is nothing you need to redo — use Check connection to verify it, or open the official site.</>
          : !user ? <>Sign in to connect {selected.name} securely. You can still save a public page link or open the official site.</> : <>Secure sign-in for {selected.name} isn&apos;t set up yet. IFund still needs to register its {selected.name} app and connect it here. You can still save a public page link or open the official site.</>}
      </p>}
      {isLinked && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm">
          Your {selected.name} account is securely connected. Review each share before posting outside IFund.
        </div>
      )}
      {account && (
        <div className="space-y-3 rounded-xl border border-border p-4">
          {confirmDisconnect ? (
            <div id={disconnectConfirmId} className="space-y-3">
              <p className="text-sm">Disconnect {selected.name} from IFund? Your existing posts on {selected.name} will remain there.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => manage("disconnect")} disabled={Boolean(busy)} className={BUTTON + " text-destructive"}>
                  <Unplug size={16} aria-hidden="true" /> {busy === "disconnect" ? "Disconnecting…" : "Confirm disconnect"}
                </button>
                <button type="button" className={BUTTON} onClick={() => setConfirmDisconnect(false)}>
                  Keep connected
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={BUTTON} aria-expanded={confirmDisconnect} aria-controls={disconnectConfirmId} onClick={() => setConfirmDisconnect(true)}>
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
              type="url" autoComplete="url" autoCapitalize="off" spellCheck={false} inputMode="url"
              required
              value={linkInput}
              maxLength={1500}
              placeholder={selected.site || "https://example.com/my-page"}
              onChange={(event) => setLinkInput(event.target.value)}
              className={INPUT}
            />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            My label (optional)
            <input type="text" value={linkLabel} maxLength={100} onChange={(event) => setLinkLabel(event.target.value)} className={INPUT} placeholder="My fundraising page" />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Pair with an IFund campaign (optional)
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
                <Link2 size={16} aria-hidden="true" />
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
          <p className="text-xs text-muted-foreground">Free: agents prepare drafts and you approve and post each one. Premium subscribers can choose Auto-post so agent drafts publish to your connected Page on submit — turn it off here any time. Posting activates once this platform is approved and connected.</p>
          <label className="block space-y-2 text-sm font-medium">
            My sharing preference
            <select className={INPUT} value={selectedChoice} disabled={!user || Boolean(busy)} onChange={(event) => saveChoice(event.target.value)}>
              {sharingChoices.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          {selectedChoice === "auto" && <p role="status" className="text-xs text-muted-foreground">Auto-post is on for {selected.name}. Agent drafts will publish without a per-post review while your subscription and connection stay active.</p>}
          <Link to="/social" className={BUTTON}>
            Write a Social Feed update
          </Link>
        </div>
      )}

      {selected.kind === "crowdfunding" && (
        <div className="flex flex-wrap gap-3">
          <Link to="/campaigns" className={BUTTON}>
            <UsersRound size={16} aria-hidden="true" /> Manage IFund campaigns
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
            <p>Connection service ready: {runtimeReady === null || runtimeReady === undefined ? "unknown" : String(runtimeReady)} (Admin &gt; Integrations names the exact runtime item when this is false)</p>
            <p>Provider grant: {account?.status || "no stored record"}</p>
            <p>TETHER publishing check: {connectionCapabilityReadiness({record:account,authorizationEnabled:canStart}).reason}</p>
            {diagnosticError && <p>Read errors: {diagnosticError}</p>}
            <Link to="/admin/integrations" className="inline-flex min-h-11 items-center underline">
              Open admin integrations
            </Link>
          </div>
        </details>}
    </section>
  );
}
