import AgentAdviceReview from "@/components/agents/AgentAdviceReview";
import CampaignTemplatePreview from "@/components/campaigns/CampaignTemplatePreview";
import { GROCERY_LIST_MAX, categoryDesign, isTemplateCategory, isTemplateStyle, pruneTemplateParams, resolveDesignChoice, templateCategory, templateParams, templateStyle, validateTemplateParams, validateTemplateStyle } from "@/lib/campaignTemplates";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { authClient } from "@/api/auth";
import { uploadCampaignCover, validateCoverFile } from "@/api/campaignMedia";
import { makeDraftRequest, requestCampaignDraft, requestFieldAdjust } from "@/api/campaignDraft";
import FieldAiControls from "@/components/campaigns/FieldAiControls";
import { nonprofitDescriptor } from "@/lib/storyFieldAdjust.mjs";
import { isOutlineResult, writingDisclosure } from "@/lib/writingAssistance.mjs";
import { loadCampaignSetup, saveCampaignSetup, campaignSetupPayload } from "@/api/campaignSetup";
import { WIZARD_STEPS, emptyWizard, restoreWizard, rememberWizard, forgetWizard, importGuestWizard, withStoryVersion } from "@/lib/campaignWizard";
import AgentFeatureLauncher from "@/components/agents/AgentFeatureLauncher";
import { rememberPendingCampaignSetup, pendingCampaignSetup, clearPendingCampaignSetup } from "@/lib/campaignCreationRecovery.mjs";
import { createOwnerSessionGuard } from "@/lib/ownerSessionGuard";
import { createCampaignWritingRequests } from "@/lib/campaignWritingRequests";
import { CAMPAIGN_WRITING_PATHS, guidedCampaignDetails } from "@/lib/campaignWritingPaths";
import { loadOwnerCampaign, saveOwnerCampaign, isCampaignConflict } from "@/api/ownerCampaigns";
import { createDraftAutosaver, draftAutosaveSnapshot } from "@/lib/campaignDraftAutosave";
import { CAMPAIGN_CATEGORIES, TITLE_MAX, SUMMARY_MAX, STORY_MAX, COVER_URL_MAX, coverImageUrl, coverIsAI, validateCampaignForm, publishReadiness } from "@/lib/campaignLifecycle";
import { categoryLabels } from "@/components/campaigns/CampaignCard";
import MemberAccess from "@/components/auth/MemberAccess";
import { useAuthSession } from "@/hooks/useAuthSession";
import { restoreBrowserCampaign, restoreWritingBrief, emptyWritingBrief, rememberBrowserCampaign, forgetBrowserCampaign, hasUnclaimedGuestCampaign, importGuestCampaign } from "@/lib/browserCampaignDraft";
import WritingDraftReview from "@/components/campaigns/WritingDraftReview";
import CampaignVoiceInput from "@/components/campaigns/CampaignVoiceInput";
import CampaignVoiceGuide from "@/components/campaigns/CampaignVoiceGuide";
import CampaignImageChoices from "@/components/campaigns/CampaignImageChoices";
import PremiumOpportunity from "@/components/subscriptions/PremiumOpportunity";
import TrialCreationBalance from "@/components/subscriptions/TrialCreationBalance";
import { SUPPORT_TYPES_MAX, firstSupportType, groupedSupportNeeds, normalizeSupportTypes } from "@/lib/supportNeeds.mjs";
import { Target, BookOpen, Rocket } from "lucide-react";
import { CampaignLaunchProgress } from "@/components/campaigns/CampaignLaunchSuccess";

import CampaignLocationFields from "@/components/atlas/CampaignLocationFields";
import ExternalCampaignHandoff from "@/components/campaigns/ExternalCampaignHandoff";
import CampaignDocuments from "@/components/campaigns/CampaignDocuments";
import { usePublicCampaignFundraising } from "@/lib/useFundraisingMode";
import { linkCampaignToMission, loadMission } from "@/api/missions";

export default function CreateCampaign() {
  const [params] = useSearchParams();
  const draftId = params.get("draft");
  if (!draftId && params.get("manual") !== "1" && !params.has("mission") && !params.has("agentAdvice"))
    return <Navigate to="/what-if" replace />;
  return <NewCampaign draftId={draftId} />;
}

function NewCampaign({ draftId = null }) {
  const session = useAuthSession();
  if (session.status === "loading") return <main className="mx-auto max-w-3xl px-4 py-8"><h1 role="status" className="font-display text-3xl font-bold">Opening your campaign editor…</h1></main>;
  // Anonymous Supabase sessions are guests, not durable draft owners.
  // Keep their browser draft eligible for handoff after email verification.
  const ownerId = session.user?.is_anonymous === true || !session.user?.email_confirmed_at ? null : (session.user?.id || null);
  // Reset all unsaved form and assistant state on account changes, preserving
  // only the explicit guest-to-first-owner handoff in scoped browser storage.
  const composer=<CampaignComposer key={(draftId || "new") + ":" + (ownerId || "guest")} ownerId={ownerId} memberAccess={Boolean(draftId)} />;
  // Confirmed members can accept the current agreement before their first save.
  // Creation requires an account (owner decision 2026-12-01): guests are
  // sent to the login screen by MemberAccess, with returnTo bringing them
  // back to this composer after sign-in.
  return <MemberAccess><CampaignEntry key={(ownerId||"guest")+":"+(draftId||"new")} ownerId={ownerId} draftId={draftId}>{composer}</CampaignEntry></MemberAccess>;
}

function CampaignEntry({ownerId,draftId,children}){
  const [recovery]=useState(()=>{try{return ownerId&&!draftId?pendingCampaignSetup(sessionStorage,ownerId):null;}catch{return null;}});
  return recovery?<Navigate to={"/create?draft="+encodeURIComponent(recovery.campaignId)} replace />:children;
}

function CampaignComposer({ memberAccess = false, ownerId = null }) {
  const donationsEnabled = usePublicCampaignFundraising();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const draftId = params.get("draft");
  // A homepage prompt is transient input for this exact editor, never a
  // separate Mission, payment authorization or permission to publish.
  const transferredPrompt = !draftId && location.state?.source === "home-what-if" &&
    typeof location.state.prompt === "string" && location.state.prompt.trim().length <= 1500
      ? location.state.prompt.trim() : "";
  const [landingPrompt] = useState(() => {
    if (!transferredPrompt) return "";
    try {
      const existing=restoreBrowserCampaign(sessionStorage,ownerId);
      const brief=restoreWritingBrief(sessionStorage,ownerId);
      // Never mix a newly submitted idea into an existing guest or owner draft.
      if(existing.title||existing.summary||existing.story||
        brief.details||brief.beneficiary||brief.need) return "";
    } catch { return ""; }
    return transferredPrompt;
  });
  const missionSourceId = params.get("mission");
  const validMissionSourceId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(missionSourceId || "");
  const campaignId = useRef(draftId || null);
  const saveLock = useRef(false);
  const wizardSaveStep=useRef(null);
  const headingRef=useRef(null);
  const fieldToFocus=useRef(null);
  const storyEditStarted=useRef(false);
  const [wizard,setWizard]=useState(()=>{try{return restoreWizard(sessionStorage,ownerId,draftId);}catch{return emptyWizard();}});
  const [wizardError,setWizardError]=useState("");
  const [progressNotice,setProgressNotice]=useState("");
  const step=wizard.draft_step;
  useEffect(()=>{
    if(fieldToFocus.current){
      const target=document.getElementById(fieldToFocus.current);fieldToFocus.current=null;
      target?.scrollIntoView({behavior:"smooth",block:"center"});target?.focus({preventScroll:true});
    }else headingRef.current?.focus();
  },[step]);
  function focusCampaignField(field){
    const target=field==="title"?"campaign-title":field==="summary"?"campaign-summary":field==="goal_amount"?"campaign-goal":field==="category"?"campaign-category":field==="cover_image_url"?"campaign-cover-url":"campaign-story";
    fieldToFocus.current=target;
    setWizard(previous=>({...previous,draft_step:["title","goal_amount","category","cover_image_url"].includes(field)?0:1}));
  }
  // Explicit edits, not mount/effect replays, authorize clearing restored text.
  const userEditedDraft = useRef(false);
  const coverUploadLock = useRef(false);
  const writingLock = useRef(false);
  const writingRequests = useRef(new Map());
  const writingRevision = useRef(createCampaignWritingRequests());
  const storySectionsRef = useRef([]);
  const alive = useRef(true);
  // Server autosave for an existing draft (see lib/campaignDraftAutosave):
  // once the draft lives on the account, a typed edit such as the goal
  // must reach the server without waiting for another explicit Save —
  // leaving the page used to drop it silently and My Campaigns kept
  // showing the stale value. saveRef always points at the latest save()
  // so the timer never writes a stale form.
  const saveRef = useRef(null);
  const draftAutosaver = useRef(null);
  if (draftAutosaver.current === null) {
    draftAutosaver.current = createDraftAutosaver({
      delayMs: 1500,
      onSave: () => saveRef.current?.("draft", undefined, { autosave: true }),
    });
  }
  // Latest autosave snapshot + guards, refreshed after every render so the
  // unmount flush below reads current values instead of mount-time ones.
  const flushStateRef = useRef(null);
  useEffect(() => { alive.current = true; return () => {
    // Flush a dirty server draft before the editor goes away: navigating
    // to My Campaigns right after typing a goal used to discard the edit.
    // The save starts synchronously here (no timer), and its writes
    // complete before save() reports, so the row is current on arrival.
    const flushState = flushStateRef.current;
    if (flushState) draftAutosaver.current?.flush(flushState.snapshot, flushState.canSave);
    alive.current = false; writingRevision.current.invalidate(); writingLock.current = false; }; }, []);
  const ownerScope=useRef(null);
  useEffect(()=>{
    if(!ownerId)return;
    const scope=createOwnerSessionGuard(authClient().auth,ownerId,()=>{
      alive.current=false;writingRevision.current.invalidate();
      setError("Your account changed. Reload the campaign editor before continuing.");
    });
    ownerScope.current=scope;
    return()=>{scope.dispose();if(ownerScope.current===scope)ownerScope.current=null;};
  },[ownerId]);
  const [loadedDraftId, setLoadedDraftId] = useState(null);
  const [loadingDraft, setLoadingDraft] = useState(Boolean(draftId));
  const [draftLoadError, setDraftLoadError] = useState("");
  useEffect(() => {
    if (!draftId) { setLoadingDraft(false); setDraftLoadError(""); return; }
    setLoadingDraft(true); setDraftLoadError("");
    let active = true;
    (async () => {
      try {
        const data = await loadOwnerCampaign(authClient(), draftId, ownerScope.current);
        if (data.status !== "draft") {
          try{if(ownerId&&pendingCampaignSetup(sessionStorage,ownerId,draftId))clearPendingCampaignSetup(sessionStorage,ownerId,draftId);}catch{/* Keep private recovery untouched if storage cannot be checked. */}
          throw new Error("This campaign is no longer a draft. Open My campaigns to view its current status.");
        }
        const setup=await loadCampaignSetup(authClient(),draftId,ownerScope.current);
        if (active && alive.current) {
          invalidateWriting();
          let recovery=null;try{recovery=pendingCampaignSetup(sessionStorage,ownerId,draftId);}catch{/* Account saves remain available without device storage. */}
          const restoredSetup=recovery?.setup||(setup?campaignSetupPayload({...setup,writing_brief:{...setup.ai_profile?.writing_brief,wizard_version:setup.ai_profile?.writing_brief?.wizard_version===2?2:1}},setup.draft_step):emptyWizard());
          if(recovery)setProgressNotice("Your campaign is saved. Save private draft to confirm the recovered changes.");
          setWizard(restoredSetup);
          const brief=restoredSetup.ai_profile.writing_brief;
          setWritingPath(CAMPAIGN_WRITING_PATHS.some(path=>path.id===brief.writingPath)?brief.writingPath:"write");
          setDraftDetails(brief.details);setDraftBeneficiary(brief.beneficiary);setDraftNeed(brief.need);
          // The private brief owns in-progress choices; the campaign row is
          // the fallback for drafts whose brief predates them.
          const loadedSupport=normalizeSupportTypes(brief.support_types ?? brief.support_type ?? data.support_types);
          const loadedParams=validateTemplateParams(brief.template_params && Object.keys(brief.template_params).length ? brief.template_params : data.template_params);
          const restoredStyle=validateTemplateStyle(brief.template_style) || validateTemplateStyle(data.template_style);
          setSupportTypes(loadedSupport);
          setTemplateParamsValue(loadedParams);
          if(restoredStyle)setPreviewStyle(restoredStyle);
          const sections=splitStory(data.story || "");
          storySectionsRef.current=sections;setStorySections(sections);
          const loadedForm={ title:data.title||"", summary:data.summary||"", story:data.story||"", category:data.category||"community", goal_amount:Number(data.goal_amount)>0 ? String(data.goal_amount) : "", cover_image_url:coverImageUrl(data.cover_image_url||""), cover_image_is_ai:restoredSetup.cover_image_is_ai===true||coverIsAI(data.cover_image_url), map_opt_in:data.map_opt_in===true, public_location_label:data.public_location_label||"", map_latitude:data.map_latitude===null ? "" : String(data.map_latitude), map_longitude:data.map_longitude===null ? "" : String(data.map_longitude) };
          setForm(loadedForm);
          // The loaded row is the confirmed server state: the autosaver
          // must not rewrite it back as if the owner had just edited it.
          // When the brief carries no look, the preview keeps the style
          // this editor opened with (the mount-time previewStyle).
          draftAutosaver.current?.setSaved(draftAutosaveSnapshot({ ...loadedForm, support_types: loadedSupport, template_style: restoredStyle || previewStyle, template_params: loadedParams }));
          setLoadedDraftId(draftId);
          setSaved(data.id);
          setSavedStatus("draft");
        }
      } catch (err) { if (active) setDraftLoadError(err?.message || "Unable to load draft."); }
      finally { if (active) setLoadingDraft(false); }
    })();
    return () => { active = false; };
  }, [draftId,navigate]);
  const [form, setForm] = useState(() => {
    try {
      if (!draftId) {
        const restored = restoreBrowserCampaign(sessionStorage, ownerId);
        if (!landingPrompt || restored.title || restored.summary || restored.story) return restored;
        // Fill only untouched fields; keep cover, location and donor inputs as-is.
        return {...restored,
          title:landingPrompt.split(/[.!?\n]/u)[0].trim().slice(0, TITLE_MAX),
          summary:landingPrompt.slice(0, SUMMARY_MAX)};
      }
    } catch { /* session storage unavailable */ }
    return { title: "", summary: "", story: "", category: "community", goal_amount: "", cover_image_url: "", cover_image_is_ai: false, map_opt_in: false, public_location_label: "", map_latitude: "", map_longitude: "" };
  });
  // A template link chooses a starting category and layout preview for a new
  // campaign only. It never overwrites restored or typed content, and nothing
  // is persisted beyond the normal campaign fields.
  const [previewViewport, setPreviewViewport] = useState("desktop");
  const templateParam = params.get("template");
  const [previewStyle, setPreviewStyle] = useState(() => {
    // An unsaved draft's chosen look lives in the wizard brief; prefer it
    // over the URL/category default so a reload keeps the owner's pick.
    const briefStyle = validateTemplateStyle(wizard.ai_profile?.writing_brief?.template_style);
    if (briefStyle) return briefStyle;
    return templateStyle(isTemplateStyle(templateParam) ? templateParam : templateCategory(params.get("category")).style).id;
  });
  useEffect(() => {
    const requestedCategory = params.get("category");
    if (draftId || !isTemplateCategory(requestedCategory) || userEditedDraft.current) return;
    setForm(previous => (previous.title || previous.summary || previous.story)
      ? previous
      : { ...previous, category: requestedCategory });
  }, [draftId, params]);
  // Pre-fill only an empty new draft, and only with the current owner's private Mission.
  // User-entered or restored campaign content is never overwritten by a Mission.
  useEffect(() => {
    if (!validMissionSourceId || draftId || !ownerId || campaignId.current) return;
    let active=true;
    loadMission(authClient(),missionSourceId).then(m=>{
      if(!active || userEditedDraft.current)return;
      setForm(previous=>(previous.title||previous.summary||previous.story)
        ? previous
        : {...previous,title:m.title.slice(0,150),
            summary:(m.summary||m.original_prompt).slice(0,600)});
    }).catch(()=>{/* No foreign or inaccessible Mission data is applied. */});
    return ()=>{active=false;};
  },[validMissionSourceId,missionSourceId,draftId,ownerId]);
  const [busy, setBusy] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverUploadMessage, setCoverUploadMessage] = useState("");
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [savedStatus, setSavedStatus] = useState("draft");
  const [browserSaved, setBrowserSaved] = useState(false);
  const [guestCopyRetained,setGuestCopyRetained] = useState(false);
  const [guestDecisionPending, setGuestDecisionPending] = useState(() => {
    if (!ownerId || draftId) return false;
    try { return hasUnclaimedGuestCampaign(sessionStorage); } catch { return true; } // Fail closed when guest ownership cannot be checked.
  });
  // Defense in depth: the parent keys this editor by verified owner, but an
  // unexpected no-remount identity transition must still fail closed before
  // any browser write or AI request can run for the new account.
  const initialOwnerId = useRef(ownerId);
  const ownerTransitionPending = initialOwnerId.current !== ownerId;
  useEffect(() => {
    if (!ownerTransitionPending) return;
    invalidateWriting(true);
    setGuestDecisionPending(true);
    setGuestImportMessage("Your account changed. Reload before importing or saving a browser draft.");
  }, [ownerId, ownerTransitionPending]);
  const privacyDecisionPending = guestDecisionPending || ownerTransitionPending;
  const [guestImportMessage, setGuestImportMessage] = useState("");
  const [autosaveError, setAutosaveError] = useState("");
  // A failed initial storage read must never be mistaken for an empty draft.
  // Require a successful read before any browser autosave or guest save.
  const [storageReadable, setStorageReadable] = useState(() => {
    try {
      sessionStorage.getItem("ifund-guest-campaign-v1:owner:" + encodeURIComponent(ownerId || ""));
      sessionStorage.getItem("ifund-guest-campaign-v1:guest");
      sessionStorage.getItem("ifund-guest-campaign-v1");
      return true;
    } catch { return false; }
  });
  function retryStorageRead() {
    try {
      sessionStorage.getItem("ifund-guest-campaign-v1:owner:" + encodeURIComponent(ownerId || ""));
      sessionStorage.getItem("ifund-guest-campaign-v1:guest");
      sessionStorage.getItem("ifund-guest-campaign-v1");
      // Reload so draft hydration reruns before autosave can resume.
      window.location.reload();
    } catch {
      setStorageReadable(false);
      setAutosaveError("Browser draft storage is still unavailable. Copy your work before leaving.");
    }
  }
  const [restoredBrief] = useState(() => {
    try {
      const restored=draftId ? emptyWritingBrief() : restoreWritingBrief(sessionStorage, ownerId);
      if(!landingPrompt || restored.details || restored.beneficiary || restored.need)return restored;
      return {...restored,details:landingPrompt};
    } catch { return landingPrompt ? {...emptyWritingBrief(),details:landingPrompt} : emptyWritingBrief(); }
  });
  const [writingPath, setWritingPath] = useState(restoredBrief.writingPath);
  const [draftDetails, setDraftDetails] = useState(restoredBrief.details);
  const [draftBeneficiary, setDraftBeneficiary] = useState(restoredBrief.beneficiary);
  const [draftNeed, setDraftNeed] = useState(restoredBrief.need);
  useEffect(()=>{
    // The first sentence in a user's own words is sufficient to start a draft.
    // Only seed EMPTY story/summary fields; never overwrite manually edited text.
    if(step!==1||!draftDetails.trim()||loadingDraft||draftLoadError)return;
    setForm(previous=>previous.story.trim()?previous:{
      ...previous,
      story:draftDetails.trim(),
      summary:previous.summary||draftDetails.trim().slice(0,SUMMARY_MAX)
    });
  },[step,draftDetails,loadingDraft,draftLoadError]);

  // Up to three kinds of support (checkbox group, "Not sure yet" exclusive),
  // the per-category template parameters, and the chosen template look.
  // These live in the private writing brief until save, when the validated
  // copies travel onto the campaign record itself (see wizardSnapshot and
  // save). The legacy single value is the first selection, for the voice
  // guide and other single-select consumers.
  const [supportTypes,setSupportTypes] = useState(()=>normalizeSupportTypes(wizard.ai_profile?.writing_brief?.support_types ?? wizard.ai_profile?.writing_brief?.support_type));
  const supportType = firstSupportType(supportTypes);
  const [templateParamsValue,setTemplateParamsValue] = useState(()=>{
    const seeded=validateTemplateParams(wizard.ai_profile?.writing_brief?.template_params);
    // A gallery link may carry the category's one design choice.
    const requested=params.get("design_choice");
    if(requested && !draftId){
      const requestedCategory=isTemplateCategory(params.get("category"))?params.get("category"):"community";
      const choice=categoryDesign(requestedCategory).choice;
      if(choice.options.some(option=>option.id===requested)){
        if(choice.paramKey)seeded[choice.paramKey]=requested;
        else seeded.design_choice={...(seeded.design_choice||{}),[choice.id]:requested};
      }
    }
    // A template link that picks a hero style for a category whose hero
    // choice is a style (the "other" category: cosmic/clean) also records
    // the matching design choice, so the choice control agrees with the
    // preview instead of defaulting to the first option.
    if(!draftId && isTemplateStyle(templateParam)){
      const linkCategory=isTemplateCategory(params.get("category"))?params.get("category"):"community";
      const heroChoice=categoryDesign(linkCategory).choice;
      if(heroChoice.effect==="hero" && heroChoice.options.some(option=>option.id===templateParam)){
        seeded.design_choice={...(seeded.design_choice||{}),[heroChoice.id]:templateParam};
      }
    }
    return seeded;
  });
  function changeTemplateParam(fieldId,value){
    userEditedDraft.current=true;setSaved("");setBrowserSaved(false);
    setTemplateParamsValue(previous=>{
      const next={...previous};
      if(value===undefined||value==="")delete next[fieldId]; else next[fieldId]=value;
      return next;
    });
  }
  function changeTemplateListParam(fieldId,index,value){
    const current=Array.isArray(templateParamsValue[fieldId])?[...templateParamsValue[fieldId]]:[];
    while(current.length<index)current.push("");
    current[index]=value;
    changeTemplateParam(fieldId,current);
  }
  function changeDesignChoice(optionId){
    const choice=categoryDesign(form.category).choice;
    if(choice.paramKey)changeTemplateParam(choice.paramKey,optionId);
    else changeTemplateParam("design_choice",{...(templateParamsValue.design_choice||{}),[choice.id]:optionId});
    // A hero choice IS a template style (the "other" category offers cosmic
    // vs clean): choosing it changes the rendered look, not just a stored
    // parameter, so the preview and the saved style follow it too. Other
    // hero options (photo/banner) are not styles and are honoured by the
    // preview's hero rendering instead.
    if(choice.effect==="hero" && isTemplateStyle(optionId))setPreviewStyle(optionId);
  }
  function toggleSupportType(id){
    userEditedDraft.current=true;setSaved("");setBrowserSaved(false);
    setSupportTypes(previous=>{
      if(id==="unspecified")return previous.includes("unspecified")?[]:["unspecified"];
      const without=previous.filter(item=>item!=="unspecified"&&item!==id);
      if(previous.includes(id))return without;
      if(without.length>=SUPPORT_TYPES_MAX)return previous;
      return [...without,id];
    });
  }
  const [suggestions, setSuggestions] = useState(null);
  // Direction for the next AI version only ("shorter", "more urgent",
  // "emphasize the deadline"). Per-generation: never saved into the wizard
  // profile and never written into the campaign itself.
  const [draftAdjustment, setDraftAdjustment] = useState("");
  // Named nonprofit this campaign fundraises for, and whether the
  // organizer has documentation of association or permission from it.
  // Per-generation context only (like draftAdjustment): never saved into
  // the wizard profile or the campaign. When a name is entered without
  // documentation, AI writing uses a generic descriptor instead of the
  // name (owner decision 2026-11-28).
  const [nonprofitName, setNonprofitName] = useState("");
  const [nonprofitPermission, setNonprofitPermission] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [writingQueued, setWritingQueued] = useState(false);
  const [storySections, setStorySections] = useState(() => {
    const sections=splitStory(form.story);storySectionsRef.current=sections;return sections;
  });
  const [sectionProposals, setSectionProposals] = useState({});
  const [regeneratingSection, setRegeneratingSection] = useState(-1);
  const [sectionError, setSectionError] = useState("");
  function splitStory(story) {
    return String(story || "").split(/\n\s*\n/).map(part => part.trim()).filter(Boolean);
  }
  function invalidateWriting(clearIdeas = false) {
    writingRevision.current.invalidate();writingLock.current=false;
    setSuggesting(false);setRegeneratingSection(-1);setSectionProposals({});
    setSuggestionError("");setSectionError("");setWritingQueued(false);
    if(clearIdeas)setSuggestions(null);
  }
  function editSection(index, value) {
    const sections=storySectionsRef.current.map((part,i)=>i===index?value:part);
    // Preserve raw textarea input: splitting/trimming here would eat spaces
    // while typing and remove emptied sections, shifting all later indices.
    invalidateWriting();
    storySectionsRef.current=sections;setStorySections(sections);
    userEditedDraft.current=true;setSaved("");setBrowserSaved(false);
    if(!storyEditStarted.current){setWizard(previous=>withStoryVersion(previous,form.story));storyEditStarted.current=true;}
    setForm(previous=>({...previous,story:sections.join("\n\n")}));
  }
  async function writingSuggestion(input, fresh = false) {
    // The version direction rides the existing writing-preferences contract
    // as its adjustment key; it is stripped from the top-level input so the
    // draft request itself keeps its established shape.
    const adjustment = typeof input.adjustment === "string" ? input.adjustment.trim().slice(0, 300) : "";
    const { adjustment: _direction, ...content } = input;
    input={...content,writing_preferences:{tone:wizard.ai_profile?.tone||"",never_change:wizard.ai_profile?.never_change||"",...(adjustment?{adjustment}:{})}};
    const linkedCampaignId = ownerId ? (draftId || saved || campaignId.current || null) : null;
    const key = JSON.stringify({ ...makeDraftRequest(input), writing_preferences:input.writing_preferences, section: input.section || null, campaign_id: linkedCampaignId });
    // A deliberate re-produce retires the retained request reference, so the
    // server performs — and the allowance charges — a brand-new generation.
    // A plain retry keeps the reference, so a response lost after the server
    // finished still resumes the same request instead of charging twice.
    if (fresh) writingRequests.current.delete(key);
    let id = writingRequests.current.get(key);
    if (!id) {
      if (writingRequests.current.size >= 32) writingRequests.current.delete(writingRequests.current.keys().next().value);
      id = crypto.randomUUID(); writingRequests.current.set(key, id);
    }
    try {
      const result = await requestCampaignDraft(authClient(), { ...input, campaign_id: linkedCampaignId }, { requestId: id });
      writingRequests.current.delete(key);
      // Whole-draft/section validation keeps `assistance`, not
      // `ai_inference`: only a real AI result counts as an AI creation;
      // the free outline (assistance "outline") must not.
      if(result?.assistance==="assisted")window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      return result;
    } catch (error) {
      if (error?.code === "new_request_required") writingRequests.current.delete(key);
      if (error?.code === "queued") window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      throw error;
    }
  }
  async function regenerateSection(index, fresh = false) {
    if (privacyDecisionPending || writingLock.current || regeneratingSection !== -1 || suggesting || busy) return;
    const request=writingRevision.current.begin();
    if(!request)return;
    writingLock.current = true;
    setRegeneratingSection(index);
    setSectionError("");
    try {
      const original = storySectionsRef.current[index];
      const result = await writingSuggestion({
        details: ("Rewrite only this section of a campaign story, preserving all supplied facts. Original section: " + original + ". Campaign context: " + draftDetails).slice(0, 1500),
        beneficiary: draftBeneficiary,
        need: draftNeed,
        cause: form.category,
        goal: form.goal_amount,
        section: original,
      }, fresh);
      if (!alive.current || !writingRevision.current.current(request)) return;
      const proposed = result.story.trim();
      if (!proposed) throw new Error("No replacement section returned.");
      setSectionProposals(previous => ({ ...previous, [index]: proposed }));
    } catch (err) {
      if (alive.current && writingRevision.current.current(request)) { setSectionError(err?.message || "Unable to regenerate section."); setWritingQueued(err?.code === "queued"); }
    } finally {
      if(writingRevision.current.finish(request)){
        writingLock.current = false;
        if (alive.current) setRegeneratingSection(-1);
      }
    }
  }

  // Per-field generate/adjust for one field (title, short description or
  // story) through the same campaign-preview gateway as the whole-draft
  // button — same campaign context, same content rules, same nonprofit
  // descriptor rule, same trial allowance. Every action is a deliberate
  // fresh generation (a new request reference, charged as a new creation),
  // matching the whole-draft re-produce semantics. The result is returned
  // to FieldAiControls as a proposal; nothing is applied until the owner
  // chooses "Use this version".
  async function adjustField(field, action, currentText) {
    if (privacyDecisionPending || writingLock.current || busy || suggesting || regeneratingSection !== -1)
      throw new Error("Another writing request is running. Wait for it to finish, then try again.");
    const request = writingRevision.current.begin();
    if (!request) throw new Error("Another writing request is running. Wait for it to finish, then try again.");
    writingLock.current = true;
    try {
      const linkedCampaignId = ownerId ? (draftId || saved || campaignId.current || null) : null;
      const name = nonprofitName.trim();
      const nonprofit = name
        ? {
            name,
            permissionDocumented: nonprofitPermission,
            descriptor: nonprofitDescriptor(name, form.category, wizard.location),
          }
        : null;
      const key = JSON.stringify({
        field, adjust: action, current: currentText || "",
        details: guidedCampaignDetails(writingPath, draftDetails),
        nonprofit,
      });
      writingRequests.current.delete(key);
      const id = crypto.randomUUID();
      writingRequests.current.set(key, id);
      const result = await requestFieldAdjust(authClient(), {
        details: guidedCampaignDetails(writingPath, draftDetails),
        beneficiary: draftBeneficiary,
        need: draftNeed,
        cause: form.category,
        goal: form.goal_amount,
        field,
        adjust: action,
        currentText: currentText || "",
        writing_preferences: {
          tone: wizard.ai_profile?.tone || "",
          never_change: wizard.ai_profile?.never_change || "",
        },
        campaign_id: linkedCampaignId,
        nonprofit,
      }, { requestId: id });
      writingRequests.current.delete(key);
      if (result?.ai_inference === true) window.dispatchEvent(new Event("ifund-ai-creation-completed"));
      return result;
    } finally {
      if (writingRevision.current.finish(request)) writingLock.current = false;
    }
  }

  async function suggestDraft(fresh = false) {
    if (privacyDecisionPending || writingLock.current || busy || suggesting || loadingDraft || draftLoadError) return;
    const request=writingRevision.current.begin();
    if(!request)return;
    writingLock.current = true;
    setSuggesting(true); setSuggestionError(""); setWritingQueued(false);
    try {
      const result = await writingSuggestion({
        details: guidedCampaignDetails(writingPath, draftDetails),
        beneficiary: draftBeneficiary,
        need: draftNeed,
        cause: form.category,
        goal: form.goal_amount,
        adjustment: draftAdjustment,
      }, fresh);
      if (!alive.current || !writingRevision.current.current(request)) return;
      setSuggestions(result);
      // The suggestion is a proposal for review only. The story sections
      // stay derived from the member's current story text: replacing them
      // with the suggestion's sections here would make a later section
      // edit silently overwrite the member's story with unapplied text.
      setSectionProposals({});
    } catch (error) {
      if (alive.current && writingRevision.current.current(request)) { setSuggestionError(error?.message || "Could not prepare your draft."); setWritingQueued(error?.code === "queued"); }
    } finally {
      if(writingRevision.current.finish(request)){
        writingLock.current = false;
        if (alive.current) setSuggesting(false);
      }
    }
  }
  useEffect(() => {
    // A confirmed account save owns the current form until the user edits it.
    // Autosaving that same form again would recreate a browser copy immediately
    // after cleanup, or erase the retained-copy privacy warning on failure.
    if (!storageReadable || privacyDecisionPending || draftId || (saved && campaignId.current === saved)) return;
    try {
      // The browser draft carries the same support/template/style choices
      // as the server save — the raw form alone has none of them, so a
      // support-only or look-only session would otherwise leave no trace.
      const stored = rememberBrowserCampaign(sessionStorage, ownerId, { ...form, support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue }, { writingPath, details: draftDetails, beneficiary: draftBeneficiary, need: draftNeed }, { allowBlankOverwrite: userEditedDraft.current });
      setAutosaveError(stored ? "" : "Automatic draft saving failed. Copy your changes before leaving.");
    } catch { setAutosaveError("Browser storage is unavailable. Copy your changes before leaving."); }
  }, [form, draftId, saved, ownerId, writingPath, draftDetails, draftBeneficiary, draftNeed, privacyDecisionPending, storageReadable, supportTypes, templateParamsValue, previewStyle]);
  // Snapshot of what saving this form as a draft would write, for the
  // server autosaver's dirty check (see lib/campaignDraftAutosave).
  // NOTE: keep this memo HERE, between the browser-autosave effect
  // above and `disabled` below. The campaign-content-reproduce and
  // campaign-writing-staleness tests extract editSection /
  // writingSuggestion / regenerateSection / suggestDraft by source
  // slice and evaluate them without component scope, so any hook call
  // between editSection and the useEffect after suggestDraft breaks
  // those harnesses with a ReferenceError. This spot is outside every
  // sliced span and still precedes the autosave effects that use it.
  const draftSnapshot = useMemo(
    () => draftAutosaveSnapshot({ ...form, support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue }),
    [form, supportTypes, previewStyle, templateParamsValue],
  );
  const disabled = Boolean((!storageReadable&&!draftId) || privacyDecisionPending || busy || coverUploading || handoffBusy || loadingDraft || draftLoadError || (draftId && loadedDraftId !== draftId));
  const readiness = publishReadiness(form);
  // Keep the latest save() reachable from the autosaver timer, and the
  // latest snapshot + guards reachable from the unmount flush.
  useEffect(() => { saveRef.current = save; });
  const autosaveCanSave = Boolean(draftId && ownerId && loadedDraftId === draftId && !disabled && !busy && !privacyDecisionPending && !loadingDraft && !draftLoadError);
  useEffect(() => { flushStateRef.current = { snapshot: draftSnapshot, canSave: autosaveCanSave }; });
  // Server autosave for an existing draft: a changed goal (or any other
  // campaign field) reaches the account after a short quiet period, so
  // leaving the page can no longer silently drop it. Guests and new
  // drafts keep the browser-only autosave above; only a loaded server
  // draft is written back, and only while it differs from the last
  // confirmed save.
  useEffect(() => {
    const autosaver = draftAutosaver.current;
    if (!autosaver) return;
    autosaver.schedule(draftSnapshot, autosaveCanSave);
    return () => autosaver.cancel();
  }, [draftSnapshot, autosaveCanSave]);
  function decideGuestDraft(importIt) {
    if (ownerTransitionPending) return; // No consent can bridge two account identities without a remount.
    if (!importIt) {
      setGuestCopyRetained(false);
      setGuestImportMessage("Guest draft kept separately on this device.");
      setGuestDecisionPending(false);
      return;
    }
    try {
      const outcome = importGuestCampaign(sessionStorage, ownerId);
      if (outcome.status !== "imported" && outcome.status !== "imported_guest_retained") {
        setGuestImportMessage(outcome.status === "owner_exists"
          ? "This account already has a browser draft. It was not overwritten. Choose Keep separate."
          : "Import could not be completed (" + outcome.status.replaceAll("_", " ") + "). The guest draft was not intentionally deleted. Choose Keep separate.");
        return;
      }
      const restored=restoreBrowserCampaign(sessionStorage, ownerId);
      invalidateWriting(true);
      storySectionsRef.current=splitStory(restored.story);setStorySections(storySectionsRef.current);
      setForm(restored);
      const wizardTransferred=importGuestWizard(sessionStorage,ownerId);
      if(wizardTransferred){
        const transferredWizard=restoreWizard(sessionStorage,ownerId,null);
        setWizard(transferredWizard);
        // Restore the imported setup's support/template choices too — the
        // wizard autosave would otherwise re-save the stale (empty) editor
        // state over the just-imported brief.
        const transferredBrief=transferredWizard?.ai_profile?.writing_brief||{};
        setSupportTypes(normalizeSupportTypes(transferredBrief.support_types ?? transferredBrief.support_type));
        setTemplateParamsValue(validateTemplateParams(transferredBrief.template_params));
        const transferredStyle=validateTemplateStyle(transferredBrief.template_style);
        if(transferredStyle)setPreviewStyle(transferredStyle);
      }
      else setWizardError("The campaign draft was imported, but its separate setup progress could not be moved. The original guest setup was kept.");
      const brief = restoreWritingBrief(sessionStorage, ownerId);
      setWritingPath(brief.writingPath); setDraftDetails(brief.details);
      setDraftBeneficiary(brief.beneficiary); setDraftNeed(brief.need);
      setGuestCopyRetained(outcome.status === "imported_guest_retained");
      setGuestImportMessage(outcome.status === "imported_guest_retained" ? "Draft imported, but the guest copy could not be removed. Private info may still be on this device. Retry cleanup below, or avoid this shared device." : "Guest draft imported into this account.");
      setGuestDecisionPending(false);
    } catch {
      setGuestImportMessage("Browser storage failed. Guest draft was not intentionally deleted. Choose Keep separate.");
    }
  }
  function retryGuestCopyCleanup(){
    // Explicit retry, never an unattended deletion. Only a byte-identical
    // owner copy can authorize cleanup of its matching guest source.
    if (!ownerId || ownerTransitionPending || disabled) return;
    try {
      const outcome=importGuestCampaign(sessionStorage,ownerId);
      if(outcome.status==="imported"){
        setGuestCopyRetained(false);
        setGuestImportMessage("The duplicate guest draft was removed from this browser. Your account draft is unchanged.");
      } else {
        setGuestCopyRetained(true);
        setGuestImportMessage(outcome.status==="owner_exists"
          ? "The drafts changed since import. Neither was overwritten or removed. Review this device's browser drafts before clearing anything."
          : "Guest draft cleanup could not be verified ("+outcome.status.replaceAll("_"," ")+"). The guest copy may still be on this device.");
      }
    } catch {
      setGuestCopyRetained(true);
      setGuestImportMessage("Browser storage blocked the cleanup attempt. Your account draft was not changed.");
    }
  }
  function change(key, value) {
    if(key==="category"||key==="goal_amount")invalidateWriting(true);
    if(key==="story"){
      if(!storyEditStarted.current){setWizard(previous=>withStoryVersion(previous,form.story));storyEditStarted.current=true;}
      invalidateWriting();
      storySectionsRef.current=splitStory(value);setStorySections(storySectionsRef.current);
    }
    userEditedDraft.current = true; setSaved(""); setBrowserSaved(false); setForm(prev => ({ ...prev, [key]: value }));
  }
  function applyCampaignFields(fields) {
    if(typeof fields.story==="string")setWizard(previous=>withStoryVersion(previous,form.story));
    invalidateWriting();
    if(typeof fields.story==="string"){
      storySectionsRef.current=splitStory(fields.story);setStorySections(storySectionsRef.current);
    }
    userEditedDraft.current=true;setForm(previous=>({...previous,...fields}));setSaved("");setBrowserSaved(false);
  }
  // Voice answers for audience/location have no dedicated campaign field:
  // they are appended as labelled lines to the details text, where they
  // stay visible and editable and reach generation through the details.
  function appendDetailLine(current, label, value) {
    const base = String(current || "").trim();
    const line = label + ": " + String(value || "").trim();
    return base ? base + "\n" + line : line;
  }
  function changeWritingBrief(setter, value) {
    invalidateWriting(true);
    // Writing-brief edits are user edits too: otherwise a prior server receipt
    // suppresses browser autosave and silently loses the updated brief.
    userEditedDraft.current = true;
    setSaved("");
    setBrowserSaved(false);
    setter(value);
  }
  function wizardSnapshot(nextStep=step){
    // Stale parameters are pruned here too, so the private brief never
    // carries a previous category's fields or a grocery list for support
    // that is no longer selected (see buildCampaignPayload, which prunes
    // the same way for the public record).
    return campaignSetupPayload({...wizard,cover_image_is_ai:form.cover_image_is_ai===true,writing_brief:{wizard_version:2,writingPath,details:draftDetails,beneficiary:draftBeneficiary,need:draftNeed,support_type:supportType,support_types:supportTypes,template_style:previewStyle,template_params:pruneTemplateParams(templateParamsValue,form.category,supportTypes)}},nextStep);
  }
  function changeWizard(field,value){
    invalidateWriting(true);setSaved("");setProgressNotice("");
    setWizard(previous=>({...previous,[field]:value}));
  }
  function changeWritingPreference(field,value){
    invalidateWriting(true);setSaved("");setProgressNotice("");
    setWizard(previous=>({...previous,ai_profile:{...previous.ai_profile,[field]:value}}));
  }
  async function advanceWizard(next){
    if(disabled||saveLock.current||!Number.isInteger(next)||next<0||next>2)return;
    // A step transition persists the draft to the account whenever there is
    // content to keep. A missing title must not silently drop the work into
    // browser-only storage: the provisional title is the first sentence of
    // the user's own "what are we making possible" answer — the same
    // derivation the homepage prompt already uses — and it stays editable
    // in the title field afterwards. With neither a title nor details there
    // is nothing to save, so the browser snapshot is enough. Guests keep
    // the browser-only save, exactly as before. Continue never publishes:
    // the status saved here is always "draft".
    const derivedTitle = !form.title.trim() && draftDetails.trim()
      ? draftDetails.trim().split(/[.!?\n]/u)[0].trim().slice(0, TITLE_MAX) : "";
    const effectiveForm = derivedTitle ? { ...form, title: derivedTitle } : form;
    const accountSave = ownerId && (form.title.trim() || derivedTitle);
    const guestSave = !ownerId && next > step && (form.title.trim() || derivedTitle);
    if (accountSave || guestSave) {
      if (derivedTitle) setForm(previous => previous.title.trim() ? previous : { ...previous, title: derivedTitle });
      wizardSaveStep.current = next;
      try { if (await save("draft", effectiveForm)) { if (alive.current) setWizard(previous => ({ ...previous, draft_step: next })); } }
      finally { wizardSaveStep.current = null; }
      return;
    }
    try{
      const snapshot=wizardSnapshot(next);
      if(!rememberWizard(sessionStorage,ownerId,draftId,snapshot))throw Error("Setup progress could not be saved on this device. Copy your answers before leaving.");
      setWizard(snapshot);setWizardError("");setProgressNotice("Progress saved in this browser tab. Account saving starts once you add a campaign title.");
    }catch(cause){setWizardError(cause.message||"Setup progress could not be saved.");}
  }
  useEffect(()=>{
    if(privacyDecisionPending||!storageReadable||draftId||(saved&&campaignId.current===saved))return;
    try{if(!rememberWizard(sessionStorage,ownerId,null,wizardSnapshot()))setWizardError("Setup progress could not be saved on this device. Keep this tab open.");else setWizardError("");}
    catch(cause){setWizardError(cause.message||"Setup progress could not be saved.");}
  },[wizard,writingPath,draftDetails,draftBeneficiary,draftNeed,supportTypes,templateParamsValue,previewStyle,ownerId,draftId,privacyDecisionPending,storageReadable,saved]);
  async function handleCoverUpload(file) {
    if (coverUploadLock.current || !file) return;
    const problem = validateCoverFile(file);
    if (problem) { setError(problem); return; }
    coverUploadLock.current = true;
    setCoverUploading(true);
    setCoverUploadMessage("");
    setError("");
    try {
      const url = await uploadCampaignCover(authClient(), file);
      if (!alive.current) return;
      applyCampaignFields({cover_image_url:coverImageUrl(url),cover_image_is_ai:false});
      setCoverUploadMessage("Cover image uploaded. Save the draft or publish to attach it.");
    } catch (cause) {
      if (alive.current) setError(cause?.message || "The cover image could not be uploaded. Try a smaller JPG or PNG.");
    } finally {
      coverUploadLock.current = false;
      if (alive.current) setCoverUploading(false);
    }
  }
  async function save(status, formOverride, { autosave = false } = {}) {
    if (saveLock.current || disabled) return;
    // Step transitions may pass the form with a provisional title derived
    // from the user's own words (see advanceWizard). Every other caller
    // passes nothing and the live form is used unchanged.
    // The template look, its parameters and the support choices travel with
    // the form so the campaign record itself carries them at save time —
    // draft or publish — validated again by buildCampaignPayload.
    const activeForm = {...(formOverride ?? form), support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue};
    saveLock.current = true;
    // Keep the last confirmed server receipt while retrying a save. Clearing it
    // here would briefly re-enable the browser autosave effect and recreate a
    // local copy even when no campaign field was edited.
    // A background autosave must not freeze the form (busy disables every
    // input) or clear an explicit-save error the owner still needs to see.
    if (!autosave) setBusy(status);
    if (!autosave) setError("");
    try {
      let client; let user;
      try {
        client = authClient();
        const result = await client.auth.getUser();
        if (!result.error) user = result.data?.user;
      } catch { /* The composer is account-gated; a failed verification here leaves the user unset and the save below reports it. */ }
      if (!user?.id || user.is_anonymous === true || !user.email_confirmed_at) {
        // A failed auth refresh in a previously verified editor must NOT
        // silently downgrade an account-owned draft into the guest slot.
        if (ownerId) {
          setError("Your account session could not be verified. Copy any unsaved changes and sign in again before saving.");
          return;
        }
        if (status === "active") {
          setError("Publishing needs a secure account with a verified owner ID. Sign in to save this draft to your account. Unsaved changes stay in this browser until you sign in.");
          return;
        }
        try {
          const stored = rememberBrowserCampaign(sessionStorage, null, activeForm, { writingPath, details: draftDetails, beneficiary: draftBeneficiary, need: draftNeed }, { allowBlankOverwrite: userEditedDraft.current });
          const wizardStored=rememberWizard(sessionStorage,null,null,wizardSnapshot(wizardSaveStep.current??step));
          setBrowserSaved(stored&&wizardStored);
          if (!stored||!wizardStored) setError("A draft from another account is stored in this tab. Your changes were not saved. Copy your work before switching accounts or tabs.");
          return stored&&wizardStored;
        } catch { throw new Error("Browser storage is unavailable. Copy your draft before leaving."); }
      }
      // A verified account can change while this editor is mounted (for example,
      // another tab signs out and a different account signs in). Never save
      // the previous account's private form under the newly active identity.
      if (!ownerId || user.id !== ownerId) {
        setError("Your account changed while editing. Copy any unsaved changes, then reload the campaign editor before saving.");
        return;
      }
      const problems = validateCampaignForm(activeForm, { publish: status === "active" });
      // An autosave skips invalid forms quietly: the owner fixes the field
      // and the next edit retries, while an explicit save reports the error.
      if (problems.length) { if (!autosave) setError(problems[0]); return; }
      const scope=ownerScope.current;
      if(!scope)throw Error("Your account could not be verified. Reload before saving.");
      scope.assertActive();
      const setupToSave=wizardSnapshot(wizardSaveStep.current??step);
      const data = await saveOwnerCampaign(client, activeForm, { id: campaignId.current, status:"draft", expectedStatus: "draft", scope });
      // Set the receipt before routing so another click cannot insert a second
      // campaign while React is committing the new URL.
      scope.assertActive();
      campaignId.current = data.id;
      setSaved(data.id);
      // The row now matches this form: the autosaver must not rewrite it.
      draftAutosaver.current?.setSaved(draftAutosaveSnapshot(activeForm));
      let recoveryStored=false;try{recoveryStored=rememberPendingCampaignSetup(sessionStorage,ownerId,data.id,setupToSave);}catch{/* Preserve the confirmed account receipt below. */}
      if(!recoveryStored)setAutosaveError("Campaign saved, but setup recovery could not be kept in this browser. Keep this page open until setup saving succeeds.");
      await saveCampaignSetup(client,data.id,setupToSave,setupToSave.draft_step,scope);
      let missionLinkIssue = "";
      if (validMissionSourceId) {
        try { await linkCampaignToMission(client,missionSourceId,data.id); }
        catch (cause) { missionLinkIssue = cause?.message || "The Mission link could not be confirmed."; }
      }
      if(status==="active")await saveOwnerCampaign(client,activeForm,{id:data.id,status:"active",expectedStatus:"draft",scope});
      if(!alive.current)return false;
      // An autosave stays quiet: the "Private draft saved." receipt line
      // already shows, and a notice on every keystroke pause would be noise.
      if (!autosave) { setSavedStatus(status); setProgressNotice(missionLinkIssue
        ? "Campaign saved, but its Mission association needs attention: "+missionLinkIssue
        : "Campaign and setup saved to your account."); }
      storyEditStarted.current=false;
      // A server save succeeded, but local cleanup can fail (disabled storage,
      // malformed legacy data, or a blocked removeItem). Do not report that
      // the browser copy was removed unless cleanup actually succeeded.
      let browserCleanupFailed = false;
      try {
        const cleared = forgetBrowserCampaign(sessionStorage, ownerId);
        const wizardNewCleared=forgetWizard(sessionStorage,ownerId,null);
        const wizardCampaignCleared=forgetWizard(sessionStorage,ownerId,data.id);
        const recoveryCleared=clearPendingCampaignSetup(sessionStorage,ownerId,data.id);
        const wizardCleared=wizardNewCleared&&wizardCampaignCleared&&recoveryCleared;
        browserCleanupFailed = !cleared||!wizardCleared;
        if (browserCleanupFailed) setAutosaveError("Campaign saved, but an older browser draft could not be cleared. It may hold private info on this device. Review browser storage before using a shared device.");
        else setAutosaveError("");
      } catch {
        browserCleanupFailed = true;
        setAutosaveError("Campaign saved to your account, but browser draft cleanup failed. An older copy may remain on this device.");
      }
      setBrowserSaved(false);
      // Keep the accessible warning mounted if cleanup fails; navigating away
      // immediately would discard the only visible notice of retained data.
      if (!browserCleanupFailed) {
        if (status === "active") navigate(`/campaign/${encodeURIComponent(data.id)}`, { state: { justPublished: true } });
        else if (!draftId) navigate(`/create?draft=${encodeURIComponent(data.id)}`, { replace: true });
      }
      return true;
    } catch (err) {
      if(!alive.current)return false;
      if (autosave) {
        // A background save must not flash an explicit-save error for
        // routine typing; a genuine cross-session conflict still locks
        // the editor, exactly as an explicit save would.
        if (isCampaignConflict(err)) setDraftLoadError("This campaign changed in another session. Open My campaigns before making further changes.");
        else setAutosaveError("Automatic draft saving failed. Copy your changes before leaving.");
      } else {
        setError(err?.message || "Your campaign could not be saved.");
        if (isCampaignConflict(err)) setDraftLoadError("This campaign changed in another session. Open My campaigns before making further changes.");
      }
    }
    finally { saveLock.current = false; if(alive.current && !autosave)setBusy(false); }
  }
  const stepIcons = [Target, BookOpen, Rocket];
  const stepNames=["Your idea","Your story","Ready to share"];
  // Tie the announced save/validation error to its field only where the
  // message names one (validateCampaignForm wording); session/server and
  // cover-upload failures stay form-level rather than blaming a field.
  const errorFieldId = !error ? null
    : /campaign title|Keep the title/.test(error) ? "campaign-title"
    : /short description/.test(error) ? "campaign-summary"
    : /campaign story|Keep the story/.test(error) ? "campaign-story"
    : /cover image link/.test(error) ? "campaign-cover-url"
    : /campaign category/.test(error) ? "campaign-category"
    : /fundraising goal/.test(error) ? "campaign-goal"
    : null;
  const fld="mt-2 w-full min-h-12 rounded-2xl border-2 border-slate-400 bg-slate-950/60 px-4 py-3 text-base text-white placeholder:text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300";
  const btn="ifund-interactive min-h-12 rounded-xl border-2 border-white/50 px-4 text-sm font-semibold text-white transition hover:bg-white/10 disabled:opacity-50";
  const primary="ifund-interactive min-h-12 rounded-xl bg-cyan-300 px-5 font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:opacity-50";
  const next=(target)=>{
    if(step===0&&target===1&&!form.story.trim()&&draftDetails.trim()){
      setForm(previous=>previous.story.trim()?previous:{...previous,story:draftDetails.trim(),summary:previous.summary||draftDetails.trim().slice(0,SUMMARY_MAX)});
    }
    void advanceWizard(target);
  };
  return <main className="mx-auto w-full max-w-3xl px-3 py-4 pb-28 sm:px-6 sm:py-8" aria-label="Campaign creator">
    {busy === "active" && <CampaignLaunchProgress />}
    <section className={"ifund-stage ifund-stage-on-dark ifund-stage-"+(step+1)+" ifund-stage-outline relative mx-auto w-full max-w-2xl overflow-hidden rounded-[2rem] bg-slate-950 text-white shadow-2xl "+(step===2?"ifund-eclipse-moment":"")}
      style={{backgroundImage:step===2?undefined:"radial-gradient(ellipse at 16% 5%,rgba(23,204,226,.19),transparent 43%),radial-gradient(ellipse at 88% 78%,rgba(178,82,226,.19),transparent 46%),repeating-linear-gradient(110deg,transparent,transparent 74px,rgba(170,210,255,.025) 75px,transparent 76px)"}}>
      <div className="relative space-y-5 px-5 py-6 sm:px-10 sm:py-10">
        <header className="space-y-2">
          <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[.2em] text-cyan-200">What If? · Campaign</p><span className="text-xs text-slate-300">{step+1} / 3</span></div>
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-semibold sm:text-3xl">{stepNames[step]}</h1>
          <p className="text-sm text-slate-300">{["Tell us a little. We will help with the rest.","Your words are enough. Extras are optional.","Review it, then decide when to publish."][step]}</p>
          <nav aria-label="Campaign setup progress" className="pt-2"><ol className="grid grid-cols-3 gap-2">{WIZARD_STEPS.map((label,index)=>{const Icon=stepIcons[index];return <li key={label}><button type="button" title={label} aria-label={"Step "+(index+1)+": "+label}
            aria-current={step===index?"step":undefined} disabled={disabled||index>step} onClick={()=>next(index)}
            className={"ifund-stage ifund-stage-on-dark ifund-stage-"+(index+1)+" ifund-stage-jump flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-2 text-center disabled:opacity-50"}><span className="flex items-center gap-1.5 text-sm font-bold"><span aria-hidden="true" className="ifund-stage-badge flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">{index+1}</span><Icon size={16} aria-hidden="true"/></span><span className="text-xs font-semibold leading-tight">{label}</span></button></li>})}</ol></nav>
        </header>
        {step<2&&<div className="text-slate-900 dark:text-white"><AgentAdviceReview ownerId={ownerId} campaignId={draftId||null} currentStory={form.story} disabled={disabled} onBusyChange={setHandoffBusy} onApply={text => change("story",text)}/></div>}
        {landingPrompt&&<p role="status" aria-label="Your starting idea" className="text-xs text-cyan-200">Your homepage idea is ready below.</p>}
        {!landingPrompt&&transferredPrompt&&<p role="status" className="text-xs text-amber-200">An existing draft was found. Your new idea was not merged.</p>}
        {templateParam&&<p role="status" className="text-xs text-cyan-200">Starting layout: {templateStyle(previewStyle).name}</p>}
        {wizardError&&<p id="campaign-wizard-error" role="alert" className="text-sm text-amber-200">{wizardError}</p>}
        {progressNotice&&<p role="status" className="text-xs text-slate-300">{progressNotice}</p>}
        {!storageReadable&&<div role="alert" className="space-y-2 text-sm"><p>Browser storage is unavailable. Saving is paused to protect your work.</p><button type="button" className={btn} onClick={retryStorageRead}>Retry storage</button></div>}
        {guestDecisionPending&&<div role="region" aria-label="Draft transfer" className="space-y-2 text-sm"><p>A draft from before you signed in is on this device. Import only your own work. Your account drafts will not be overwritten.</p><div className="flex gap-2"><button type="button" className={btn} onClick={()=>decideGuestDraft(true)}>Import</button><button type="button" className={btn} onClick={()=>decideGuestDraft(false)}>Keep separate</button></div></div>}
        {guestImportMessage&&<div aria-live="polite" className="text-sm"><p>{guestImportMessage}</p>{guestCopyRetained && <button type="button" disabled={disabled||!ownerId} className={btn} onClick={retryGuestCopyCleanup}>Retry cleanup</button>}</div>}
        {loadingDraft && <p role="status">Loading draft…</p>}
        {draftLoadError&&<p id="campaign-draft-load-error" role="alert" className="text-sm text-amber-200">{draftLoadError} <Link to="/campaigns" className="underline">My campaigns</Link></p>}
        <form id="campaign-editor" hidden={step===2} onSubmit={event => { event.preventDefault(); save("draft"); }} className="space-y-5">
          <fieldset disabled={disabled} className="space-y-5">
            {step===0&&<div className="space-y-5">
              <label className="block text-sm font-medium">Campaign name<input id="campaign-title" aria-invalid={errorFieldId==="campaign-title"||undefined} aria-errormessage={errorFieldId==="campaign-title"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-title"?"campaign-form-error":undefined} maxLength={TITLE_MAX} value={form.title} onChange={e=>change("title",e.target.value)} placeholder="Give it a short name" className={fld}/></label>
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Name help from ZENITH (optional)</summary>
              <FieldAiControls field="title" value={form.title} label="Campaign name" disabled={disabled||suggesting||busy||loadingDraft||Boolean(draftLoadError)||draftDetails.trim().length<12} onGenerate={(action)=>adjustField("title",action,form.title)} onApply={(text)=>change("title",text)} /></details>
              <label className="block text-sm font-medium">What are we making possible?<textarea rows={3} maxLength={1500} value={draftDetails} onChange={e=>changeWritingBrief(setDraftDetails,e.target.value)} placeholder="Tell us what you hope to accomplish…" className={fld}/></label>
              <CampaignVoiceInput value={draftDetails} onChange={value=>changeWritingBrief(setDraftDetails,value)} disabled={disabled}/>
              <label className="block text-sm font-medium">How much would help? (USD)<input id="campaign-goal" aria-invalid={errorFieldId==="campaign-goal"||undefined} aria-errormessage={errorFieldId==="campaign-goal"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-goal"?"campaign-form-error":undefined} inputMode="decimal" value={form.goal_amount} onChange={e=>change("goal_amount",e.target.value)} placeholder="100" className={fld}/></label>
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">A little more context (optional)</summary>
                <div className="mt-3 space-y-4">
                  <label className="block text-sm">Who or what is this for?<input maxLength={100} value={draftBeneficiary} onChange={e=>changeWritingBrief(setDraftBeneficiary,e.target.value)} className={fld}/></label>
                  <label className="block text-sm">What help or resources would make this possible?<input maxLength={100} value={draftNeed} onChange={e=>changeWritingBrief(setDraftNeed,e.target.value)} className={fld}/></label>
                  <fieldset>
                    <legend className="text-sm">What would help most? Choose up to 3.</legend>
                    {groupedSupportNeeds().map(group=>(
                      <div key={group.id} className="mt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-cyan-200">{group.label}</p>
                        {group.items.map(item=>{
                          const checked=supportTypes.includes(item.id);
                          const atMax=supportTypes.length>=SUPPORT_TYPES_MAX&&!checked;
                          const blockedByUnsure=item.id!=="unspecified"&&supportTypes.includes("unspecified");
                          return <label key={item.id} className="mt-2 flex min-h-11 items-start gap-2 text-sm">
                            <input type="checkbox" checked={checked} disabled={atMax||blockedByUnsure} onChange={()=>toggleSupportType(item.id)} className="mt-1"/>
                            <span><span className="font-medium">{item.label}</span><span className="block text-xs text-slate-300">{item.examples}</span></span>
                          </label>;
                        })}
                      </div>
                    ))}
                    <p className="mt-2 text-xs text-slate-300">“Not sure yet” clears the other choices. Crypto and investment are labels only — crypto is not currently accepted, and no investment is promised or arranged by IFund.</p>
                  </fieldset>
                  {supportTypes.includes("groceries")&&<label className="block text-sm">Grocery list (optional)<textarea rows={3} maxLength={GROCERY_LIST_MAX} value={templateParamsValue.grocery_list||""} onChange={e=>changeTemplateParam("grocery_list",e.target.value)} placeholder="List the groceries that would help, one per line" className={fld}/><span className="text-xs text-slate-300">Shown exactly as you type it, as “Requested items”. No quantities or prices needed.</span></label>}
                  {!supportTypes.includes("money")&&<p className="text-xs text-slate-300">For noncash help, <Link to="/what-if" className="underline">create a private Mission</Link> without a cash goal.</p>}
                  <label className="block text-sm">Category<select id="campaign-category" aria-invalid={errorFieldId==="campaign-category"||undefined} aria-errormessage={errorFieldId==="campaign-category"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-category"?"campaign-form-error":undefined} value={form.category} onChange={e=>change("category",e.target.value)} className={fld}>{CAMPAIGN_CATEGORIES.map(v=><option key={v} value={v}>{categoryLabels[v]||v}</option>)}</select></label>
                  <fieldset>
                    <legend className="text-sm">About this {categoryLabels[form.category]||form.category} campaign (optional)</legend>
                    <p className="mt-1 text-xs text-slate-300">Only for this category. What you enter appears on your campaign page once you publish.</p>
                    {templateParams(form.category).map(field=>{
                      const value=templateParamsValue[field.id];
                      if(field.kind==="select")return <label key={field.id} className="mt-3 block text-sm">{field.label}<select value={typeof value==="string"?value:""} onChange={e=>changeTemplateParam(field.id,e.target.value||undefined)} className={fld}><option value="">Choose one (optional)</option>{field.options.map(option=><option key={option} value={option}>{option}</option>)}</select></label>;
                      if(field.kind==="number")return <label key={field.id} className="mt-3 block text-sm">{field.label}<input inputMode="numeric" value={value??""} onChange={e=>changeTemplateParam(field.id,e.target.value===""?undefined:Number(e.target.value))} placeholder={field.placeholder} className={fld}/></label>;
                      if(field.kind==="yesno")return <label key={field.id} className="mt-3 block text-sm">{field.label}<select value={value===true?"yes":value===false?"no":""} onChange={e=>changeTemplateParam(field.id,e.target.value===""?undefined:e.target.value==="yes")} className={fld}><option value="">Not answered</option><option value="yes">Yes</option><option value="no">No</option></select></label>;
                      if(field.kind==="list")return <div key={field.id} className="mt-3"><p className="text-sm">{field.label}</p>{Array.from({length:field.maxItems},(_,index)=><input key={index} aria-label={field.label+" "+(index+1)+" of "+field.maxItems} maxLength={field.maxLength} value={(Array.isArray(value)?value:[])[index]||""} onChange={e=>changeTemplateListParam(field.id,index,e.target.value)} placeholder={field.placeholder} className={fld+" mt-2"}/>)}</div>;
                      return <label key={field.id} className="mt-3 block text-sm">{field.label}<input maxLength={field.maxLength} value={typeof value==="string"?value:""} onChange={e=>changeTemplateParam(field.id,e.target.value)} placeholder={field.placeholder} className={fld}/></label>;
                    })}
                    {categoryDesign(form.category).choice.paramKey?null:(
                      <div className="mt-3">
                        <p className="text-sm">{categoryDesign(form.category).choice.label}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {categoryDesign(form.category).choice.options.map(option=>(
                            <button key={option.id} type="button" aria-pressed={resolveDesignChoice(form.category,templateParamsValue)===option.id} onClick={()=>changeDesignChoice(option.id)} className={btn}>{option.label}</button>
                          ))}
                        </div>
                        <p className="mt-1 text-xs text-slate-300">One small choice for this category&rsquo;s design. The phase for disaster relief is set by the Phase field above.</p>
                      </div>
                    )}
                  </fieldset>
                  <p className="text-xs text-slate-300">Not sure where to start? <Link to="/templates" className="underline">Browse the template gallery</Link> to preview layouts.</p>
                  <label className="block text-sm">What feeling should the story and images have?<input maxLength={200} value={wizard.ai_profile.tone} onChange={e=>changeWritingPreference("tone",e.target.value)} className={fld}/></label>
                  <label className="block text-sm">Important facts to preserve<textarea rows={2} maxLength={2000} value={wizard.ai_profile.never_change} onChange={e=>changeWritingPreference("never_change",e.target.value)} className={fld}/></label>
                  <label className="block text-sm">Fundraising for a named nonprofit? (optional)<input maxLength={160} value={nonprofitName} onChange={e=>setNonprofitName(e.target.value)} placeholder="e.g. Portland Animal Shelter" className={fld}/></label>
                  {nonprofitName.trim()&&<label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" checked={nonprofitPermission} onChange={e=>setNonprofitPermission(e.target.checked)} className="mt-1"/><span>I have documentation of association or permission from this nonprofit to use its name.<span className="block text-xs text-slate-300">Without documentation, AI writing refers to it generically — for example, "an animal shelter in northwest Portland" — instead of naming it.</span></span></label>}
                  <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" checked={wizard.ai_profile.goal_knowledge_refine===true} onChange={e=>changeWritingPreference("goal_knowledge_refine",e.target.checked)} className="mt-1"/><span><span className="font-medium">Refine Knowledge About Your Goal</span> <span className="text-xs text-amber-200">Subscriber advantage</span><span className="block text-xs text-slate-300">Let your agent team research the fastest, easiest way to reach this kind of goal while this draft saves, so their writing and advice fit your goal. The brief stays private to your account, and your whole team can use it. Included with a subscription (and for admins). Free accounts can save this and it starts when they subscribe.</span></span></label>
                  <fieldset><legend className="text-sm">Writing style</legend>{CAMPAIGN_WRITING_PATHS.map(v=><label key={v.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="writingPath" checked={writingPath===v.id} onChange={()=>changeWritingBrief(setWritingPath,v.id)}/>{v.title}</label>)}</fieldset>
                </div>
              </details>
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Talk through it with ZENITH (optional)</summary>
                <CampaignVoiceGuide supportType={supportType} values={{details:draftDetails,beneficiary:draftBeneficiary,need:draftNeed,goalAmount:form.goal_amount,tone:wizard.ai_profile?.tone,story:form.story}} targetField="story" onDetails={v=>changeWritingBrief(setDraftDetails,v)} onBeneficiary={v=>changeWritingBrief(setDraftBeneficiary,v)}
                  onNeed={v=>changeWritingBrief(setDraftNeed,v)} onGoal={v=>change("goal_amount",v)} onStory={v=>change("story",v)} onTone={v=>changeWritingPreference("tone",v)}
                  onAudience={v=>changeWritingBrief(setDraftDetails,appendDetailLine(draftDetails,"Audience",v))}
                  onDeadline={v=>changeWizard("end_date",v)}
                  onLocation={v=>changeWritingBrief(setDraftDetails,appendDetailLine(draftDetails,"Location",v))}
                  disabled={disabled}/>
              </details>
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Already fundraising somewhere else? (optional)</summary><div className="mt-2 text-slate-900 dark:text-white"><ExternalCampaignHandoff form={form} disabled={disabled}/></div></details>
            </div>}
            {step===1&&<div className="space-y-5">
              <label className="block text-sm font-medium">Your story<textarea id="campaign-story" aria-label="Your story" aria-invalid={errorFieldId==="campaign-story"||undefined} aria-errormessage={errorFieldId==="campaign-story"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-story"?"campaign-form-error":undefined} maxLength={STORY_MAX} rows={5} value={form.story} onChange={e=>change("story",e.target.value)} placeholder="What should supporters know?" className={fld}/></label>
              <TrialCreationBalance compact />
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">More AI creations (optional)</summary><PremiumOpportunity context="creator" compact /></details>
              <label className="block text-sm font-medium">Direction for the next version (optional)<input maxLength={300} value={draftAdjustment} onChange={e=>setDraftAdjustment(e.target.value)} placeholder="e.g. Shorter, more urgent, emphasize the deadline" className={fld}/></label>
              <button type="button" onClick={()=>suggestDraft(Boolean(suggestions))} disabled={suggesting||busy||loadingDraft||Boolean(draftLoadError)||draftDetails.trim().length<12} className={btn+" w-full"} title="Generate campaign ideas">{suggesting?(suggestions?"Preparing a new version…":"Preparing ideas…"):(suggestions?"Generate a new version":"Help me write this with AI")}</button>
              {suggestions&&<p className="text-xs text-slate-300">{isOutlineResult(suggestions)?"AI writing wasn't available for this draft, so you got a free outline of your own words. A new version asks again — if AI writing still isn't available, you'll get another free outline. Your story stays as it is until you choose Use this outline.":"A new version is a fresh AI generation and uses another creation from your allowance. Your story stays as it is until you choose Use suggested story."}</p>}
              {suggestionError&&<p id="campaign-suggestion-error" role="alert" className="text-sm text-amber-200">{suggestionError} <Link to="/permissions" className="underline">AI permissions</Link></p>}
              {writingQueued&&<Link to="/agents" className="text-sm underline">View queued writing request</Link>}
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Story help from ZENITH (optional)</summary>
              <FieldAiControls field="story" value={form.story} label="Story" disabled={disabled||suggesting||busy||loadingDraft||Boolean(draftLoadError)||draftDetails.trim().length<12} onGenerate={(action)=>adjustField("story",action,form.story)} onApply={(text)=>change("story",text)} /></details>
              {suggestions&&<details open className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">{isOutlineResult(suggestions)?"Review your free outline":"Review AI suggestions"}</summary><p className="mt-2 text-xs text-amber-200">{writingDisclosure(suggestions)}</p><p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-sm">{suggestions.story}</p><button type="button" className={btn} onClick={()=>change("story",suggestions.story)}>{isOutlineResult(suggestions)?"Use this outline":"Use suggested story"}</button>
                <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Explore 5 campaign headlines and 2 short descriptions</summary><p className="mt-2 text-xs text-cyan-100/80">Choose the message that fits your real purpose and audience. Each option is {isOutlineResult(suggestions)?"part of the free outline":"an AI draft"}, not a promise of funding success.</p>{suggestions.titles.map((v,i)=><div key={i} className="mt-2 flex items-center gap-2 text-sm"><span className="flex-1">{v}</span><button type="button" className={btn} onClick={()=>change("title",v)}>Use</button></div>)}{suggestions.summaries.map((v,i)=><div key={i} className="mt-2 flex items-center gap-2 text-sm"><span className="flex-1">{v}</span><button type="button" className={btn} onClick={()=>change("summary",v)}>Use</button></div>)}</details>
              </details>}
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Add photo or illustration (optional)</summary>
                <div id="campaign-cover" className="mt-3 space-y-3">
                  <label className="block text-sm">Upload your photo<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={disabled} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void handleCoverUpload(file);}} className="mt-2 block w-full rounded-xl border-2 border-white/50 p-3 text-sm"/></label>
                  {coverUploading&&<p role="status">Uploading photo…</p>}{coverUploadMessage&&<p role="status">{coverUploadMessage}</p>}
                  <div className="text-slate-900 dark:text-white"><CampaignImageChoices title={form.title} description={(form.summary||form.story||draftDetails).slice(0,900)} onApply={(url,provenance)=>{applyCampaignFields({cover_image_url:coverImageUrl(url),cover_image_is_ai:provenance?.cover_image_is_ai===true});setCoverUploadMessage("Your IFund illustration is selected. Save your draft to keep the cover.");}} disabled={disabled}/></div>
                  {form.cover_image_url&&<img src={form.cover_image_url} alt="Campaign cover preview" className="max-h-44 w-full rounded-xl object-contain"/>}
                  <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Use an image URL instead</summary><input id="campaign-cover-url" aria-label="Cover image URL" aria-invalid={errorFieldId==="campaign-cover-url"||undefined} aria-errormessage={errorFieldId==="campaign-cover-url"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-cover-url"?"campaign-form-error":undefined} type="url" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" maxLength={COVER_URL_MAX} value={form.cover_image_url} onChange={e=>{const url=e.target.value;applyCampaignFields({cover_image_url:coverImageUrl(url),cover_image_is_ai:coverIsAI(url)});setCoverUploadMessage("");}} className={fld}/></details>
                </div>
              </details>
              <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">More editing tools (optional)</summary>
                <div className="mt-3 space-y-4"><label className="block text-sm">Short description<textarea id="campaign-summary" aria-label="Short description" aria-invalid={errorFieldId==="campaign-summary"||undefined} aria-errormessage={errorFieldId==="campaign-summary"?"campaign-form-error":undefined} aria-describedby={errorFieldId==="campaign-summary"?"campaign-form-error":undefined} rows={2} maxLength={SUMMARY_MAX} value={form.summary} onChange={e=>change("summary",e.target.value)} className={fld}/></label>
                  <FieldAiControls field="summary" value={form.summary} label="Short description" disabled={disabled||suggesting||busy||loadingDraft||Boolean(draftLoadError)||draftDetails.trim().length<12} onGenerate={(action)=>adjustField("summary",action,form.summary)} onApply={(text)=>change("summary",text)} />
                  <div className="text-slate-900 dark:text-white"><CampaignDocuments key={(ownerId||"guest")+":"+(draftId||saved||campaignId.current||"new")} campaignId={draftId||saved||campaignId.current||null} ownerId={ownerId}/></div>
                  <div className="text-slate-900 dark:text-white"><WritingDraftReview onBusyChange={setHandoffBusy} ownerId={ownerId} campaignId={draftId||null} disabled={disabled} onApply={copy=>{applyCampaignFields(copy);setError("");}}/></div>
                  {storySections.length>0&&<><details aria-label="Story section editor"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Story sections</summary>{storySections.map((v,i)=><div key={i} className="mt-2"><textarea rows={3} aria-label={"Story section "+(i+1)} value={v} onChange={e=>editSection(i,e.target.value)} className={fld}/><button type="button" className={btn} disabled={regeneratingSection!==-1||suggesting||busy} onClick={()=>regenerateSection(i)}>Suggest revision</button>{sectionProposals[i]&&<button type="button" className={btn} onClick={()=>editSection(i,sectionProposals[i])}>Use revision</button>}{sectionProposals[i]&&<button type="button" className={btn} disabled={regeneratingSection!==-1||suggesting||busy} onClick={()=>regenerateSection(i,true)}>Suggest another revision</button>}</div>)}{sectionError&&<p id="campaign-section-error" role="alert">{sectionError}</p>}</details></>}
                  {wizard.story_versions.length>0&&<details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Previous story versions</summary>{wizard.story_versions.map((v,i)=><div key={i} className="mt-2"><p className="max-h-28 overflow-auto whitespace-pre-wrap text-sm">{v.text}</p><button type="button" className={btn} onClick={()=>change("story",v.text)}>Restore</button></div>)}</details>}
                </div>
              </details>
            </div>}
          </fieldset>
        </form>
        {step===2&&<div aria-label="Campaign launch review" className="space-y-4">
          <div className="rounded-2xl border-2 border-white/40 bg-white/[.06] p-4">{form.cover_image_url&&<img src={form.cover_image_url} alt="Campaign cover" className="mb-3 max-h-44 w-full rounded-xl object-cover"/>}<h2 className="text-xl font-semibold">{form.title||"Your campaign"}</h2><p className="mt-2 text-sm">{form.summary||draftDetails||"Your campaign description"}</p>{Number(form.goal_amount)>0&&<p className="mt-3 text-sm font-semibold text-cyan-200">Goal: {"$"+Number(form.goal_amount).toLocaleString("en-US")}</p>}{form.story&&<details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Read full story</summary><p className="mt-2 whitespace-pre-wrap text-sm">{form.story}</p></details>}</div>
          <div id="campaign-publish-readiness" aria-live="polite" className="text-sm"><p className="font-semibold">{readiness.ready?"Ready to publish":"Before you publish"}</p>{!readiness.ready&&<ul className="mt-2 list-disc pl-5 text-amber-200">{readiness.missing.map(v=><li key={v}>{v}</li>)}</ul>}</div>
          <details className="ifund-stage-card border-t border-white/10 px-3 pt-1"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-cyan-100">Preview or advanced settings (optional)</summary><div className="mt-3 space-y-4">
            <div className="flex gap-2"><button type="button" className={btn} onClick={()=>setPreviewViewport("mobile")}>Mobile</button><button type="button" className={btn} onClick={()=>setPreviewViewport("desktop")}>Desktop</button></div>
            <div className="text-slate-900 dark:text-white"><CampaignTemplatePreview template={previewStyle} category={form.category} content={form} params={templateParamsValue} viewport={previewViewport}/></div>
            <p className="text-sm"><Link to="/templates" className="underline">Browse the full template gallery</Link> to compare layouts.</p>
            <label className="block text-sm">Optional end date<input type="date" value={wizard.end_date||""} onChange={e=>changeWizard("end_date",e.target.value)} className={fld}/></label>
            <label className="block text-sm">Private location note<input maxLength={160} value={wizard.location} onChange={e=>changeWizard("location",e.target.value)} className={fld}/></label>
            <div className="text-slate-900 dark:text-white"><CampaignLocationFields form={form} change={change} disabled={disabled}/><AgentFeatureLauncher campaignId={ownerId?(draftId||saved||campaignId.current):null} disabled={disabled}/></div>
          </div></details>
          <p className="text-xs text-slate-300">Publishing does not need an AI review or a story-length target. You can improve your campaign later in Command Center.</p>
          <p className="text-xs text-slate-300">{donationsEnabled?"Publishing makes this active campaign eligible for verified PayPal donations.":"Campaign checkout is temporarily unavailable; you can still save and publish."}</p>
        </div>}
        {error&&<p id="campaign-form-error" role="alert" className="text-sm text-amber-200">{error}</p>}
        {browserSaved&&<p role="status" className="text-xs text-slate-300">Draft saved in this browser tab only. It is not published.</p>}
        {saved&&!loadingDraft&&!draftLoadError&&<p role="status" className="text-xs text-cyan-200">{savedStatus==="active"?"Campaign published.":"Private draft saved."} <Link className="underline" to={savedStatus==="active"?"/campaign/"+encodeURIComponent(saved):"/create?draft="+encodeURIComponent(saved)}>View saved campaign</Link></p>}
        {autosaveError && <p id="campaign-autosave-error" role="alert" className="text-xs text-amber-200">{autosaveError}</p>}
        <footer className="ifund-sticky-actions justify-between">
          <button type="button" className={btn} disabled={disabled||step===0} onClick={()=>next(step-1)}>Back</button>
          {step<2&&<button type="button" className={btn} disabled={disabled} onClick={()=>save("draft")}>Save draft</button>}
          {step<2&&<button type="button" className={primary} disabled={disabled} onClick={()=>next(step+1)}>Continue</button>}
          {step===2&&<button type="button" className={btn} disabled={disabled} onClick={()=>setWizard(previous=>({...previous,draft_step:0}))}>Edit</button>}
          {step===2&&<button type="button" className={btn} disabled={disabled} onClick={()=>save("draft")}>Save draft</button>}
          {step===2&&<button type="button" onClick={() => save("active")} className={primary+" flex-1"} disabled={disabled||!readiness.ready} aria-describedby="campaign-publish-readiness">{busy==="active"?"Publishing…":"Publish campaign"}</button>}
        </footer>
      </div>
    </section>
  </main>;
}
