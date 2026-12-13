import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, ChevronRight, Link2, Loader2, RefreshCw, Search, ShieldCheck, Unplug, UsersRound } from "lucide-react";
import CampaignShareConnections from "@/components/connections/CampaignShareConnections";
import PublishComposer from "@/components/connections/PublishComposer";
import { authClient } from "@/api/auth";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { CONNECTION_PLATFORMS, OAUTH_PLATFORM_IDS, PLATFORM_KIND_NAMES, selectedConnectionPlatform, connectionSteps, matchesStoredConnection, brandIconColor, connectedGlowStyle, connectionIconState, platformBrandColor } from "@/lib/connectionCatalog.mjs";
import { validatePublicConnectionLink } from "@/lib/connectionLinkValidation.mjs";
import { connectionCapabilityReadiness } from "@/lib/connectionCapabilityReadiness.mjs";
import { OAUTH_CONSENT_SHARED, oauthConsent, persistentLinkAgreement } from "@/lib/oauthConsent.mjs";

const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
const INPUT = "min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm";
const ICON_OVERRIDES = { wordpress_com: "wordpress", google_contacts: "googlecontacts", google_photos: "googlephotos", one_drive: "onedrive", microsoft_teams: "microsoftteams", outlook: "microsoftoutlook" };
// Instagram's brand is a gradient, not a flat color, so no single ?color=
// value can render it: the glyph is drawn inline from the simple-icons
// Instagram path (single path, CC0) filled with the official brand
// gradient (#FEDA75 -> #FA7E1E -> #D62976 -> #962FBF -> #4F5BD5).
const INSTAGRAM_ICON_PATH = "M7.03.084c-1.277.06-2.149.264-2.91.563a5.9 5.9 0 0 0-2.124 1.388a5.9 5.9 0 0 0-1.38 2.127C.321 4.926.12 5.8.064 7.076s-.069 1.688-.063 4.947s.021 3.667.083 4.947c.061 1.277.264 2.149.563 2.911c.308.789.72 1.457 1.388 2.123a5.9 5.9 0 0 0 2.129 1.38c.763.295 1.636.496 2.913.552c1.278.056 1.689.069 4.947.063s3.668-.021 4.947-.082c1.28-.06 2.147-.265 2.91-.563a5.9 5.9 0 0 0 2.123-1.388a5.9 5.9 0 0 0 1.38-2.129c.295-.763.496-1.636.551-2.912c.056-1.28.07-1.69.063-4.948c-.006-3.258-.02-3.667-.081-4.947c-.06-1.28-.264-2.148-.564-2.911a5.9 5.9 0 0 0-1.387-2.123a5.9 5.9 0 0 0-2.128-1.38c-.764-.294-1.636-.496-2.914-.55C15.647.009 15.236-.006 11.977 0S8.31.021 7.03.084m.14 21.693c-1.17-.05-1.805-.245-2.228-.408a3.7 3.7 0 0 1-1.382-.895a3.7 3.7 0 0 1-.9-1.378c-.165-.423-.363-1.058-.417-2.228c-.06-1.264-.072-1.644-.08-4.848c-.006-3.204.006-3.583.061-4.848c.05-1.169.246-1.805.408-2.228c.216-.561.477-.96.895-1.382a3.7 3.7 0 0 1 1.379-.9c.423-.165 1.057-.361 2.227-.417c1.265-.06 1.644-.072 4.848-.08c3.203-.006 3.583.006 4.85.062c1.168.05 1.804.244 2.227.408c.56.216.96.475 1.382.895s.681.817.9 1.378c.165.422.362 1.056.417 2.227c.06 1.265.074 1.645.08 4.848c.005 3.203-.006 3.583-.061 4.848c-.051 1.17-.245 1.805-.408 2.23c-.216.56-.477.96-.896 1.38a3.7 3.7 0 0 1-1.378.9c-.422.165-1.058.362-2.226.418c-1.266.06-1.645.072-4.85.079s-3.582-.006-4.848-.06m9.783-16.192a1.44 1.44 0 1 0 1.437-1.442a1.44 1.44 0 0 0-1.437 1.442M5.839 12.012a6.161 6.161 0 1 0 12.323-.024a6.162 6.162 0 0 0-12.323.024M8 12.008A4 4 0 1 1 12.008 16A4 4 0 0 1 8 12.008";
const INSTAGRAM_GRADIENT_STOPS = Object.freeze(["#FEDA75", "#FA7E1E", "#D62976", "#962FBF", "#4F5BD5"]);
const TRUSTED_LOGIN_HOSTS = {
  facebook_pages: ["facebook.com"], instagram: ["instagram.com"],
  youtube: ["accounts.google.com"], google: ["accounts.google.com"],
  linkedin: ["linkedin.com"], tiktok: ["tiktok.com"], x: ["x.com", "twitter.com"],
  discord: ["discord.com"], github: ["github.com"], twitch: ["twitch.tv"],
  slack: ["slack.com"], patreon: ["patreon.com"], eventbrite: ["eventbrite.com"],
  pinterest: ["pinterest.com"], reddit: ["reddit.com"]
};
const SHARING_CHOICES = [
  {value:"manual",label:"I'll share it myself"},
  {value:"draft",label:"Help me prepare a draft (free)"},
  {value:"review",label:"Review each post first (free)"},
  {value:"off",label:"Don't suggest this platform"}
];
// Agent auto-posting is Premium (paid subscribers) and only exists for
// platforms with a publish adapter — today Facebook Pages. The server
// enforces both; this option is never shown for other platforms.
const AUTO_POST_CHOICE = {value:"auto",label:"Auto-post agent drafts (Premium)"};
const AUTO_POST_PLATFORMS = new Set(["facebook"]);

function BrandMark({ platform, size = "small", tone = "muted", glow = false }) {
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
  const letters = platform.name.replace(/[^a-zA-Z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0,2).map(x => x[0]).join("").toUpperCase() || "?";
  const iconSize = size === "large" ? "size-9" : "size-7";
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
  return <span aria-hidden="true" className={"brand-mark-disc inline-flex shrink-0 items-center justify-center rounded-2xl border border-border/70 shadow-sm " + (size==="large" ? "size-16" : "size-12") + (tone === "muted" ? " opacity-60" : "")} style={{borderBottomColor:platform.accent, ...(glow ? connectedGlowStyle(platform) : {})}}>
    {icon}
  </span>;
}
function VerifiedLabel({ row, link }) {
  if (row?.status === "connected" && row.verified_at) return <span className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={15}/> Securely connected</span>;
  if (row && row.status !== "disconnected") return <span className="text-sm text-amber-700 dark:text-amber-300">Finish connecting</span>;
  if (link) return <span className="text-sm text-cyan-700 dark:text-cyan-300">Public page saved</span>;
  return <span className="text-sm text-muted-foreground">Choose how to connect</span>;
}
function hostIsTrusted(provider, url) {
  const hosts=TRUSTED_LOGIN_HOSTS[provider] || [];
  try {
    const u=new URL(url);
    return u.protocol==="https:" && !u.username && !u.password &&
      hosts.some(host => u.hostname===host || u.hostname.endsWith("."+host));
  } catch { return false; }
}
export default function Connections() {
  const { user, status: sessionStatus } = useAuthSession();
  const adminStatus = useAdminAccess(user);
  const [params, setParams] = useSearchParams();
  const requested = params.get("connect") || params.get("platform") || params.get("provider");
  const selected = selectedConnectionPlatform(requested) || CONNECTION_PLATFORMS[0];
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState([]);
  const [links, setLinks] = useState([]);
  const [choices, setChoices] = useState([]);
  const [helpConsent, setHelpConsent] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [providerReady, setProviderReady] = useState({});
  const [runtimeReady, setRuntimeReady] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recordError, setRecordError] = useState("");
  const [diagnosticError, setDiagnosticError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState("");
  const busyLock = useRef(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [consentProvider, setConsentProvider] = useState(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [linkInput, setLinkInput] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [pairedCampaign, setPairedCampaign] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(Boolean(user?.id));
    setRecordError("");
    setDiagnosticError("");
    if (!user?.id) {
      setRecords([]); setLinks([]); setChoices([]); setCampaigns([]); setProviderReady({}); setRuntimeReady(null); setHelpConsent(null);
      setLoading(false);
      return () => { active = false; };
    }
    async function load() {
      const client = authClient();
      const jobs = await Promise.allSettled([
        client.from("ifund_connections").select("id,provider,status,verified_at,created_at").eq("owner_id",user.id).order("created_at",{ascending:false}),
        client.rpc("ifund_my_public_links"),
        client.rpc("ifund_my_share_choices"),
        listOwnerCampaigns(client),
        (async () => {
          const { data, error: issue }=await client.auth.getSession();
          if (issue || !data?.session?.access_token) return {};
          const result=await fetch("/api/oauth/readiness",{headers:{Authorization:"Bearer "+data.session.access_token}});
          const payload=await result.json().catch(()=>({}));
          if (!result.ok || payload.enabled!==true) return {};
          return payload;
        })(),
        client.rpc("ifund_my_connection_assistance")
      ]);
      if (!active) return;
      const extract = (index) => jobs[index].status==="fulfilled" && !jobs[index].value?.error && Array.isArray(jobs[index].value.data) ? jobs[index].value.data : [];
      const accountRows=extract(0);
      setRecords(accountRows);
      setLinks(extract(1));
      setChoices(extract(2));
      setCampaigns(jobs[3].status==="fulfilled" && Array.isArray(jobs[3].value) ? jobs[3].value : []);
      setProviderReady(jobs[4].status==="fulfilled" ? jobs[4].value?.providers || {} : {});
      setRuntimeReady(jobs[4].status==="fulfilled" && typeof jobs[4].value?.runtime_ready==="boolean" ? jobs[4].value.runtime_ready : null);
      const help=jobs[5].status==="fulfilled" && !jobs[5].value?.error && Array.isArray(jobs[5].value.data)
        ? jobs[5].value.data[0] || null : null;
      setHelpConsent(help);
      if (jobs[0].status!=="fulfilled" || jobs[0].value?.error) setRecordError("Your saved accounts could not be loaded. Choose Refresh to try again.");
      if (jobs[1].status!=="fulfilled" || jobs[1].value?.error) setRecordError("Your saved public pages could not be loaded. Choose Refresh to try again.");
      if (jobs[2].status!=="fulfilled" || jobs[2].value?.error) setRecordError("Your sharing choices could not be loaded. Choose Refresh to try again.");
      setDiagnosticError(jobs.map((entry,i)=>entry.status==="rejected" ? "Load "+i+": "+String(entry.reason) : entry.value?.error ? "Load "+i+": "+entry.value.error.message : "").filter(Boolean).join("; "));
      setLoading(false);
    }
    load().catch(()=>{ if (active) { setLoading(false); setRecordError("Connections could not be loaded right now. Choose Refresh to try again."); } });
    return () => { active=false; };
  }, [user?.id,refreshKey]);

  const selectedOAuth = OAUTH_PLATFORM_IDS[selected.id] || null;
  const connected = useMemo(() => records.filter(row=>row.status==="connected" && Boolean(row.verified_at)),[records]);
  const saved = links.find(row=>row.provider===selected.id);
  const account = selectedOAuth ? records.find(row=>matchesStoredConnection(row,selectedOAuth) && row.status!=="disconnected") : null;
  // Connect needs BOTH the provider credentials AND the OAuth service
  // runtime: live 2026-11-28, provider readiness was true while every
  // start failed 503 on the runtime gate. runtimeReady starts unknown
  // (null) until the readiness load returns; only a known-false blocks.
  const canStart = Boolean(selectedOAuth && providerReady[selectedOAuth]===true && runtimeReady!==false && user?.id);
  const consent = selectedOAuth ? oauthConsent(selectedOAuth) : null;
  const consentOpen = Boolean(canStart && consentProvider===selectedOAuth && consent);
  const isLinked = Boolean(account?.status==="connected" && account.verified_at);
  const selectedState = connectionIconState(selected, { connected: isLinked, providerReady });
  const selectedChoice = choices.find(row=>row.provider===selected.id || (selected.id==="facebook" && row.provider==="facebook_pages"))?.choice || "manual";
  const sharingChoices = AUTO_POST_PLATFORMS.has(selected.id)
    ? [...SHARING_CHOICES.slice(0,3), AUTO_POST_CHOICE, SHARING_CHOICES[3]]
    : SHARING_CHOICES;
  const savedId = saved?.provider || "";

  useEffect(() => {
    setLinkInput(saved?.page_url || "");
    setLinkLabel(saved?.label || "");
    setPairedCampaign(saved?.campaign_id || "");
    setConfirmDisconnect(false);
    setConsentProvider(null);
    setConsentChecked(false);
    setError("");
    setNotice("");
  }, [selected.id,saved?.page_url,saved?.label,saved?.campaign_id]);

  const tiles=useMemo(()=>CONNECTION_PLATFORMS.filter(p=>
    (category==="all" || p.kind===category) &&
    (!search || (p.name+" "+p.kind).toLowerCase().includes(search.trim().toLowerCase()))
  ),[category,search]);
  // "Available to add" counts exactly the platforms whose tile says
  // available — the same state the grid computes per tile — so the stat
  // can never disagree with the tile underneath it.
  const readyToAdd=CONNECTION_PLATFORMS.filter(p=>{
    const verified=records.some(row=>row.status==="connected" && row.verified_at &&
      matchesStoredConnection(row,OAUTH_PLATFORM_IDS[p.id]));
    return connectionIconState(p,{connected:verified,providerReady})==="available";
  }).length;

  function choosePlatform(platform) {
    setParams({connect:platform.id});
  }
  // The authorization request comes first: "Connect securely" opens the
  // request, and the provider sign-in only starts after the member ticks the
  // persistent-link agreement in it. Reconnect needs a fresh tick each time.
  // The provider sign-in is never started from the first click.
  function requestConnect() {
    if (!canStart || busyLock.current) return;
    if (!consentOpen || !consentChecked) {
      setConsentProvider(selectedOAuth);
      setConsentChecked(false);
      setError("");
      setNotice("");
      return;
    }
    manage("start");
  }
  async function manage(operation) {
    if (!selectedOAuth || !user?.id || busyLock.current || (operation!=="disconnect" && !canStart)) return;
    busyLock.current=true; setBusy(operation); setError(""); setNotice("");
    let redirect=false;
    try {
      const { data, error: issue } = await authClient().auth.getSession();
      if (issue || !data?.session?.access_token) throw new Error("Sign in again, then return here to connect.");
      const response = await fetch("/api/oauth/"+selectedOAuth+"/"+operation,{
        method:"POST", headers:{Authorization:"Bearer "+data.session.access_token}
      });
      const payload = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(typeof payload?.error === "string" && payload.error ? payload.error : "Please try connecting again from your iFund account.");
      if (operation==="start") {
        if (!hostIsTrusted(selectedOAuth,payload.authorization_url)) throw new Error("The sign-in page could not be verified. Try connecting again.");
        window.location.assign(payload.authorization_url); redirect=true;
        return;
      }
      const expected=operation==="disconnect"?"disconnected":"connected";
      if (payload.status!==expected || payload.provider!==selectedOAuth) throw new Error("Please refresh your connection status.");
      setConfirmDisconnect(false);
      setNotice(operation==="disconnect" ? selected.name+" was disconnected from iFund." : selected.name+" connection updated.");
      setRefreshKey(i=>i+1);
    } catch (cause) { setError(cause.message || "Choose Connect to try again."); }
    finally { if (!redirect) { busyLock.current=false; setBusy(""); } }
  }
  async function saveLink(event) {
    event.preventDefault();
    if (!user?.id || busyLock.current) return;
    const validated=validatePublicConnectionLink(selected.id,linkInput);
    if (!validated.ok) { setError(validated.message); return; }
    busyLock.current=true; setBusy("save-link"); setError(""); setNotice("");
    try {
      const { data, error: issue }=await authClient().rpc("ifund_save_public_link",{
        p_provider:selected.id,p_url:validated.url,p_label:linkLabel.trim(),p_campaign_id:pairedCampaign||null
      });
      if (issue || data!==true) throw new Error("Please check your page address and try saving again.");
      setNotice("Your "+selected.name+" public page is saved privately.");
      setRefreshKey(i=>i+1);
    } catch(cause) { setError(cause.message || "Could not save the link. Try again."); }
    finally { busyLock.current=false; setBusy(""); }
  }
  async function removeLink() {
    if (!savedId || busyLock.current) return;
    busyLock.current=true;setBusy("remove-link");setError("");setNotice("");
    try {
      const {error:issue}=await authClient().rpc("ifund_remove_public_link",{p_provider:selected.id});
      if(issue) throw new Error("Please retry removing this page.");
      setNotice("Saved page removed.");setRefreshKey(i=>i+1);
    } catch(cause) { setError(cause.message); }
    finally { busyLock.current=false;setBusy("");}
  }
  async function saveChoice(value) {
    if (!user?.id || busyLock.current) return;
    busyLock.current=true;setBusy("share-choice");setError("");setNotice("");
    try {
      const { data, error:issue }=await authClient().rpc("ifund_set_share_choice",{p_provider:selected.id,p_choice:value});
      if(issue || data!==true) throw new Error(issue?.message || "Please try saving that preference again.");
      setChoices(prev=>[...prev.filter(p=>p.provider!==selected.id),{provider:selected.id,choice:value}]);
      setNotice("Your sharing preference was saved.");
    } catch(cause) { setError(cause.message); }
    finally {busyLock.current=false;setBusy("");}
  }
  async function chooseHelp(granted) {
    if(!user?.id || busyLock.current) return;
    busyLock.current=true; setBusy("help"); setError(""); setNotice("");
    try {
      const {data,error:issue}=await authClient().rpc("ifund_set_connection_assistance",{p_enabled:granted});
      if(issue || data!==true) throw new Error("Please try saving your iFund help preference again.");
      setHelpConsent({enabled:granted,decided_at:new Date().toISOString()});
      setNotice(granted?"iFund guidance and draft help is enabled.":"iFund guidance and draft help is turned off.");
    } catch(cause) {setError(cause.message);}
    finally {busyLock.current=false;setBusy("");}
  }
  const sourcePlatform=selected.id==="facebook"?"Facebook Page":selected.name;
  const canSaveLink=selected.kind!=="app";
  const instructions=connectionSteps(selected,{secure:canStart,hasSavedLink:Boolean(saved)});
  const knownConnections=connected.map(row=> {
    const provider=CONNECTION_PLATFORMS.find(item=>matchesStoredConnection(row,OAUTH_PLATFORM_IDS[item.id] || item.id));
    return provider ? {provider,row}:null;
  }).filter(Boolean);

  const activity = [
    ...knownConnections.map(({provider,row})=>({id:"verified-"+row.id,created_at:row.verified_at,text:provider.name+" was securely connected."})),
    ...links.map(row=>({id:"public-"+row.provider,created_at:row.updated_at,text:(selectedConnectionPlatform(row.provider)?.name||"A platform")+" public page was saved or updated."}))
  ].filter(item=>item.created_at).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,8);

  // Bottom padding clears the fixed Account / Ask IFund pills (mobile pill
  // zone is ~130px tall, desktop ~80px) so content scrolled to the end of
  // the page is never hidden under them.
  return <main className="mx-auto max-w-6xl space-y-7 px-4 pb-36 pt-8 sm:px-6 sm:pt-10 md:pb-28">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.17em] text-cyan-600 dark:text-cyan-300">Your accounts</p>
        <h1 className="font-display text-3xl font-bold">Connections</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Your fundraising pages and accounts, together. Pick a platform for its steps.</p>
      </div>
      <Link to="/profile" className={BUTTON}>Back to profile</Link>
    </header>

    <section aria-label="iFund campaign email identity" className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/5 to-violet-500/5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-lg font-bold">Connect using your iFund campaign email</h2>
          <p className="text-sm text-muted-foreground">A unique @interplanetaryfund.com address is an optional account identity for paid iFund subscribers. Basic members must explicitly select the additional $1/month email option. A reserved address cannot be used until recurring payment and incoming mail routing are verified; it is not a separate sign-in.</p>
        </div>
        <Link to="/subscriptions#campaign-email" className={PRIMARY}>Manage email option</Link>
      </div>
    </section>
    <section className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3" aria-label="Connection overview">
      <div className="min-w-0 rounded-2xl border border-border bg-card p-4"><p className="break-words text-xs text-muted-foreground">Actively connected</p><p className="mt-1 text-3xl font-bold tabular-nums">{connected.length}</p></div>
      <div className="min-w-0 rounded-2xl border border-border bg-card p-4"><p className="break-words text-xs text-muted-foreground">Available to add</p><p className="mt-1 text-3xl font-bold tabular-nums">{readyToAdd}</p></div>
      <div className="min-w-0 rounded-2xl border border-border bg-card p-4"><p className="break-words text-xs text-muted-foreground">Saved public pages</p><p className="mt-1 text-3xl font-bold tabular-nums">{links.length}</p></div>
    </section>

    {knownConnections.length>0 && <section className="space-y-2" aria-label="Active connected platforms">
      <h2 className="text-lg font-semibold">Your connected accounts</h2>
      <div className="flex flex-wrap gap-2">
        {knownConnections.map(({provider,row})=><button key={row.id} type="button" onClick={()=>choosePlatform(provider)}
          data-connection-state="connected" aria-label={provider.name+" — Securely connected"}
          style={connectedGlowStyle(provider)}
          className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-emerald-500/30 bg-card px-3 text-sm font-semibold hover:border-primary">
          <BrandMark platform={provider} tone="color"/><span>{provider.name}</span><CheckCircle2 size={16} className="text-emerald-600"/>
        </button>)}
      </div>
    </section>}

    <section className="space-y-4" aria-label="Choose a platform">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-semibold">Choose a platform</h2><p className="text-sm text-muted-foreground">Select an icon to see the connection options and account instructions.</p></div>
        <button type="button" disabled={loading} onClick={()=>setRefreshKey(i=>i+1)} className={BUTTON}>
          <RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh accounts
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Platform categories">
        {Object.entries(PLATFORM_KIND_NAMES).map(([id,label])=><button key={id} type="button" aria-pressed={category===id}
          onClick={()=>setCategory(id)} className={BUTTON+(category===id?" border-primary bg-primary/10":"")}>{label}</button>)}
      </div>
      <label className="relative block max-w-lg">
        <Search size={17} className="pointer-events-none absolute left-3 top-3 text-muted-foreground"/>
        <input type="search" aria-label="Search platforms" className={INPUT+" pl-10"} value={search}
          onChange={event=>setSearch(event.target.value)} placeholder="Find a platform…"/>
      </label>
      {/* The grid sizes itself to its container, not the viewport: with the
        agent advisory panel open the main column narrows to ~400px while the
        viewport is still md/lg, so viewport breakpoints kept 7-8 columns and
        squeezed tiles to ~55px with labels overflowing into neighbours.
        auto-fill/minmax(112px,1fr) keeps every tile at least 112px wide at any
        container width — wide enough for the longest single-word platform
        name ("WordPress.com", 13 chars at text-xs) to fit on one line — and
        overflow-hidden + break-normal guarantees a label can never spill
        into the next tile or break mid-word. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3" aria-label="Platform icons">
        {tiles.map(platform=>{
          const active=selected.id===platform.id;
          const savedLink=links.some(link=>link.provider===platform.id);
          const verified=records.some(row=>row.status==="connected" && row.verified_at &&
            matchesStoredConnection(row,OAUTH_PLATFORM_IDS[platform.id]));
          const state=connectionIconState(platform,{connected:verified,providerReady});
          const stateLabel=state==="connected"?"Securely connected":state==="available"?"Available to connect":"Secure sign-in not set up yet";
          return <button type="button" key={platform.id} aria-pressed={active} aria-controls="connection-details"
            aria-label={platform.name+" — "+stateLabel} data-connection-state={state}
            onClick={()=>choosePlatform(platform)} title={"View "+platform.name+" connection steps"+(state==="unavailable"?" — secure sign-in is not set up yet":"")}
            style={state==="connected"?connectedGlowStyle(platform):undefined}
            className={"relative flex min-h-28 min-w-0 flex-col items-center justify-start gap-2 overflow-hidden rounded-2xl border bg-card px-2 py-3 text-center text-xs font-semibold leading-tight hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary "+(active?"border-primary ring-2 ring-primary/30":state==="connected"?"border-emerald-500/50":"border-border")}>
            <BrandMark platform={platform} tone={state==="unavailable"?"muted":"color"}/>
            <span title={platform.name} className="w-full min-w-0 break-normal">{platform.name}</span>
            {(verified||savedLink)&&<span className={"absolute right-1 top-1 size-2.5 rounded-full "+(verified?"bg-emerald-500":"bg-cyan-500")} aria-label={verified?"Securely connected":"Saved page link"}/>}
          </button>;
        })}
      </div>
      {tiles.length===0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No matching platforms. Try another name or category.</p>}
    </section>

    <section id="connection-details" className="space-y-5 rounded-3xl border border-border bg-card p-5 sm:p-7" aria-label={selected.name+" connection instructions"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4"><BrandMark platform={selected} size="large" tone={selectedState==="unavailable"?"muted":"color"} glow={selectedState==="connected"}/><div><h2 className="text-2xl font-bold">{selected.name}</h2><p className="text-sm text-muted-foreground">{selected.kind==="crowdfunding"?"Fundraising page":selected.kind==="social"?"Social profile":"Account connection"}</p></div></div>
        <VerifiedLabel row={account} link={saved}/>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">
        {selected.kind==="crowdfunding" ? "Add an existing fundraiser from "+sourcePlatform+" so you can return to its public page and pair it with an iFund campaign." :
        selected.kind==="social" ? "Keep your "+sourcePlatform+" profile close to your campaigns and choose how you want to prepare future updates." :
        "Access your "+sourcePlatform+" account through its official sign-in page."}
      </p>
      <div className="rounded-2xl border border-border/70 bg-muted/20 p-4">
        <h3 className="font-semibold">How to connect</h3>
        <ol className="mt-3 space-y-2 text-sm">{instructions.map((step,i)=><li className="flex gap-3" key={i}><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{i+1}</span><span>{step}</span></li>)}</ol>
      </div>
      <div className="flex flex-wrap gap-3">
        {canStart && <button type="button" className={PRIMARY} disabled={Boolean(busy)||loading} onClick={()=>requestConnect()}>
          <ShieldCheck size={17}/>{busy==="start"?"Opening sign-in…":consentOpen?(consentChecked?"Continue to "+selected.name+" sign-in":"Review the request below"):isLinked?"Reconnect securely":"Connect securely"}
        </button>}
        {selected.site && <a href={selected.site} target="_blank" rel="noopener noreferrer" className={BUTTON}>
          Open {selected.name} <ChevronRight size={16}/>
        </a>}
        {isLinked && <button type="button" className={BUTTON} disabled={Boolean(busy)} onClick={()=>manage("refresh")}>
          <RefreshCw size={16}/>{busy==="refresh"?"Checking…":"Check connection"}
        </button>}
      </div>
      {consentOpen && consent && <div role="group" aria-label={"Authorization request for "+selected.name} className="space-y-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
        <h3 className="font-semibold">Authorization request — {selected.name}</h3>
        <p className="text-sm text-muted-foreground">Before you sign in on {selected.name}, here is what IFund is asking for. You will still review and approve this request on {selected.name} itself, with your own account.</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {consent.requests.map((item)=><li key={item}>{item}</li>)}
        </ul>
        <p className="text-sm">{OAUTH_CONSENT_SHARED.stored}</p>
        <p className="text-sm">{OAUTH_CONSENT_SHARED.persistent}</p>
        <p className="text-sm">{OAUTH_CONSENT_SHARED.publishing}</p>
        <p className="text-sm">{OAUTH_CONSENT_SHARED.financial}</p>
        <p className="text-sm">{OAUTH_CONSENT_SHARED.disconnect}</p>
        <label className="flex items-start gap-2 text-sm font-medium">
          <input type="checkbox" checked={consentChecked} onChange={(event)=>setConsentChecked(event.target.checked)} className="mt-1 size-4 shrink-0 accent-primary"/>
          <span>{persistentLinkAgreement(selected.name)}</span>
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={PRIMARY} disabled={!consentChecked || Boolean(busy) || loading} onClick={()=>manage("start")}>
            <ShieldCheck size={17}/>Continue to {selected.name} sign-in
          </button>
          <button type="button" className={BUTTON} onClick={()=>{setConsentProvider(null); setConsentChecked(false);}}>Cancel</button>
        </div>
      </div>}
      {selectedOAuth && !loading && !canStart && <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-200">
        {!user ? <>Sign in to connect {selected.name} securely. You can still save a public page link or open the official site.</> : <>Secure sign-in for {selected.name} isn&apos;t set up yet. IFund still needs to register its {selected.name} app and connect it here. You can still save a public page link or open the official site.</>}
      </p>}
      {isLinked && <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-sm">
        Your {selected.name} account is securely connected. Review each share before posting outside iFund.
      </div>}
      {account && <div className="space-y-3 rounded-xl border border-border p-4">
        {confirmDisconnect ? <>
          <p className="text-sm">Disconnect {selected.name} from iFund? Your existing posts on {selected.name} will remain there.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={()=>manage("disconnect")} disabled={Boolean(busy)} className={BUTTON+" text-destructive"}>
              <Unplug size={16}/> {busy==="disconnect"?"Disconnecting…":"Confirm disconnect"}
            </button>
            <button type="button" className={BUTTON} onClick={()=>setConfirmDisconnect(false)}>Keep connected</button>
          </div>
        </> : <button type="button" className={BUTTON} onClick={()=>setConfirmDisconnect(true)}>Disconnect {selected.name}</button>}
      </div>}

      {canSaveLink && <form className="space-y-4 rounded-2xl border border-border p-4" onSubmit={saveLink}>
        <div><h3 className="font-semibold">Save a public {selected.kind==="crowdfunding"?"fundraiser":"profile"} link</h3>
          <p className="mt-1 text-xs text-muted-foreground">This saves a page address privately. It does not sign in to the outside service or read your earnings.</p></div>
        <label className="block space-y-1 text-sm font-medium">Public page address
          <input type="url" required value={linkInput} maxLength={1500} placeholder={selected.site||"https://example.com/my-page"}
            onChange={event=>setLinkInput(event.target.value)} className={INPUT} autoComplete="url"/>
        </label>
        <label className="block space-y-1 text-sm font-medium">My label (optional)
          <input type="text" value={linkLabel} maxLength={100} onChange={event=>setLinkLabel(event.target.value)}
            className={INPUT} placeholder="My fundraising page"/>
        </label>
        <label className="block space-y-1 text-sm font-medium">Pair with an iFund campaign (optional)
          <select value={pairedCampaign} className={INPUT} onChange={event=>setPairedCampaign(event.target.value)}>
            <option value="">Keep this page separate</option>
            {campaigns.map(item=><option key={item.id} value={item.id}>{item.title||"Untitled campaign"}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          {user?<button disabled={Boolean(busy)||loading} className={PRIMARY} type="submit">
            <Link2 size={16}/>{busy==="save-link"?"Saving…":saved?"Update saved link":"Save public link"}
          </button>:<Link to="/login?returnTo=%2Fconnections" className={PRIMARY}>Sign in to save</Link>}
          {saved && validatePublicConnectionLink(selected.id,saved.page_url).ok && <a className={BUTTON} href={saved.page_url} target="_blank" rel="noopener noreferrer">Open saved page</a>}
          {saved && <button type="button" disabled={Boolean(busy)} className={BUTTON} onClick={removeLink}>Remove saved link</button>}
        </div>
      </form>}

      {selected.kind==="social" && <div className="space-y-3 rounded-2xl border border-border p-4">
        <h3 className="font-semibold">How do you want help sharing?</h3>
        <p className="text-xs text-muted-foreground">Free: agents prepare drafts and you approve and post each one. Premium subscribers can choose Auto-post so agent drafts publish to your connected Page on submit — turn it off here any time. Posting activates once this platform is approved and connected.</p>
        <label className="block space-y-2 text-sm font-medium">My sharing preference
          <select className={INPUT} value={selectedChoice} disabled={!user||Boolean(busy)} onChange={event=>saveChoice(event.target.value)}>
            {sharingChoices.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        {selectedChoice==="auto" && <p role="status" className="text-xs text-muted-foreground">Auto-post is on for {selected.name}. Agent drafts will publish without a per-post review while your subscription and connection stay active.</p>}
        <Link to="/social" className={BUTTON}>Write a Social Feed update</Link>
      </div>}

      {selected.kind==="crowdfunding" && <div className="flex flex-wrap gap-3">
        <Link to="/campaigns" className={BUTTON}><UsersRound size={16}/> Manage iFund campaigns</Link>
        <Link to="/discover" className={BUTTON}>Explore campaigns</Link>
      </div>}
      {notice && <p role="status" className="rounded-xl border border-emerald-500/30 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
      {adminStatus==="admin" && <details className="rounded-xl border border-border p-4 text-xs">
        <summary className="cursor-pointer font-semibold">Administrator diagnostics</summary>
        <div className="mt-3 space-y-2 break-words">
          <p>Provider ID: {selectedOAuth || selected.id}</p>
          <p>Secure sign-in ready: {selectedOAuth?String(providerReady[selectedOAuth]===true):"not applicable"}</p>
          <p>Connection service ready: {runtimeReady===null?"unknown":String(runtimeReady)} (Admin &gt; Integrations names the exact runtime item when this is false)</p>
          <p>Provider grant: {account?.status || "no stored record"}</p>
          <p>LINK publishing check: {connectionCapabilityReadiness({record:account,authorizationEnabled:canStart}).reason}</p>
          {diagnosticError && <p>Read errors: {diagnosticError}</p>}
          <Link to="/admin/integrations" className="inline-flex min-h-11 items-center underline">Open admin integrations</Link>
        </div>
      </details>}
    </section>

    <section className="space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Optional iFund connection guidance">
      <h2 className="text-xl font-semibold">iFund connection help</h2>
      <p className="text-sm text-muted-foreground">
        Choose whether iFund can help you prepare platform connection steps and drafts when you ask.
        You can change this choice at any time. This never signs in to your outside accounts, sends messages, or publishes posts for you.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">{helpConsent?.enabled===true?"Help is on":"Help is off"}</span>
        <button type="button" disabled={Boolean(busy)||loading} className={BUTTON}
          onClick={()=>chooseHelp(helpConsent?.enabled!==true)}>
          {busy==="help"?"Saving…":helpConsent?.enabled===true?"Turn off help":"Turn on help"}
        </button>
        <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" to="/agents">Open the iFund team</Link>
      </div>
    </section>
    <CampaignShareConnections campaigns={campaigns}/>
    <PublishComposer connected={connected} providerReady={providerReady} campaigns={campaigns} user={user}/>
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-label="Your connection activity">
      <h2 className="text-xl font-semibold">Recent connection activity</h2>
      {activity.length===0 ? <p className="text-sm text-muted-foreground">Your connected accounts and saved pages will appear here after you add them.</p> :
      <ol className="space-y-3">{activity.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm">
        <span>{item.text}</span><time className="text-xs text-muted-foreground" dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString()}</time>
      </li>)}</ol>}
    </section>
    {recordError && <div role="alert" className="rounded-xl border border-amber-500/30 p-4 text-sm">{recordError}</div>}
    {loading && <div role="status" className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin"/>Updating your connections…</div>}
    {sessionStatus==="signed-out" && <div className="rounded-2xl border border-border p-4 text-sm">
      <p>Sign in to save links + sharing preferences.</p>
      <Link className="mt-2 inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fconnections">Sign in to iFund</Link>
    </div>}
    <section className="flex flex-wrap gap-3 border-t border-border pt-5 text-sm">
      <Link to="/agents" className={BUTTON}>Ask the iFund team for help</Link>
      <Link to="/social" className={BUTTON}>Social Feed</Link>
      <Link to="/help" className={BUTTON}>Connection help</Link>
    </section>
  </main>;
}
