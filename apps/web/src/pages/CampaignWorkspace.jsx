import AgentAdviceReview from "@/components/agents/AgentAdviceReview";
import CampaignUpdateComposer from "@/components/campaigns/CampaignUpdateComposer";
import FieldAiControls from "@/components/campaigns/FieldAiControls";
import CampaignImageChoices from "@/components/campaigns/CampaignImageChoices";
import { requestFieldAdjust } from "@/api/campaignDraft";
import { uploadCampaignCover, validateCoverFile } from "@/api/campaignMedia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { authClient } from "@/api/auth";
import { loadOwnerCampaign, saveOwnerCampaign, setCampaignStatus, isCampaignConflict } from "@/api/ownerCampaigns";
import { getCampaignDetail } from "@/api/publicData";
import { listMissions, listMissionCampaignLinks, listMissionTasks, setMissionTaskState } from "@/api/missions";
import {
  emptyCampaignForm, validateCampaignForm, publishReadiness,
  campaignStatusLabel, campaignStatusTone, coverImageUrl, coverIsAI, TITLE_MAX, SUMMARY_MAX, STORY_MAX, COVER_URL_MAX,
} from "@/lib/campaignLifecycle";
import { CAMPAIGN_WORKSPACE_TABS, WORKSPACE_GROUPS, groupForWorkspaceTab, tabForWorkspaceField, tabForValidationProblem } from "@/lib/campaignWorkspaceTabs.mjs";
import HubbleArt from "@/components/cosmic/HubbleArt";
import { createDraftAutosaver, draftAutosaveSnapshot } from "@/lib/campaignDraftAutosave";
import { categoryLabels } from "@/components/campaigns/CampaignCard";
import { WaysToHelp } from "@/components/campaigns/WaysToHelp";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { normalizeSupportTypes } from "@/lib/supportNeeds.mjs";
import { templateCategory, templateStyle, validateTemplateParams, validateTemplateStyle } from "@/lib/campaignTemplates";
import PageError from "@/components/PageError";
import PrelaunchNotice from "@/components/prelaunch/PrelaunchNotice";
import { usePublicCampaignFundraising } from "@/lib/useFundraisingMode";
import { Loader2, Save, PlayCircle, PauseCircle, LockKeyhole } from "lucide-react";
import { useAuthSession } from "@/hooks/useAuthSession";
import WritingDraftReview from "@/components/campaigns/WritingDraftReview";
import PrepublicationGate from "@/components/campaigns/PrepublicationGate";
import CampaignReadinessScore from "@/components/campaigns/CampaignReadinessScore";
import AnalyzeButton from "@/components/campaigns/AnalyzeButton";
import CampaignLocationFields from "@/components/atlas/CampaignLocationFields";
import CampaignDocuments from "@/components/campaigns/CampaignDocuments";
import { useEnumParam } from "@/hooks/useUrlState";
import { plural } from "@/lib/plural.mjs";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";
import { isCampaignVideo } from "@/lib/campaignTheme.mjs";

const CATEGORY_ORDER = ["medical", "emergency", "education", "community", "animals",
  "business", "creative", "memorial", "disaster_relief", "environment", "other"];

const fieldClass = "mt-2 min-h-12 w-full rounded-xl border border-input bg-background px-4";
const money = (value) => "$" + Number(value || 0).toLocaleString();

// Sprint 4 (2026-11-25): unified Campaign Workspace (40-page list, page 19).
// The single-page editor moved here as tab panels — same components, same
// handlers, same save/publish/pause/conflict behavior. The old route
// /campaigns/:id/edit redirects here (see EditCampaign.jsx) so saved links,
// agent handoffs and field deep links keep working: #campaign-title,
// #campaign-summary and #campaign-story open the Story tab, #campaign-goal
// opens Goals, and #campaign-atlas-location opens the Media tab.
// Tabs with no backend are honest: Updates, Finance Tasks and Spending show
// explicit "not yet tracked" states and never invent entries, counts or
// totals. Tasks and Missions read only real linked-mission data, and
// Missions stay visibly separated and labeled PRIVATE — a Mission never
// publishes a fundraiser on its own.
export default function CampaignWorkspace() {
  const donationsEnabled = usePublicCampaignFundraising();
  const { user } = useAuthSession();
  const { id } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const alive = useRef(true);
  const lock = useRef(false);
  const [form, setForm] = useState(emptyCampaignForm);
  // Last form confirmed saved (or loaded) from the server, for the
  // tab-switch save: only genuinely changed drafts are written back.
  const savedFormRef = useRef(null);
  const [status, setStatus] = useState("draft");
  // Server autosave for an edited draft (see lib/campaignDraftAutosave):
  // once the campaign lives on the account, a typed edit must reach the
  // server without waiting for another explicit Save — clicking "Back to
  // my campaigns" used to discard it silently. Mirrors the campaign
  // editor: a changed draft is written back after a short quiet period,
  // and leaving the workspace flushes a dirty draft immediately.
  const saveRef = useRef(null);
  const statusRef = useRef(status);
  const workspaceAutosaver = useRef(null);
  if (workspaceAutosaver.current === null) {
    workspaceAutosaver.current = createDraftAutosaver({
      delayMs: 1500,
      onSave: () => saveRef.current?.(statusRef.current, { autosave: true }),
    });
  }
  // Latest autosave snapshot + guards, refreshed after every render so the
  // unmount flush below reads current values instead of mount-time ones.
  const flushStateRef = useRef(null);
  const [phase, setPhase] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoffBusy, setHandoffBusy] = useState(false);
  // B4: workspace tab state lives in the URL (?tab=goals) with history
  // push on switch (after the save-on-switch guard in switchTab), so
  // tabs are deep-linkable and Back returns to the previous tab.
  // Invalid ?tab= values are normalized away with a replace. Field-hash
  // and agentAdvice deep links below still win on arrival (replace).
  const [tab, setTab] = useEnumParam({ param: "tab", allowed: CAMPAIGN_WORKSPACE_TABS, fallback: "story" });
  // Lazily loaded real data for tabs with no editor form: verified public
  // donation totals, and tasks/missions linked to this campaign.
  const [financePhase, setFinancePhase] = useState("idle");
  const [financeTotals, setFinanceTotals] = useState(null);
  const [financeError, setFinanceError] = useState("");
  const [linkedPhase, setLinkedPhase] = useState("idle");
  const [linkedMissions, setLinkedMissions] = useState([]);
  const [allMissions, setAllMissions] = useState([]);
  const [linkedError, setLinkedError] = useState("");
  const [taskBusy, setTaskBusy] = useState("");
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverMessage, setCoverMessage] = useState("");
  const coverUploadLock = useRef(false);
  // Serializes per-field writing requests across the three fields, the
  // same one-at-a-time rule the campaign creator applies.
  const writingLock = useRef(false);

  const load = useCallback(async () => {
    setPhase("loading"); setLoadError(""); setError("");
    try {
      const campaign = await loadOwnerCampaign(authClient(), id);
      if (!alive.current) return;
      const loaded = {
        title: campaign.title || "",
        summary: campaign.summary || "",
        story: campaign.story || "",
        category: campaign.category || "community",
        goal_amount: Number(campaign.goal_amount) > 0 ? String(campaign.goal_amount) : "",
        cover_image_url: campaign.cover_image_url || "",
        cover_image_is_ai: coverIsAI(campaign.cover_image_url || ""),
        map_opt_in: campaign.map_opt_in === true,
        public_location_label: campaign.public_location_label || "",
        map_latitude: campaign.map_latitude === null ? "" : String(campaign.map_latitude),
        map_longitude: campaign.map_longitude === null ? "" : String(campaign.map_longitude),
        // Template look, parameters and support choices round-trip unchanged
        // through workspace saves; they are edited in Step 0 of the campaign
        // editor, not here. Loaded values are normalised the same way the
        // editor loads them, so a legacy or hand-written row never leaves
        // the form holding an unknown id or an over-long list.
        support_types: normalizeSupportTypes(campaign.support_types),
        template_style: validateTemplateStyle(campaign.template_style) || "",
        template_params: validateTemplateParams(campaign.template_params),
      };
      setForm(loaded);
      savedFormRef.current = loaded;
      // The loaded row is the confirmed server state: the autosaver must
      // not rewrite it back as if the owner had just edited it.
      workspaceAutosaver.current?.setSaved(draftAutosaveSnapshot(loaded));
      setStatus(campaign.status);
      setPhase("ready");
    } catch (cause) {
      if (!alive.current) return;
      setLoadError(cause?.message || "That campaign could not be loaded.");
      setPhase("error");
    }
  }, [id]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      // Flush a dirty draft before the workspace goes away: clicking
      // "Back to my campaigns" right after typing used to discard the edit.
      const flushState = flushStateRef.current;
      if (flushState) workspaceAutosaver.current?.flush(flushState.snapshot, flushState.canSave);
      alive.current = false;
    };
  }, [load]);

  // Agent advice handoffs land on the Growth tab, where AgentAdviceReview
  // lives. It consumes and clears the ?agentAdvice= parameter itself.
  const agentAdviceHandled = useRef("");
  useEffect(() => {
    if (phase !== "ready") return;
    const adviceId = searchParams.get("agentAdvice");
    // Once per handoff: tab switches also change searchParams, and
    // re-running would bounce the member back to Growth.
    if (!adviceId || agentAdviceHandled.current === adviceId) return;
    agentAdviceHandled.current = adviceId;
    if (tab !== "growth") setTab("growth", { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, searchParams]);

  // Strategy and review cards deep-link to the exact editor field: switch to
  // the tab containing the target field first, then scroll/focus it.
  useEffect(() => {
    if (phase !== "ready") return;
    const targetId = location.hash.slice(1);
    const targetTab = tabForWorkspaceField(targetId);
    if (!targetTab || targetTab === tab) return;
    setTab(targetTab, { replace: true });
    // tab is read for the arrival check only; re-running on every tab
    // switch would fight the member's own tab clicks while a field
    // hash is still in the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, location.hash]);

  useEffect(() => {
    if (phase !== "ready") return;
    const targetId = location.hash.slice(1);
    if (!tabForWorkspaceField(targetId)) return;
    const field = document.getElementById(targetId);
    if (!field) return;
    field.scrollIntoView({ behavior: "smooth", block: "center" });
    field.focus({ preventScroll: true });
  }, [phase, location.hash, tab]);

  // Verified public donation totals, loaded lazily on first Finance Tasks
  // visit. getCampaignDetail returns null while the campaign is unpublished
  // (no public row) — that is shown as "not published yet", never as zero.
  const loadFinanceTotals = useCallback(async () => {
    if (financePhase === "loading" || financePhase === "ready") return;
    setFinancePhase("loading"); setFinanceError("");
    try {
      const detail = await getCampaignDetail(id);
      if (!alive.current) return;
      setFinanceTotals(detail);
      setFinancePhase("ready");
    } catch (cause) {
      if (!alive.current) return;
      setFinanceError(cause?.message || "Verified donation totals are temporarily unavailable.");
      setFinancePhase("error");
    }
  }, [id, financePhase]);

  useEffect(() => {
    if (tab === "finance") loadFinanceTotals();
  }, [tab, loadFinanceTotals]);

  // No API lists Missions by campaign, so discovery scans the owner's
  // Missions (bounded to the first 30) and keeps the ones linked to this
  // campaign. Shared by the Tasks and Missions tabs; loaded lazily once.
  const loadLinkedMissions = useCallback(async () => {
    if (linkedPhase === "loading" || linkedPhase === "ready") return;
    setLinkedPhase("loading"); setLinkedError("");
    try {
      const client = authClient();
      const missions = await listMissions(client, { limit: 30 });
      const links = await Promise.all(missions.map((mission) =>
        listMissionCampaignLinks(client, mission.id).catch(() => [])));
      const linked = missions.filter((mission, index) =>
        links[index].some((link) => link.campaign_id === id));
      const withTasks = await Promise.all(linked.map(async (mission) => ({
        mission,
        tasks: await listMissionTasks(client, mission.id).catch(() => []),
      })));
      if (!alive.current) return;
      setAllMissions(missions);
      setLinkedMissions(withTasks);
      setLinkedPhase("ready");
    } catch (cause) {
      if (!alive.current) return;
      setLinkedError(cause?.message || "Linked Missions could not be loaded.");
      setLinkedPhase("error");
    }
  }, [id, linkedPhase]);

  useEffect(() => {
    if (tab === "tasks" || tab === "missions") loadLinkedMissions();
  }, [tab, loadLinkedMissions]);

  async function toggleLinkedTask(missionId, task) {
    if (taskBusy) return;
    setTaskBusy(task.id); setError("");
    try {
      const updated = await setMissionTaskState(authClient(), missionId, task.id, task.revision, task.state === "done" ? "todo" : "done");
      setLinkedMissions((current) => current.map((entry) => entry.mission.id !== missionId ? entry : {
        ...entry,
        tasks: entry.tasks.map((item) => item.id === task.id ? updated : item),
      }));
      setNotice("Task progress saved.");
    } catch (cause) {
      setError(cause?.message || "Task update failed.");
    } finally {
      setTaskBusy("");
    }
  }

  const change = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const disabled = busy || handoffBusy || phase !== "ready";

  // Per-field writing help for an existing campaign, through the same
  // campaign-preview gateway and requestFieldAdjust contract the creator
  // uses. Context is the campaign's own current title, summary and story
  // (this workspace has no separate writing brief), linked to this
  // campaign id so the server owner-checks it. The full result — including
  // its assistance/ai_inference state — returns to FieldAiControls, which
  // labels a free-outline result as such; nothing is applied until the
  // owner chooses "Use this version", and applying only fills the field:
  // drafts then autosave, a live campaign still needs Save changes.
  const writingContext = [form.title, form.summary, form.story]
    .map((value) => (value || "").trim()).filter(Boolean).join("\n\n").slice(0, 1500);
  async function adjustField(field, action) {
    if (writingLock.current)
      throw new Error("Another writing request is running. Wait for it to finish, then try again.");
    if (writingContext.length < 12)
      throw new Error("Add a title, short description or story first — the writing assistant works from your own words.");
    const currentText = form[field] || "";
    if (action !== "regenerate" && currentText.length > 12000)
      throw new Error("This text is too long to adjust in one request. Shorten it first, or choose Regenerate for a fresh version.");
    writingLock.current = true;
    try {
      const result = await requestFieldAdjust(authClient(), {
        details: writingContext,
        beneficiary: "",
        need: "",
        cause: form.category,
        goal: form.goal_amount,
        field,
        adjust: action,
        currentText: action === "regenerate" ? "" : currentText,
        campaign_id: id,
      });
      if (result?.ai_inference === true) window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      return result;
    } finally {
      writingLock.current = false;
    }
  }
  const fieldAiDisabled = disabled || writingContext.length < 12;
  function applyFieldSuggestion(field, text) {
    change(field, text);
    setError(""); setNotice("");
  }

  // Cover selection (uploaded photo or generated illustration) only fills
  // cover_image_url in the form; it persists through the existing
  // saveOwnerCampaign path — draft autosave, or Save changes on a live
  // campaign — with the AI-artwork provenance flag riding the payload.
  function applyCover(url, isAi, message) {
    setForm((current) => ({ ...current, cover_image_url: coverImageUrl(url), cover_image_is_ai: isAi === true }));
    setError("");
    setCoverMessage(message + (status === "active"
      ? " Choose Save changes to keep it on your live campaign."
      : " It autosaves with your draft — Save changes keeps it too."));
  }
  async function handleCoverUpload(file) {
    if (coverUploadLock.current || !file) return;
    const problem = validateCoverFile(file);
    if (problem) { setError(problem); return; }
    coverUploadLock.current = true;
    setCoverUploading(true);
    setCoverMessage("");
    setError("");
    try {
      const url = await uploadCampaignCover(authClient(), file);
      if (!alive.current) return;
      applyCover(url, false, "Cover image uploaded and selected.");
    } catch (cause) {
      if (alive.current) setError(cause?.message || "The cover image could not be uploaded. Try a smaller JPG or PNG.");
    } finally {
      coverUploadLock.current = false;
      if (alive.current) setCoverUploading(false);
    }
  }
  const readiness = publishReadiness(form);

  // Autosave snapshot: the canonical payload the next save would write,
  // so only changes that would change the server write count as dirty.
  const workspaceSnapshot = useMemo(() => draftAutosaveSnapshot(form), [form]);
  // Only unpublished campaigns auto-save here: writing half-edited content
  // to a live campaign on a keystroke pause would publish unfinished work,
  // so active campaigns keep the explicit Save button — the same rule as
  // the tab-switch save.
  const autosaveCanSave = Boolean(phase === "ready" && status !== "active" && !disabled && user?.id);
  useEffect(() => { flushStateRef.current = { snapshot: workspaceSnapshot, canSave: autosaveCanSave }; });
  // Keep the latest save() reachable from the autosaver timer, and the
  // current status so the autosave writes back the same status it read.
  useEffect(() => { saveRef.current = save; statusRef.current = status; });
  // Server autosave for an edited draft: a changed goal (or any other
  // field) reaches the server after a short quiet period, without another
  // explicit Save. Only a loaded server campaign auto-saves; the
  // loading/error states keep the explicit Save button.
  useEffect(() => {
    const autosaver = workspaceAutosaver.current;
    if (!autosaver) return;
    autosaver.schedule(workspaceSnapshot, autosaveCanSave);
    return () => autosaver.cancel();
  }, [workspaceSnapshot, autosaveCanSave]);

  // Optional Edit: jump to the first editable field of the current tab and
  // focus it. It changes nothing and saves nothing — it only moves the
  // cursor to where editing happens. Offered only on the tabs that have
  // editable fields (Story, Media, Goals); the other tabs show read-only
  // records or links, so there is nothing to focus there.
  const EDITABLE_TABS = ["story", "media", "goals"];
  function editCurrentTab() {
    const panel = document.getElementById(`workspace-panel-${tab}`);
    const field = panel?.querySelector("input:not([disabled]):not([type=\"file\"]), textarea:not([disabled]), select:not([disabled])");
    if (field) {
      field.scrollIntoView({ behavior: "smooth", block: "center" });
      field.focus({ preventScroll: true });
    }
  }

  async function save(nextStatus, { autosave = false } = {}) {
    if (lock.current || handoffBusy || phase !== "ready") return false;
    const problems = validateCampaignForm(form, { publish: nextStatus === "active" && status !== "active" });
    if (problems.length) {
      // An autosave skips invalid forms quietly: the owner fixes the field
      // and the next edit retries, while an explicit save reports the error.
      if (!autosave) {
        setError(problems[0]); setNotice("");
        const targetTab = tabForValidationProblem(problems[0]);
        if (targetTab && targetTab !== tab) setTab(targetTab, { replace: true });
      }
      return false;
    }
    lock.current = true;
    // A background autosave must not freeze the form (busy disables every
    // input) or clear an explicit-save error the owner still needs to see.
    if (!autosave) { setBusy(true); setError(""); setNotice(""); }
    try {
      const saved = await saveOwnerCampaign(authClient(), form, { id, status: nextStatus });
      setStatus(saved.status);
      savedFormRef.current = form;
      // The row now matches this form: the autosaver must not rewrite it.
      workspaceAutosaver.current?.setSaved(draftAutosaveSnapshot(form));
      // An autosave stays quiet: a notice on every keystroke pause would
      // be noise.
      if (!autosave) setNotice(nextStatus === "active"
        ? "Your campaign is published and visible on Discover."
        : "Your changes were saved.");
      return true;
    } catch (cause) {
      // Another session changed this campaign; reload its stored state rather
      // than leaving a stale form on screen.
      if (isCampaignConflict(cause)) {
        load();
        setError(autosave
          ? "This campaign changed in another session. Your latest edits were not saved."
          : (cause?.message || "Your changes were not saved."));
      } else if (!autosave) {
        setError(cause?.message || "Your changes were not saved.");
      }
      return false;
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  // Switching tabs saves an edited draft before leaving it, so tab
  // navigation can never lose work — the same guarantee as the creation
  // wizard's Continue. Only unpublished campaigns auto-save here: writing
  // half-edited content to a live campaign on a tab click would publish
  // unfinished work, so active campaigns keep the explicit Save button.
  // A failed save keeps the user on the current tab with the error shown.
  // (Kept after save() so the Edit guard — editCurrentTab never saves —
  // keeps reading cleanly.)
  async function switchTab(target) {
    if (target === tab) return;
    if (status !== "active" && savedFormRef.current &&
        JSON.stringify(form) !== JSON.stringify(savedFormRef.current)) {
      const ok = await save(status);
      if (!ok) return;
    }
    setTab(target);
  }

  async function toggleStatus() {
    if (lock.current || handoffBusy || phase !== "ready") return;
    const next = status === "active" ? "paused" : "active";
    if (next === "active" && !readiness.ready) {
      setError(readiness.missing[0]); setNotice("");
      const targetTab = tabForValidationProblem(readiness.missing[0]);
      if (targetTab && targetTab !== tab) setTab(targetTab, { replace: true });
      return;
    }
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const saved = await setCampaignStatus(authClient(), id, next);
      setStatus(saved.status);
      setNotice(next === "active"
        ? "Your campaign is published and visible on Discover."
        : "Your campaign is paused and hidden from Discover.");
    } catch (cause) {
      setError(cause?.message || "The campaign status change was not saved.");
      if (isCampaignConflict(cause)) load();
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  if (phase === "loading") {
    return <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 role="status" className="flex items-center gap-2 font-display text-3xl font-bold">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" /> Loading your campaign…
      </h1>
    </main>;
  }

  if (phase === "error") {
    return <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-3xl font-bold">Campaign Workspace</h1>
      <PageError message={loadError} onRetry={load} />
      <p className="mt-6 text-center text-sm">
        <Link to="/campaigns" className="underline">Back to my campaigns</Link>
      </p>
    </main>;
  }

  const linkedTasks = linkedMissions.flatMap((entry) =>
    entry.tasks.map((task) => ({ mission: entry.mission, task })));

  return <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
    <header className="space-y-3">
      <Link to="/campaigns" className="text-sm underline">Back to my campaigns</Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-3xl font-bold">Campaign Workspace</h1>
        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${campaignStatusTone(status)}`}>
          {campaignStatusLabel(status)}
        </span>
        <AnalyzeButton id={id} label="Analyze campaign" />
      </div>
      <p className="text-muted-foreground">Changes stay private until you publish. {donationsEnabled ? "Published, active campaigns can accept verified PayPal donations." : "Live donation checkout is temporarily unavailable."}</p>
    </header>

    {!donationsEnabled && <PrelaunchNotice compact />}

    <nav aria-label="Campaign workspace groups" className="flex flex-wrap gap-2">
      {WORKSPACE_GROUPS.map((group) => {
        const activeGroup = groupForWorkspaceTab(tab).id === group.id;
        const className = `inline-flex min-h-11 flex-col justify-center rounded-xl border px-4 py-2 text-left text-sm font-semibold ${activeGroup ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;
        if (group.id === "preview") {
          return status === "active" ? (
            <Link key={group.id} to={`/campaign/${id}`} className={className} aria-label="Preview — view public campaign page">
              {group.label}<span className="text-xs font-medium opacity-80">{group.sub}</span>
            </Link>
          ) : (
            <span key={group.id} className={`${className} opacity-60`} aria-label="Preview — publish to see the public page" title="Publish to preview the public page">
              {group.label}<span className="text-xs font-medium opacity-80">Publish to preview</span>
            </span>
          );
        }
        return (
          <button key={group.id} type="button" aria-pressed={activeGroup}
            onClick={() => void switchTab(group.tabs[0])} className={className}
            aria-label={`${group.label} — ${group.sub}`}>
            {group.label}<span className="text-xs font-medium opacity-80">{group.sub}</span>
          </button>
        );
      })}
      <Link to="/connections" className="inline-flex min-h-11 flex-col justify-center rounded-xl border border-border bg-card px-4 py-2 text-left text-sm font-semibold" aria-label="Connected accounts — open Connections">
        Connected accounts<span className="text-xs font-medium opacity-80">External posting needs your approval</span>
      </Link>
    </nav>

    <div role="tablist" aria-label="Campaign workspace sections" className="flex gap-2 overflow-x-auto pb-1" onKeyDown={(e) => handleTablistKeyDown(e, (id) => void switchTab(id))}>
      {CAMPAIGN_WORKSPACE_TABS.map((item) => (
        <button key={item.id} type="button" role="tab" id={`workspace-tab-${item.id}`} data-tab-id={item.id} tabIndex={tab === item.id ? 0 : -1}
          aria-selected={tab === item.id} aria-controls={`workspace-panel-${item.id}`}
          onClick={() => void switchTab(item.id)}
          className={`min-h-11 shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${tab === item.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>
          {item.label}
        </button>
      ))}
    </div>

    <form className="space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-8" onSubmit={(event) => { event.preventDefault(); save(status); }}>
      {tab === "story" && (
        <div role="tabpanel" id="workspace-panel-story" aria-labelledby="workspace-tab-story" className="space-y-5">
          <WritingDraftReview onBusyChange={setHandoffBusy} ownerId={user?.id || null} campaignId={id} disabled={disabled} onApply={copy => { setForm(previous => ({ ...previous, ...copy })); setError(""); setNotice(""); }} />
          <label className="block font-semibold">Campaign title
            <input id="campaign-title" required maxLength={TITLE_MAX} value={form.title} disabled={disabled}
              onChange={(e) => change("title", e.target.value)} className={fieldClass} />
          </label>
          <div className="rounded-2xl bg-slate-950 p-4 text-white">
            <FieldAiControls field="title" value={form.title} label="Campaign title" disabled={fieldAiDisabled}
              onGenerate={(action) => adjustField("title", action)} onApply={(text) => applyFieldSuggestion("title", text)} />
          </div>
          <label className="block font-semibold">Short description
            <textarea id="campaign-summary" aria-label="Short description" rows={3} maxLength={SUMMARY_MAX} value={form.summary} disabled={disabled}
              onChange={(e) => change("summary", e.target.value)} className="mt-2 w-full rounded-xl border border-input bg-background p-4" />
          </label>
          <div className="rounded-2xl bg-slate-950 p-4 text-white">
            <FieldAiControls field="summary" value={form.summary} label="Short description" disabled={fieldAiDisabled}
              onGenerate={(action) => adjustField("summary", action)} onApply={(text) => applyFieldSuggestion("summary", text)} />
          </div>
          <p className="text-sm text-muted-foreground">Story format: 2–3 paragraphs, separated by a blank line, with 3–5 complete sentences each.</p>
          <label className="block font-semibold">Your story
            <textarea id="campaign-story" aria-label="Your story" rows={8} maxLength={STORY_MAX} value={form.story} disabled={disabled}
              onChange={(e) => change("story", e.target.value)} className="mt-2 w-full rounded-xl border border-input bg-background p-4" />
          </label>
          <div className="rounded-2xl bg-slate-950 p-4 text-white">
            <FieldAiControls field="story" value={form.story} label="Story" disabled={fieldAiDisabled}
              onGenerate={(action) => adjustField("story", action)} onApply={(text) => applyFieldSuggestion("story", text)} />
          </div>
          <p className="text-sm text-muted-foreground">
            {writingContext.length < 12
              ? "Writing help works from your own words — add a title, short description or story first."
              : status === "active"
                ? "Suggestions never replace your text on their own. Use this version fills the field; Save changes keeps it on your live campaign."
                : "Suggestions never replace your text on their own. Use this version fills the field and your draft autosaves."}
          </p>
          <label className="block font-semibold">Category
            <select id="campaign-category" value={form.category} disabled={disabled}
              onChange={(e) => change("category", e.target.value)} className={fieldClass}>
              {CATEGORY_ORDER.map((value) => <option key={value} value={value}>{categoryLabels[value] || value}</option>)}
            </select>
          </label>
          <CollapsibleSection title="Ways to help" accent="emerald" ariaLabel="Ways to help" description="Support kinds you chose and the template look for this campaign.">
            <WaysToHelp supportTypes={form.support_types} groceryList={form.template_params?.grocery_list || ""} />
            {(!form.support_types || form.support_types.length === 0) && (
              <p className="text-sm text-muted-foreground">No kinds of support chosen yet.</p>
            )}
            <p className="mt-3 text-sm text-muted-foreground">
              Template look: {templateStyle(form.template_style || templateCategory(form.category).style).name}
              {form.template_style ? "" : " (the " + templateCategory(form.category).label + " signature)"}.
            </p>
            <p className="mt-2 text-sm">
              <Link to={`/create?draft=${encodeURIComponent(id)}`} className="font-semibold text-primary underline">Edit support, template details and look in Step 0 of the campaign editor</Link>
            </p>
          </CollapsibleSection>
          <CampaignReadinessScore form={form} />
          <PrepublicationGate form={form} campaignId={id} canSend={status !== "active"} disabled={disabled} onApply={value=>setForm(previous=>({...previous,story:value}))} onApplyFields={fields=>{setForm(previous=>({...previous,...fields}));setNotice("");}} />
          {!readiness.ready && status === "draft" && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">Before you can publish</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {readiness.missing.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === "media" && (
        <div role="tabpanel" id="workspace-panel-media" aria-labelledby="workspace-tab-media" className="space-y-5">
          {/^https?:\/\//i.test(form.cover_image_url.trim()) && (
            <figure className="m-0">
              <div className="aspect-[16/9] w-full max-w-md overflow-hidden rounded-xl bg-slate-950">
                {isCampaignVideo(form.cover_image_url.trim())
                  ? <video src={form.cover_image_url.trim()} controls playsInline preload="metadata" aria-label="Current cover video preview" className="h-full w-full object-contain" />
                  : <img src={form.cover_image_url.trim()} alt="Current cover preview" className="h-full w-full object-contain" />}
              </div>
              <figcaption className="mt-1 text-xs text-muted-foreground">Current cover preview — shown whole, never cropped.{form.cover_image_is_ai ? " IFund-generated illustration." : ""}</figcaption>
            </figure>
          )}
          <label className="block font-semibold">Upload your cover photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" disabled={disabled || coverUploading}
              onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void handleCoverUpload(file); }}
              className="mt-2 block min-h-12 w-full rounded-xl border border-input bg-background p-3 text-sm font-normal" />
          </label>
          {coverUploading && <p role="status" className="text-sm text-muted-foreground">Uploading photo…</p>}
          {coverMessage && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{coverMessage}</p>}
          <CampaignImageChoices title={form.title} description={(form.summary || form.story).slice(0, 900)}
            onApply={(url, provenance) => applyCover(url, provenance?.cover_image_is_ai === true, "Your IFund illustration is selected as the cover.")}
            disabled={disabled || coverUploading} />
          <label className="block font-semibold">Or paste a cover image URL (optional)
            <input id="campaign-cover" type="url" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" maxLength={COVER_URL_MAX} value={form.cover_image_url} disabled={disabled}
              onChange={(e) => { const url = e.target.value; setForm((current) => ({ ...current, cover_image_url: url, cover_image_is_ai: coverIsAI(url) })); setCoverMessage(""); }} className={fieldClass} />
          </label>
          <CampaignDocuments key={(user?.id||"guest")+":"+id} campaignId={id} ownerId={user?.id||null} />
          <p className="text-sm text-muted-foreground">
            More image and video tools live in{" "}
            <Link to="/media-studio?tab=generator" className="font-semibold text-primary underline">Media Studio</Link>.
            {status === "active" ? " A new cover reaches your live campaign when you choose Save changes." : " A new cover autosaves with your draft."}
          </p>
        </div>
      )}

      {tab === "map" && (
        <div role="tabpanel" id="workspace-panel-map" aria-labelledby="workspace-tab-map" className="space-y-5">
          <h2 className="text-xl font-semibold">Campaign map</h2>
          <p className="text-sm text-muted-foreground">Approximate city-level location only — never your home address. Ask ZENITH in the existing agent chat to find nearby opt-in campaigns; sponsor/venue discovery and routing stay off until a compliant free provider is enabled.</p>
          <CampaignLocationFields form={form} change={change} disabled={disabled} />
          <ul className="space-y-2 text-sm" aria-label="Map capability status">
            <li className="rounded-xl border border-border p-3">Nearby IFund campaigns: available (opt-in, approximate)</li>
            <li className="rounded-xl border border-border p-3">Sponsors, venues, routes: unavailable — no compliant $0 provider enabled yet</li>
            <li className="rounded-xl border border-border p-3">Events and service areas: awaiting database migration</li>
          </ul>
          <p className="text-xs text-muted-foreground">Map data © OpenStreetMap contributors where shown. Location does not verify a campaign.</p>
        </div>
      )}

      {tab === "updates" && (
        <div role="tabpanel" id="workspace-panel-updates" aria-labelledby="workspace-tab-updates" className="space-y-4">
          <h2 className="text-xl font-semibold">Campaign updates</h2>
          <p className="text-sm text-muted-foreground">
            Publish a transmission here and it appears on your public campaign
            page. You can also share it through IFund Social.
          </p>
          <CampaignUpdateComposer campaignId={id} />
          <Link to="/social" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground">
            Open the social composer
          </Link>
        </div>
      )}

      {tab === "goals" && (
        <div role="tabpanel" id="workspace-panel-goals" aria-labelledby="workspace-tab-goals" className="space-y-5">
          <label className="block font-semibold">Fundraising goal (USD)
            <input id="campaign-goal" inputMode="decimal" value={form.goal_amount} disabled={disabled}
              onChange={(e) => change("goal_amount", e.target.value)} className={fieldClass} />
          </label>
          <p className="text-sm text-muted-foreground">Set the goal in USD. It is required before publishing.</p>
        </div>
      )}

      {tab === "finance" && (
        <div role="tabpanel" id="workspace-panel-finance" aria-labelledby="workspace-tab-finance" className="space-y-4">
          <h2 className="text-xl font-semibold">Finance tasks</h2>
          <p className="text-sm text-muted-foreground">Finance tasks are not yet tracked for this campaign.</p>
          {financePhase === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading verified donation totals…</p>}
          {financePhase === "error" && <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 p-4 text-sm"><p>{financeError}</p><button type="button" onClick={loadFinanceTotals} className="min-h-11 rounded-xl border px-4 font-semibold">Retry</button></div>}
          {financePhase === "ready" && financeTotals && (
            <p className="rounded-xl border border-border p-4 text-sm">
              Verified totals: <span className="font-semibold">{money(financeTotals.raised_amount)} raised</span> of {money(financeTotals.goal_amount)} goal · {plural(financeTotals.donor_count, "donor")}.
              <span className="mt-1 block text-muted-foreground">Totals count provider-verified gifts only.</span>
            </p>
          )}
          {financePhase === "ready" && !financeTotals && (
            <p className="text-sm text-muted-foreground">Verified donation totals will appear here once this campaign is published.</p>
          )}
          <p>
            <Link to="/finances" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold">Open Finance</Link>
          </p>
        </div>
      )}

      {tab === "spending" && (
        <div role="tabpanel" id="workspace-panel-spending" aria-labelledby="workspace-tab-spending" className="space-y-4">
          <h2 className="text-xl font-semibold">Spending</h2>
          <p className="text-sm text-muted-foreground">Spending is not yet tracked for this campaign.</p>
          <p className="text-sm text-muted-foreground">No spending has been recorded for this campaign.</p>
          <p>
            <Link to="/finances" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold">Open Finance</Link>
          </p>
        </div>
      )}

      {tab === "tasks" && (
        <div role="tabpanel" id="workspace-panel-tasks" aria-labelledby="workspace-tab-tasks" className="space-y-4">
          <h2 className="text-xl font-semibold">Tasks</h2>
          <p className="text-sm text-muted-foreground">Tasks come from private Missions linked to this campaign.</p>
          {linkedPhase === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading tasks from your linked Missions…</p>}
          {linkedPhase === "error" && <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 p-4 text-sm"><p>{linkedError}</p><button type="button" onClick={loadLinkedMissions} className="min-h-11 rounded-xl border px-4 font-semibold">Retry</button></div>}
          {linkedPhase === "ready" && linkedTasks.length === 0 && (
            <p className="text-sm text-muted-foreground">No tasks from linked Missions yet. Link a Mission from <Link to="/missions" className="font-semibold text-primary underline">My Missions</Link>, or create one first.</p>
          )}
          {linkedPhase === "ready" && linkedTasks.length > 0 && (
            <ul className="space-y-2">
              {linkedTasks.map(({ mission, task }) => (
                <li key={task.id} className="flex items-start gap-3 rounded-xl border border-border p-3">
                  <button type="button" onClick={() => toggleLinkedTask(mission.id, task)} disabled={!!taskBusy}
                    aria-pressed={task.state === "done"} aria-label={`${task.state === "done" ? "Mark not done" : "Mark done"}: ${task.title}`}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-3 text-sm font-semibold disabled:opacity-50">
                    {task.state === "done" ? "Done ✓" : "Mark done"}
                  </button>
                  <span className={task.state === "done" ? "line-through text-muted-foreground" : ""}>
                    <span className="font-medium">{task.title}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">Private Mission: {mission.title || "Untitled Mission"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "growth" && (
        <div role="tabpanel" id="workspace-panel-growth" aria-labelledby="workspace-tab-growth" className="space-y-5">
          <div className="ifund-art-integrated"><HubbleArt surface="promotion" decorative><div className="ifund-art-overlay"><p className="text-sm font-semibold">Grow this mission</p><p className="mt-1 text-sm text-muted-foreground">Open Campaign Strategy for writing guidance, or Analytics for Command Center reporting.</p><div className="mt-3 flex flex-wrap gap-3"><Link to="/strategy" className="inline-flex min-h-12 items-center rounded-xl border border-border px-6 font-semibold">Open Campaign Strategy</Link><Link to="/analytics" className="inline-flex min-h-12 items-center rounded-xl border border-border px-6 font-semibold">Open Analytics</Link></div></div></HubbleArt></div>
          <AgentAdviceReview ownerId={user?.id || null} campaignId={id} currentStory={form.story} disabled={disabled} onBusyChange={setHandoffBusy} onApply={text => { change("story",text); setNotice(""); setError(""); }} />
        </div>
      )}

      {tab === "missions" && (
        <div role="tabpanel" id="workspace-panel-missions" aria-labelledby="workspace-tab-missions" className="space-y-5">
          <section aria-label="Private Missions" className="space-y-4 rounded-2xl border border-cyan-500/40 bg-cyan-500/5 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-xl font-semibold"><LockKeyhole size={20} aria-hidden="true" /> Missions</h2>
              <span className="rounded-full border border-cyan-500/50 bg-cyan-500/10 px-3 py-1 text-xs font-semibold">Private</span>
            </div>
            <p className="text-sm text-muted-foreground">
              Missions are private goals, separate from this public campaign. A Mission never publishes a fundraiser on its own.
            </p>
            {linkedPhase === "loading" && <p role="status" className="text-sm text-muted-foreground">Loading your linked Missions…</p>}
            {linkedPhase === "error" && <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 p-4 text-sm"><p>{linkedError}</p><button type="button" onClick={loadLinkedMissions} className="min-h-11 rounded-xl border px-4 font-semibold">Retry</button></div>}
            {linkedPhase === "ready" && linkedMissions.length === 0 && (
              <p className="text-sm text-muted-foreground">No private Missions are linked to this campaign yet.</p>
            )}
            {linkedPhase === "ready" && linkedMissions.length > 0 && (
              <ul className="space-y-2">
                {linkedMissions.map(({ mission }) => (
                  <li key={mission.id}>
                    <Link to={`/missions/${encodeURIComponent(mission.id)}`} className="block rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-primary underline-offset-2 hover:underline">
                      {mission.title || "Untitled Mission"} <span className="text-muted-foreground">· Private · Open Mission workspace</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              <Link to="/missions" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border bg-card px-6 font-semibold">Open My Missions</Link>
              <Link to="/what-if" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground">Create a new Mission</Link>
            </div>
          </section>
          {linkedPhase === "ready" && allMissions.length > 0 && (
            <section aria-label="All my Missions" className="space-y-3">
              <h3 className="text-lg font-semibold">All my Missions</h3>
              <ul className="space-y-2">
                {allMissions.map((mission) => (
                  <li key={mission.id}>
                    <Link to={`/missions/${encodeURIComponent(mission.id)}`} className="block rounded-xl border border-border px-4 py-3 text-sm">
                      <span className="font-semibold">{mission.title || "Untitled Mission"}</span>
                      <span className="ml-2 text-xs text-muted-foreground">Private · {String(mission.status || "").replaceAll("_", " ")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {error && <p role="alert" className="rounded-xl border border-destructive/40 p-4 text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900">{notice}</p>}

      <div className="flex flex-wrap gap-3">
        {EDITABLE_TABS.includes(tab) && (
          <button type="button" onClick={editCurrentTab} disabled={disabled}
            aria-label="Edit this section"
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold disabled:opacity-50">
            Edit
          </button>
        )}
        <button type="submit" disabled={disabled}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-primary-foreground disabled:opacity-50">
          <Save className="h-4 w-4" aria-hidden="true" /> {busy ? "Saving…" : "Save changes"}
        </button>
        {status !== "active" ? (
          <button type="button" onClick={() => save("active")} disabled={disabled || !readiness.ready}
            title={readiness.ready ? "Publish to Discover" : readiness.missing[0]}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold disabled:opacity-50">
            <PlayCircle className="h-4 w-4" aria-hidden="true" /> Publish
          </button>
        ) : (
          <>
            <button type="button" onClick={toggleStatus} disabled={disabled}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold disabled:opacity-50">
              <PauseCircle className="h-4 w-4" aria-hidden="true" /> Pause
            </button>
            <Link to={`/campaign/${id}`} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-border px-6 font-semibold">
              View public page
            </Link>
          </>
        )}
      </div>
    </form>

    <p className="text-sm text-muted-foreground">
      Published campaigns cannot be deleted here. Pause it to hide it from Discover, or <Link to="/help" className="underline">get help</Link>.
    </p>
  </main>;
}
