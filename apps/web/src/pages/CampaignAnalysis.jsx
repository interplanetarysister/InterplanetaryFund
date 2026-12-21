import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { authClient } from "@/api/auth";
import { loadOwnerCampaign } from "@/api/ownerCampaigns";
import { loadMission } from "@/api/missions";
import { listPublicCommunities, getMyMembership, changeMyMembership } from "@/api/communityGroups";
import { ANALYSIS_STAGES, buildAnalysisReport, missionToAnalysisSubject } from "@/lib/campaignAnalysisReport.mjs";
import { matchOpportunity } from "@/lib/opportunityMatch";
import { CONNECTION_PLATFORMS, OAUTH_PLATFORM_IDS, matchesStoredConnection, connectionStatus, fetchProviderReadiness } from "@/lib/connectionCatalog.mjs";
import { applyableRecommendation, applyGroundedRecommendation } from "@/lib/groundedAnalysisApply.mjs";
import { askIFundAgent } from "@/lib/agentQuestions";
import "@/styles/analysis-report.css";
import { StepCard, StageJumpNav, NextBar } from "@/components/ui/StageKit";
import { plural } from "@/lib/plural.mjs";

// UX Slice 2: one click ("Analyze") -> full report as named+numbered,
// color-coded stage cards with jump nav + Next/Back (no scroll wall).
// Owner-gated: campaign/mission loads are owner-scoped and fail closed for
// non-owners. External groups are never joined here: connect -> review ->
// you approve. IFund communities connect only after the member reviews
// and approves on their own tap; no button implies an automatic join.
const CHANNEL_LABEL = { baseline: "Start here", explore: "Worth researching", consider_carefully: "Review risks first", optional: "Optional" };

export default function CampaignAnalysis({ kind = "campaign" }) {
  const { id } = useParams();
  const [state, setState] = useState({ phase: "loading", subject: null, strategyRow: null, ownerId: "", error: "" });
  const [stage, setStage] = useState(1);
  const [sharingPlan, setSharingPlan] = useState(false);
  const [opps, setOpps] = useState({ phase: "idle", items: [], error: "" });
  const [groups, setGroups] = useState({ phase: "idle", communities: [], memberships: {}, connections: [], readiness: { readinessKnown: false, providers: {}, runtimeReady: null }, error: "" });
  const [applyState, setApplyState] = useState({});
  const [applyNotice, setApplyNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [joinBusy, setJoinBusy] = useState("");
  const [joinError, setJoinError] = useState("");
  const [question, setQuestion] = useState("");
  const [nexus, setNexus] = useState({ phase: "idle", answer: "", error: "" });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setState({ phase: "loading", subject: null, strategyRow: null, ownerId: "", error: "" });
    try {
      const client = authClient();
      const { data, error } = await client.auth.getUser();
      const ownerId = data?.user?.id;
      if (error || !ownerId) throw new Error("Sign in to see your analysis report.");
      let subject, strategyRow = null;
      if (kind === "mission") {
        subject = missionToAnalysisSubject(await loadMission(client, id));
      } else {
        subject = await loadOwnerCampaign(client, id);
        const rpc = await client.rpc("ifund_owner_campaign_strategy_readiness");
        if (!rpc.error && Array.isArray(rpc.data))
          strategyRow = rpc.data.find(row => row.campaign_id === id) ?? null;
      }
      if (!alive.current) return;
      setState({ phase: "ready", subject, strategyRow, ownerId, error: "" });
      setQuestion("Summarize my analysis report for \"" + (subject.title || "my goal") +
        "\" in at most two short paragraphs: the biggest fix first, then the most realistic funding option to check. Do not claim eligibility or guaranteed funding.");
    } catch (cause) {
      if (!alive.current) return;
      // A silent reanalyze refresh keeps the current report on screen and
      // says the refresh failed instead of wiping a verified Apply result.
      if (silent) setApplyNotice(notice => notice + " The report refresh failed; reload to reanalyze.");
      else setState({ phase: "error", subject: null, strategyRow: null, ownerId: "", error: cause?.message || "This report is unavailable." });
    }
  }, [id, kind]);
  useEffect(() => { load(); }, [load]);

  const report = useMemo(() => state.subject
    ? buildAnalysisReport(state.subject, { kind, strategyRow: state.strategyRow, sharingPlan })
    : null, [state.subject, state.strategyRow, kind, sharingPlan]);

  // One click loads everything: matched verified opportunities, IFund
  // communities and connected-account state fetch with the report.
  useEffect(() => {
    if (!state.subject) return;
    const subject = state.subject;
    (async () => {
      setOpps({ phase: "loading", items: [], error: "" });
      try {
        const response = await fetch("/api/public/opportunity-sources", { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.source !== "canonical_supabase_rls" || !Array.isArray(payload.opportunities))
          throw new Error("Verified opportunity records are unavailable; no unreviewed leads were substituted.");
        const today = new Date().toISOString().slice(0, 10);
        const items = payload.opportunities.filter(item => {
          try {
            const url = new URL(item.url);
            return url.protocol === "https:" && !url.username && !url.password &&
              item.status === "open" && Boolean(item.verified_at) &&
              (!item.deadline_date || item.deadline_date >= today) &&
              matchOpportunity(item, subject).score > 0;
          } catch { return false; }
        }).sort((a, b) => matchOpportunity(b, subject).score - matchOpportunity(a, subject).score).slice(0, 6);
        if (alive.current) setOpps({ phase: "ready", items, error: "" });
      } catch (cause) {
        if (alive.current) setOpps({ phase: "error", items: [], error: cause?.message || "Could not check official sources." });
      }
    })();
    (async () => {
      setGroups(g => ({ ...g, phase: "loading", error: "" }));
      try {
        const client = authClient();
        const [communities, conn, readiness] = await Promise.all([
          listPublicCommunities(),
          client.from("ifund_connections").select("id,provider,status,verified_at")
            .eq("owner_id", state.ownerId).order("created_at", { ascending: false }),
          // Same live readiness source as the Connections page, so this
          // stage and Connections always agree on Connected / Available
          // to connect / Secure sign-in not set up yet.
          fetchProviderReadiness(client),
        ]);
        const memberships = {};
        // Prefetch the first page only; the filter effect below verifies
        // membership for whatever filtered set is actually displayed, so
        // a community beyond this slice never shows a false "Join" state.
        // A failed check is null (unverified), never false (not a member).
        await Promise.all(communities.slice(0, 12).map(async c => {
          try { memberships[c.id] = await getMyMembership(c.id); } catch { memberships[c.id] = null; }
        }));
        if (alive.current) setGroups({
          phase: "ready", communities, memberships, readiness,
          connections: conn.error || !Array.isArray(conn.data) ? [] : conn.data,
          error: conn.error ? "Connected-account state could not be verified." : "",
        });
      } catch (cause) {
        if (alive.current) setGroups(g => ({ ...g, phase: "error", communities: [], memberships: {}, connections: [], error: cause?.message || "Groups could not be loaded." }));
      }
    })();
  }, [state.subject, state.ownerId]);

  // Verify membership for the displayed (filtered) communities that the
  // initial prefetch did not cover.
  const membershipFetchInFlight = useRef(new Set());
  useEffect(() => {
    if (groups.phase !== "ready") return;
    const needle = filter.trim().toLowerCase();
    const displayed = groups.communities
      .filter(c => !needle || (c.name + " " + (c.description || "")).toLowerCase().includes(needle))
      .slice(0, 6);
    const missing = displayed.filter(c =>
      !(c.id in groups.memberships) && !membershipFetchInFlight.current.has(c.id));
    if (missing.length === 0) return;
    missing.forEach(c => membershipFetchInFlight.current.add(c.id));
    (async () => {
      const fetched = {};
      await Promise.all(missing.map(async c => {
        try { fetched[c.id] = await getMyMembership(c.id); }
        catch { fetched[c.id] = null; }
        finally { membershipFetchInFlight.current.delete(c.id); }
      }));
      if (alive.current)
        setGroups(g => ({ ...g, memberships: { ...g.memberships, ...fetched } }));
    })();
  }, [groups.phase, groups.communities, groups.memberships, filter]);

  async function toggleJoin(community) {
    if (typeof groups.memberships[community.id] !== "boolean") return;
    const joining = !groups.memberships[community.id];
    setJoinBusy(community.id); setJoinError("");
    try {
      const actual = await changeMyMembership(community.id, joining);
      if (alive.current) setGroups(g => ({ ...g, memberships: { ...g.memberships, [community.id]: actual } }));
    } catch (cause) {
      if (alive.current) setJoinError(cause?.message || "Membership change was not confirmed.");
    } finally { if (alive.current) setJoinBusy(""); }
  }

  // Authorized Apply: only the verified owner of a draft campaign, only a
  // recommendation with a concrete suggested value. Success requires the
  // backend's verified-save receipt (see groundedAnalysisApply.mjs), then
  // the report reanalyzes from the refreshed record.
  const canApply = kind === "campaign" && state.subject?.owner_id === state.ownerId && state.subject?.status === "draft";
  async function applyFinding(finding) {
    const applyable = applyableRecommendation(finding);
    if (!canApply || !applyable || applyState[finding.id]?.phase === "applying") return;
    setApplyState(prev => ({ ...prev, [finding.id]: { phase: "applying", message: "" } }));
    setApplyNotice("");
    try {
      await applyGroundedRecommendation(authClient(), {
        ownerId: state.ownerId, campaignId: id, field: applyable.field, value: applyable.value,
      });
      if (!alive.current) return;
      setApplyState(prev => ({ ...prev, [finding.id]: { phase: "applied", message: "Applied — verified saved." } }));
      setApplyNotice("Applied and verified saved: " + finding.title + ". Reanalyzing with the updated record…");
      await load(true);
      if (alive.current) setApplyNotice("Applied and verified saved: " + finding.title + ". Report refreshed.");
    } catch (cause) {
      if (alive.current)
        setApplyState(prev => ({ ...prev, [finding.id]: { phase: "error", message: cause?.message || "The change could not be applied. Nothing was saved." } }));
    }
  }

  async function askNexus() {
    setNexus({ phase: "loading", answer: "", error: "" });
    try {
      const result = await askIFundAgent(authClient(), {
        question, agent: "nexus", ownerId: state.ownerId,
        campaignId: kind === "campaign" ? id : null,
        goalTitle: kind === "mission" ? state.subject?.title : null,
      });
      if (alive.current) setNexus({ phase: "ready", answer: result.answer, error: "" });
    } catch (cause) {
      if (alive.current) setNexus({ phase: "error", answer: "", error: cause?.message || "ZENITH is unavailable." });
    }
  }

  if (state.phase === "loading")
    return <main className="mx-auto max-w-3xl px-4 py-10"><h1 role="status" className="font-display text-3xl font-bold">Building your report…</h1></main>;
  if (state.phase === "error" || !report)
    return <main className="mx-auto max-w-3xl space-y-4 px-4 py-10">
      <h1 className="font-display text-3xl font-bold">Analysis report</h1>
      <p role="alert" className="rounded-xl border border-border bg-card p-5">{state.error}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={load} className="min-h-11 rounded-xl border border-border px-4 font-semibold">Retry</button>
        <Link to={kind === "mission" ? "/missions" : "/campaigns"} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 font-semibold">
          {kind === "mission" ? "My Missions" : "My Campaigns"}</Link>
      </div>
    </main>;

  const editHref = field => kind === "mission"
    ? "/missions/" + encodeURIComponent(id)
    : "/campaigns/" + encodeURIComponent(id) + "/edit#" + field;
  const needle = filter.trim().toLowerCase();
  const communities = groups.communities
    .filter(c => !needle || (c.name + " " + (c.description || "")).toLowerCase().includes(needle)).slice(0, 6);
  // Parity with Connections (retest 2026-12-18): the same secure-sign-in
  // platform list and states — Slack (kind "app") and Discord were
  // omitted by a social-only filter + 8-item slice.
  const social = CONNECTION_PLATFORMS.filter(p => p.method === "secure")
    .map(platform => {
      const record = groups.connections.find(row => matchesStoredConnection(row, OAUTH_PLATFORM_IDS[platform.id] || platform.id) && row.status !== "disconnected") || null;
      const status = connectionStatus(platform, {
        connected: record?.status === "connected" && Boolean(record?.verified_at),
        providerReady: groups.readiness.providers,
        runtimeReady: groups.readiness.runtimeReady,
        readinessKnown: groups.phase === "ready" && groups.readiness.readinessKnown,
      });
      return { platform, record, status };
    })
    .filter(({ platform }) => !needle || platform.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(b.status.state === "connected") - Number(a.status.state === "connected") ||
      a.platform.name.localeCompare(b.platform.name));
  const current = ANALYSIS_STAGES[stage - 1];

  return <main className="mx-auto max-w-3xl space-y-3 px-4 py-4 pb-28 sm:px-6 sm:py-5">
    <header className="space-y-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">One-click analysis · 6 stages — tap a stage, or use Next</p>
      <h1 className="font-display text-xl font-bold leading-tight sm:text-2xl">{report.title}</h1>
    </header>

    <StageJumpNav compact label="Report stages" stages={ANALYSIS_STAGES} current={stage} onSelect={setStage} />

    <StepCard compact n={current.n} name={current.name} hint={current.hint}>

      {stage === 1 && <>
        <p className="text-3xl font-bold tabular-nums">{report.ratings.total}<span className="text-lg text-muted-foreground">/{report.ratings.max}</span>
          <span className="ml-2 align-middle text-sm font-semibold">editorial completeness</span></p>
        <ul className="space-y-3">
          {report.ratings.rows.map(row => <li key={row.key}>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold">{row.label}</span>
              <span className="tabular-nums text-muted-foreground">{row.earned}/{row.max}</span>
            </div>
            <div className="analysis-bar-track mt-1 h-3 overflow-hidden rounded-full" role="img"
              aria-label={`${row.label}: ${row.earned} of ${plural(row.max, "point")}`}>
              <div className="analysis-bar-fill h-full rounded-full" style={{ width: row.pct + "%" }} />
            </div>
            {row.earned < row.max && <p className="mt-1 text-sm text-muted-foreground">{row.tip}{" "}
              <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to={editHref(row.field)}>Fix it</Link></p>}
          </li>)}
        </ul>
        {kind === "campaign" && <label className="flex min-h-11 items-center gap-3 rounded-xl border border-border p-3 text-sm">
          <input type="checkbox" checked={sharingPlan} onChange={e => setSharingPlan(e.target.checked)} className="size-5 shrink-0" />
          <span>I have a responsible plan to share this campaign. <span className="text-muted-foreground">Self-declared; connects nothing, publishes nothing.</span></span>
        </label>}
        <p className="text-xs text-muted-foreground">{report.ratings.disclosure}</p>
      </>}

      {stage === 2 && <>
        {report.fixFirst.checks && <ul className="space-y-2">
          {report.fixFirst.checks.map(check => <li key={check.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            <span><strong>{check.present ? "Present: " : "Review: "}</strong>{check.label}</span>
            {!check.present && <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to={editHref(check.field)}>Open field</Link>}
          </li>)}
        </ul>}
        {report.fixFirst.checksUnavailable &&
          <p role="status" className="text-sm text-muted-foreground">Strategy checks could not be verified just now; editorial fixes below still apply.</p>}
        {applyNotice && <p role="status" aria-live="polite" className="rounded-xl border border-emerald-500/40 bg-card p-3 text-sm font-semibold">{applyNotice}</p>}
        {report.fixFirst.findings.length === 0
          ? <p className="text-sm">No editorial fixes flagged. Still verify accuracy and permissions yourself.</p>
          : <ul className="space-y-3">{report.fixFirst.findings.map(finding => {
              const applyable = canApply ? applyableRecommendation(finding) : null;
              const apply = applyState[finding.id];
              return <li key={finding.id} className="rounded-xl border border-border p-3 text-sm">
              <p className="font-semibold">{finding.title}</p>
              <p className="mt-1 text-muted-foreground">{finding.advice}</p>
              {applyable && <details className="mt-1">
                <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary underline">Preview suggested {applyable.field}</summary>
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl border border-border bg-card p-3">{String(applyable.value)}</p>
              </details>}
              {!applyable && finding.needsInput && <p className="mt-1 font-semibold">{finding.needsInputReason || "Needs your input."}</p>}
              {!applyable && !finding.needsInput && applyableRecommendation(finding) && !canApply &&
                <p className="mt-1 font-semibold">Preview and Apply are available to the owner on a draft campaign.</p>}
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {applyable && <button type="button" disabled={apply?.phase === "applying" || apply?.phase === "applied"}
                  onClick={() => applyFinding(finding)} aria-label={"Apply suggestion: " + finding.title}
                  className="ifund-stage-button min-h-11 rounded-xl px-4 font-semibold disabled:opacity-50">
                  {apply?.phase === "applying" ? "Applying…" : apply?.phase === "applied" ? "Applied" : "Apply"}</button>}
                <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to={editHref(finding.field)}>Open the relevant field</Link>
              </div>
              {apply?.phase === "applied" && <p role="status" aria-live="polite" className="mt-1 font-semibold text-emerald-700 dark:text-emerald-300">{apply.message}</p>}
              {apply?.phase === "error" && <p role="alert" className="mt-1 font-semibold">{apply.message}</p>}
            </li>; })}</ul>}
        <p className="text-xs text-muted-foreground">Suggestions never rewrite your claims or invent facts. You approve every edit.{kind === "campaign" && state.subject?.status !== "draft" ? " Apply is available on draft campaigns; published campaigns use Open field." : ""}</p>
      </>}

      {stage === 3 && <>
        <p className="text-sm font-medium">{report.funding.suggestedNextStep}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {report.funding.channels.map(channel => <article key={channel.id} className="space-y-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{channel.title}</h3>
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">{CHANNEL_LABEL[channel.relevance]}</span>
            </div>
            <p className="text-sm text-muted-foreground">{channel.why}</p>
            <p className="text-sm">{channel.start}</p>
            <p className="text-xs text-muted-foreground">{channel.role} · Not checked for this {kind} · No funds confirmed</p>
            <Link to={channel.route + (channel.route === "/institutions" && kind === "campaign" ? "?campaign=" + encodeURIComponent(id) : "")}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">
              {channel.id === "financing" ? "Review financial information" : "Explore this pathway"}</Link>
          </article>)}
        </div>
        <h3 className="font-semibold">Checked opportunities that may fit</h3>
        {opps.phase === "loading" && <p role="status" className="text-sm text-muted-foreground">Checking verified opportunity records…</p>}
        {opps.phase === "error" && <p role="alert" className="text-sm">{opps.error}</p>}
        {opps.phase === "ready" && <>
          <p role="status" className="text-sm text-muted-foreground">{opps.items.length} open, checked record{opps.items.length === 1 ? "" : "s"} with topic overlap. Eligibility is unverified until you check the official terms.</p>
          {opps.items.map(item => <article key={item.id} className="space-y-1 rounded-xl border border-border p-3">
            <h4 className="font-semibold">{item.title}</h4>
            <p className="text-xs text-muted-foreground">{item.provider} · Source checked {String(item.verified_at).slice(0, 10)}</p>
            <p className="text-sm">{matchOpportunity(item, state.subject).summary}</p>
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">Review official terms and eligibility</a>
          </article>)}
        </>}
        <p className="text-xs text-muted-foreground">{report.funding.disclaimer}</p>
      </>}

      {stage === 4 && <>
        <ol className="space-y-3">
          {report.steps.map(step => <li key={step.id} className="flex gap-3 rounded-xl border border-border p-3 text-sm">
            <span aria-hidden="true" className="ifund-stage-badge flex size-8 shrink-0 items-center justify-center rounded-full font-bold">{step.n}</span>
            <div>
              <p>{step.label}</p>
              {step.field && <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to={editHref(step.field)}>Open field</Link>}
              {step.route && <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to={step.route}>Explore</Link>}
              {step.stage === 5 && <button type="button" onClick={() => setStage(5)} className="inline-flex min-h-11 items-center font-semibold text-primary underline">Go to stage 5</button>}
            </div>
          </li>)}
        </ol>
        <p className="text-xs text-muted-foreground">Check eligibility, deadlines and contact permissions before applying or reaching out. Nothing here submits or sends anything for you.</p>
      </>}

      {stage === 5 && <>
        <label className="block text-sm font-semibold" htmlFor="analysis-group-filter">Filter groups &amp; accounts</label>
        <input id="analysis-group-filter" type="search" inputMode="search" autoComplete="off" value={filter} onChange={e => setFilter(e.target.value)}
          placeholder="Search communities and platforms" className="analysis-field min-h-11 w-full rounded-xl px-4 text-base" />
        <h3 className="font-semibold">IFund communities — connect, review, you approve</h3>
        <p className="text-sm text-muted-foreground">Nothing connects on its own. Review a community first (View), then approve the connection yourself. You can disconnect any time.</p>
        {groups.phase === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading communities…</p>}
        {groups.phase === "error" && <p role="alert" className="text-sm">{groups.error}</p>}
        {joinError && <p role="alert" className="text-sm">{joinError}</p>}
        {groups.phase === "ready" && (communities.length === 0
          ? <p className="text-sm text-muted-foreground">No published IFund communities match. <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to="/community">Browse communities</Link></p>
          : <ul className="space-y-3">{communities.map(community => <li key={community.id} className="space-y-1 rounded-xl border border-border p-3">
              <p className="font-semibold">{community.name}</p>
              {community.description && <p className="line-clamp-2 text-sm text-muted-foreground">{community.description}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={joinBusy === community.id || typeof groups.memberships[community.id] !== "boolean"} onClick={() => toggleJoin(community)}
                  className="ifund-stage-button min-h-11 rounded-xl px-4 text-sm font-semibold disabled:opacity-50">
                  {joinBusy === community.id ? "Working…"
                    : groups.memberships[community.id] === true ? "Connected — disconnect"
                    : groups.memberships[community.id] === false ? "Connect — review & approve"
                    : groups.memberships[community.id] === null ? "Membership unverified"
                    : "Checking membership…"}</button>
                <Link to={"/community/" + encodeURIComponent(community.id)} className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold">View</Link>
              </div>
            </li>)}</ul>)}
        <h3 className="font-semibold">External groups — connect, review, you approve</h3>
        <p className="text-sm text-muted-foreground">IFund cannot join external groups for you today. Connect an account, review the group yourself, and approve any join on that platform. Nothing is auto-joined.</p>
        {groups.error && groups.phase === "ready" && <p role="status" className="text-sm text-muted-foreground">{groups.error}</p>}
        <ul className="space-y-3">
          {social.map(({ platform, status }) => <li key={platform.id} className="space-y-1 rounded-xl border border-border p-3 text-sm" data-connection-state={status.state}>
            <p className="font-semibold">{platform.name} <span className="ml-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">
              {status.label}</span></p>
            <p className="text-muted-foreground">{status.detail}</p>
            <Link to={"/connections?connect=" + encodeURIComponent(platform.id)}
              className="inline-flex min-h-11 items-center font-semibold text-primary underline">
              {status.state === "connected" ? "Review connection"
                : status.state === "available" ? "Connect account"
                : status.state === "not_set_up" ? "See connection options"
                : "Check Connections"}</Link>
          </li>)}
        </ul>
      </>}

      {stage === 6 && <>
        <p className="text-sm text-muted-foreground">Optional. One question counts toward your plan's AI question allowance (Free is capped). The answer is advice only — it submits, joins and publishes nothing.</p>
        <label className="block text-sm font-semibold" htmlFor="analysis-nexus-question">Your question for ZENITH</label>
        <textarea id="analysis-nexus-question" value={question} onChange={e => setQuestion(e.target.value)}
          maxLength={2000} rows={4} placeholder="Ask about your report"
          className="analysis-field w-full rounded-xl px-4 py-3 text-base" />
        <button type="button" disabled={nexus.phase === "loading" || !question.trim()} onClick={askNexus}
          className="ifund-stage-button min-h-11 rounded-xl px-5 font-semibold disabled:opacity-50">
          {nexus.phase === "loading" ? "Asking ZENITH…" : "Ask ZENITH"}</button>
        {nexus.phase === "error" && <p role="alert" className="text-sm">{nexus.error}</p>}
        {nexus.phase === "ready" && <div className="space-y-2 rounded-xl border border-border p-4 text-sm" aria-live="polite">
          {nexus.answer.split(/\n\s*\n/).filter(Boolean).slice(0, 2).map((para, i) => <p key={i}>{para}</p>)}
        </div>}
        <p className="text-xs text-muted-foreground">Prefer the full workspace? <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" to="/agents?tab=strategy">Open Strategy</Link> — it stays available.</p>
      </>}
    </StepCard>

    <NextBar n={stage} total={6} name={current.name}
      onBack={() => setStage(stage - 1)} onNext={() => setStage(stage + 1)}
      doneTo={stage === 6 ? (kind === "mission" ? "/missions/" + encodeURIComponent(id) : "/campaigns") : undefined} />
  </main>;
}
