import { useEffect, useMemo, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import {
  CONNECTION_PLATFORMS,
  OAUTH_PLATFORM_IDS,
  selectedConnectionPlatform,
  connectionSteps,
  matchesStoredConnection,
  connectionIconState,
} from "@/lib/connectionCatalog.mjs";
import { validatePublicConnectionLink } from "@/lib/connectionLinkValidation.mjs";
import { hostIsTrusted } from "@/lib/connectionLoginHosts.mjs";
import { oauthConsent } from "@/lib/oauthConsent.mjs";

// Shared connection workspace: every piece of state, loading, and action
// behind the per-platform connection detail panel.
//
// Moved verbatim from apps/web/src/pages/Connections.jsx so the onboarding
// connections step reuses the exact same connect flow instead of forking it:
// the same authorization request + persistent-link tick, the same host-checked
// provider sign-in, the same owner-scoped RPCs. The Connections page and the
// onboarding step are both thin shells over this hook.
//
// `selected` is the platform the detail panel is showing; the caller owns
// selection (URL query parameter on /connections, local state in onboarding).
export function useConnectionWorkspace(selected) {
  const { user, status: sessionStatus } = useAuthSession();
  const adminStatus = useAdminAccess(user);
  const [records, setRecords] = useState([]);
  const [links, setLinks] = useState([]);
  const [choices, setChoices] = useState([]);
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
  const [helpConsent, setHelpConsent] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(Boolean(user?.id));
    setRecordError("");
    setDiagnosticError("");
    if (!user?.id) {
      setRecords([]);
      setLinks([]);
      setChoices([]);
      setCampaigns([]);
      setProviderReady({}); setRuntimeReady(null);
      setHelpConsent(null);
      setLoading(false);
      return () => {
        active = false;
      };
    }
    async function load() {
      const client = authClient();
      const jobs = await Promise.allSettled([
        client.from("ifund_connections").select("id,provider,status,verified_at,created_at").eq("owner_id",user.id).order("created_at", { ascending: false }),
        client.rpc("ifund_my_public_links"),
        client.rpc("ifund_my_share_choices"),
        listOwnerCampaigns(client),
        (async () => {
          const { data, error: issue } = await client.auth.getSession();
          if (issue || !data?.session?.access_token) return {};
          const result = await fetch("/api/oauth/readiness",{headers:{Authorization:"Bearer "+data.session.access_token}});
          const payload = await result.json().catch(() => ({}));
          if (!result.ok || payload.enabled !== true) return {};
          return payload;
        })(),
        client.rpc("ifund_my_connection_assistance"),
      ]);
      if (!active) return;
      const extract = (index) => (jobs[index].status === "fulfilled" && !jobs[index].value?.error && Array.isArray(jobs[index].value.data) ? jobs[index].value.data : []);
      const accountRows = extract(0);
      setRecords(accountRows);
      setLinks(extract(1));
      setChoices(extract(2));
      setCampaigns(jobs[3].status === "fulfilled" && Array.isArray(jobs[3].value) ? jobs[3].value : []);
      setProviderReady(jobs[4].status === "fulfilled" ? jobs[4].value?.providers || {} : {});
      setRuntimeReady(jobs[4].status === "fulfilled" && typeof jobs[4].value?.runtime_ready === "boolean" ? jobs[4].value.runtime_ready : null);
      const help = jobs[5].status === "fulfilled" && !jobs[5].value?.error && Array.isArray(jobs[5].value.data)
        ? jobs[5].value.data[0] || null
        : null;
      setHelpConsent(help);
      if (jobs[0].status !== "fulfilled" || jobs[0].value?.error) setRecordError("Your saved accounts could not be loaded. Choose Refresh to try again.");
      if (jobs[1].status !== "fulfilled" || jobs[1].value?.error) setRecordError("Your saved public pages could not be loaded. Choose Refresh to try again.");
      if (jobs[2].status !== "fulfilled" || jobs[2].value?.error) setRecordError("Your sharing choices could not be loaded. Choose Refresh to try again.");
      setDiagnosticError(jobs.map((entry, i) => (entry.status === "rejected" ? "Load " + i + ": " + String(entry.reason) : entry.value?.error ? "Load " + i + ": " + entry.value.error.message : "")).filter(Boolean).join("; "));
      setLoading(false);
    }
    load().catch(() => {
      if (active) {
        setLoading(false);
        setRecordError("Connections could not be loaded right now. Choose Refresh to try again.");
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id, refreshKey]);

  const selectedOAuth = selected ? OAUTH_PLATFORM_IDS[selected.id] || null : null;
  const connected = useMemo(() => records.filter(row=>row.status==="connected" && Boolean(row.verified_at)), [records]);
  const saved = selected ? links.find((row) => row.provider === selected.id) : undefined;
  const account = selectedOAuth ? records.find((row) => matchesStoredConnection(row,selectedOAuth) && row.status !== "disconnected") : null;
  // Connect needs BOTH the provider credentials AND the OAuth service
  // runtime: live 2026-11-28, provider readiness was true while every
  // start failed 503 on the runtime gate. runtimeReady starts unknown
  // (null) until the readiness load returns; only a known-false blocks.
  const canStart = Boolean(selectedOAuth && providerReady[selectedOAuth]===true && runtimeReady!==false && user?.id);
  const consent = selectedOAuth ? oauthConsent(selectedOAuth) : null;
  const consentOpen = Boolean(canStart && consentProvider === selectedOAuth && consent);
  const isLinked = Boolean(account?.status === "connected" && account.verified_at);
  const selectedState = selected ? connectionIconState(selected, { connected: isLinked, providerReady }) : "unavailable";
  const selectedChoice = selected ? choices.find((row) => row.provider === selected.id || (selected.id === "facebook" && row.provider === "facebook_pages"))?.choice || "manual" : "manual";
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
  }, [selected?.id, saved?.page_url, saved?.label, saved?.campaign_id]);

  // "Available to add" counts exactly the platforms whose tile says
  // available — the same state the grid computes per tile — so the stat
  // can never disagree with the tile underneath it.
  const readyToAdd = CONNECTION_PLATFORMS.filter((p) => {
    const verified = records.some((row) => row.status === "connected" && row.verified_at &&
      matchesStoredConnection(row, OAUTH_PLATFORM_IDS[p.id]));
    return connectionIconState(p,{connected:verified,providerReady})==="available";
  }).length;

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
    if (!selectedOAuth || !user?.id || busyLock.current || (operation !== "disconnect" && !canStart)) return;
    busyLock.current=true;
    setBusy(operation);
    setError("");
    setNotice("");
    let redirect = false;
    try {
      const { data, error: issue } = await authClient().auth.getSession();
      if (issue || !data?.session?.access_token) throw new Error("Sign in again, then return here to connect.");
      const response = await fetch("/api/oauth/" + selectedOAuth + "/" + operation, {
        method: "POST",
        headers: { Authorization: "Bearer " + data.session.access_token },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload?.error === "string" && payload.error ? payload.error : "Please try connecting again from your IFund account.");
      if (operation === "start") {
        if (!hostIsTrusted(selectedOAuth,payload.authorization_url)) throw new Error("The sign-in page could not be verified. Try connecting again.");
        window.location.assign(payload.authorization_url);
        redirect = true;
        return;
      }
      const expected = operation === "disconnect" ? "disconnected" : "connected";
      if (payload.status !== expected || payload.provider!==selectedOAuth) throw new Error("Please refresh your connection status.");
      setConfirmDisconnect(false);
      setNotice(operation === "disconnect" ? selected.name + " was disconnected from IFund." : selected.name + " connection updated.");
      setRefreshKey((i) => i + 1);
    } catch (cause) {
      setError(cause.message || "Choose Connect to try again.");
    } finally {
      if (!redirect) {
        busyLock.current = false;
        setBusy("");
      }
    }
  }

  async function saveLink(event) {
    event.preventDefault();
    if (!user?.id || busyLock.current) return;
    const validated = validatePublicConnectionLink(selected.id,linkInput);
    if (!validated.ok) {
      setError(validated.message);
      return;
    }
    busyLock.current=true;
    setBusy("save-link");
    setError("");
    setNotice("");
    try {
      const { data, error: issue } = await authClient().rpc("ifund_save_public_link", {
        p_provider: selected.id,
        p_url: validated.url,
        p_label: linkLabel.trim(),
        p_campaign_id: pairedCampaign || null,
      });
      if (issue || data !== true) throw new Error("Please check your page address and try saving again.");
      setNotice("Your " + selected.name + " public page is saved privately.");
      setRefreshKey((i) => i + 1);
    } catch (cause) {
      setError(cause.message || "Could not save the link. Try again.");
    } finally {
      busyLock.current = false;
      setBusy("");
    }
  }

  async function removeLink() {
    if (!savedId || busyLock.current) return;
    busyLock.current=true;
    setBusy("remove-link");
    setError("");
    setNotice("");
    try {
      const { error: issue } = await authClient().rpc("ifund_remove_public_link", { p_provider: selected.id });
      if (issue) throw new Error("Please retry removing this page.");
      setNotice("Saved page removed.");
      setRefreshKey((i) => i + 1);
    } catch (cause) {
      setError(cause.message);
    } finally {
      busyLock.current = false;
      setBusy("");
    }
  }

  async function saveChoice(value) {
    if (!user?.id || busyLock.current) return;
    busyLock.current=true;
    setBusy("share-choice");
    setError("");
    setNotice("");
    try {
      const { data, error: issue } = await authClient().rpc("ifund_set_share_choice", { p_provider: selected.id, p_choice: value });
      if (issue || data !== true) throw new Error(issue?.message || "Please try saving that preference again.");
      setChoices((prev) => [...prev.filter((p) => p.provider !== selected.id), { provider: selected.id, choice: value }]);
      setNotice("Your sharing preference was saved.");
    } catch (cause) {
      setError(cause.message);
    } finally {
      busyLock.current = false;
      setBusy("");
    }
  }

  async function chooseHelp(granted) {
    if (!user?.id || busyLock.current) return;
    busyLock.current=true;
    setBusy("help");
    setError("");
    setNotice("");
    try {
      const { data, error: issue } = await authClient().rpc("ifund_set_connection_assistance", { p_enabled: granted });
      if (issue || data !== true) throw new Error("Please try saving your IFund help preference again.");
      setHelpConsent({ enabled: granted, decided_at: new Date().toISOString() });
      setNotice(granted ? "IFund guidance and draft help is enabled." : "IFund guidance and draft help is turned off.");
    } catch (cause) {
      setError(cause.message);
    } finally {
      busyLock.current = false;
      setBusy("");
    }
  }

  const sourcePlatform = selected?.id === "facebook" ? "Facebook Page" : selected?.name;
  const canSaveLink = selected ? selected.kind !== "app" : false;
  const instructions = selected ? connectionSteps(selected,{secure:canStart,hasSavedLink:Boolean(saved)}) : [];
  const knownConnections = connected
    .map((row) => {
      const provider = CONNECTION_PLATFORMS.find((item) => matchesStoredConnection(row, OAUTH_PLATFORM_IDS[item.id] || item.id));
      return provider ? { provider, row } : null;
    })
    .filter(Boolean);
  const activity = [
    ...knownConnections.map(({ provider, row }) => ({ id: "verified-" + row.id, created_at: row.verified_at, text: provider.name + " was securely connected." })),
    ...links.map((row) => ({
      id: "public-" + row.provider,
      created_at: row.updated_at,
      text: (selectedConnectionPlatform(row.provider)?.name || "A platform") + " public page was saved or updated.",
    })),
  ]
    .filter((item) => item.created_at)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 8);

  return {
    user,
    sessionStatus,
    adminStatus,
    selected,
    records,
    links,
    choices,
    campaigns,
    providerReady,
    runtimeReady,
    helpConsent,
    loading,
    recordError,
    diagnosticError,
    refreshKey,
    refresh: () => setRefreshKey((i) => i + 1),
    busy,
    notice,
    error,
    confirmDisconnect,
    setConfirmDisconnect,
    consentProvider,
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
    connected,
    saved,
    account,
    canStart,
    consent,
    consentOpen,
    isLinked,
    selectedState,
    selectedChoice,
    savedId,
    readyToAdd,
    sourcePlatform,
    canSaveLink,
    instructions,
    knownConnections,
    activity,
    requestConnect,
    manage,
    saveLink,
    removeLink,
    saveChoice,
    chooseHelp,
  };
}
