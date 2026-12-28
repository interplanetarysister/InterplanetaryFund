import { useEffect, useMemo, useRef, useState } from "react";
import ProjectEntry from "@/components/media/ProjectEntry";
import ProjectToolFinder from "@/components/media/ProjectToolFinder";
import PromptDock from "@/components/media/PromptDock";
import MediaTour from "@/components/media/MediaTour";
import { PROJECT_TABS, PROJECT_ROUTES, projectMode, loadProject, saveProject } from "@/lib/mediaProject.mjs";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { uploadMyMedia, listMyMedia, downloadMyMedia } from "@/api/memberMedia";
import { authClient } from "@/api/auth";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import { captionWithDonationLink, donationPageUrl, pickDonationCampaign } from "@/lib/donationPage.mjs";
import { uploadCampaignCover } from "@/api/campaignCovers";
import {deleteCampaignCover} from "@/api/campaignMedia.js";
import PrivateMediaLibrary from "@/components/media/PrivateMediaLibrary";
import StoredCoverLibrary from "@/components/media/StoredCoverLibrary";
import MediaLibraryLink, { MediaItemThumb } from "@/components/media/MediaLibraryLink";
import AIImageStudio from "./AIImageStudio";
import AIVideoStudio from "./AIVideoStudio";
import VideoSoundtrackSection from "@/components/media/VideoSoundtrackSection";
import VideoWithSoundtrack from "@/components/media/VideoWithSoundtrack";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { generateWithGemini, geminiErrorText, isQuotaError } from "@/lib/eclipseGemini.mjs";
import SearchableSelect from "@/components/ui/SearchableSelect";
import {
  AUDIO_LAYERS,
  AUDIO_PRESETS,
  CUSTOM_PRESETS_KEY,
  FRAME_OPTIONS,
  STUDIO_LIBRARY_KEY,
  SUBJECT_ANCHOR_X,
  SUBJECT_ANCHOR_Y,
  VIEW_GRADES,
  anchorForId,
  anchorObjectPosition,
  buildVideoFilter,
  clarityFilterParams,
  classifyMixLevel,
  cropOffsets,
  deleteCustomPreset,
  describeBalance,
  duckFactorForVoiceLevel,
  effectiveGains,
  frameForId,
  gradedExportFilename,
  loadCustomPresets,
  pickRecorderMimeType,
  platformNotesForFrame,
  presetForId,
  saveCustomPreset,
  toneForId,
  validateCustomPreset,
  TONE_PRESETS,
  provenanceMeta,
} from "@/lib/mediaStudio.mjs";
import { encodeWavPCM16 } from "@/lib/audioExport.mjs";
import { useEnumParam } from "@/hooks/useUrlState";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";
import { publicMediaDirectSources, videoFromUrl } from "@/lib/videoLinks.js";
import {
  dedupeStudioItems, descriptionForTurnIntoVideo, editorPickerOptions,
  mergePromptRestore, parseProjectSnapshot, promptForSnapshotWrite,
  promptMetadataFromRow, provenanceForItem, serializeProjectSnapshot,
  sourceForProvenance, studioProjectKey,
} from "@/lib/studioProjectState.mjs";
import { hapticSelect, hapticSuccess, hapticWarn } from "@/lib/haptics";

const field = "mt-2 w-full min-h-11 rounded-xl border border-input bg-background px-4 py-2";
const button = "ifund-interactive min-h-11 rounded-xl border-2 border-input px-4 py-2 font-semibold disabled:opacity-60";
const tabButton = "ifund-interactive min-h-11 rounded-xl border px-4 py-2 font-semibold";
const hazardStripe = "h-2 w-full rounded-full";
const hazardStyle = { background: "repeating-linear-gradient(-45deg,#facc15 0 12px,#0b0f1e 12px 24px)" };
// Colorful Cosmic accent per studio tab (prototype media-maker palette).
// Tab buttons use the crash-test-dummy hazard theme (yellow/black) — see .ifund-studio-tab.

let itemCounter = 0;
function nextItemId() {
  itemCounter += 1;
  return `studio-${Date.now().toString(36)}-${itemCounter}`;
}

function kindForFile(file) {
  if (file?.type?.startsWith("video/")) return "video";
  if (file?.type?.startsWith("audio/")) return "audio";
  return "image";
}

function readAsDataUrl(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

// Device-local studio items are account-scoped (2026-12-20 isolation
// repair): the legacy unscoped key leaked the previous account's items
// to the next account/visitor on a shared device, so it is cleared and
// never read. Items load/persist only under the signed-in owner's key.
function studioLibraryKey(ownerId) {
  return ownerId ? STUDIO_LIBRARY_KEY + ":" + ownerId : null;
}
function loadPersistedLibrary(ownerId) {
  try {
    localStorage.removeItem(STUDIO_LIBRARY_KEY);
    const key = studioLibraryKey(ownerId);
    if (!key) return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && (item.dataUrl || item.savedUrl) && ["image", "video", "audio"].includes(item.kind))
      .map((item) => ({
        id: String(item.id || nextItemId()),
        kind: item.kind,
        name: String(item.name || "Studio item"),
        url: item.dataUrl || item.savedUrl,
        savedUrl: item.savedUrl || "",
        source: item.source || "saved",
        mediaId: item.mediaId || "",
        provenance: item.mediaId?"uploaded":item.provenance || "",
        promptTitle: item.promptTitle || "",
        promptDescription: item.promptDescription || "",
        promptStyle: item.promptStyle || "",
        sessionOnly: false,
        persisted: true,
        createdAt: item.createdAt || Date.now(),
      }));
  } catch {
    return [];
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Media Studio (40-page list, page 23): one page for making media for
 * social posts, campaigns and marketing. Generator and Editor are separate
 * tabs; generated or uploaded items move into the Editor. Image generation
 * reuses the existing AI Image Studio — no second generator is built here.
 * Video generation is wired to the site's AI concierge behind the owner's
 * enable flag (provider-selected; the concierge prepares videos off-platform
 * and returns them through the pickup queue), and the Generator reports the
 * real state — enabled, generating, saved, or not enabled — instead of
 * faking it. Generated videos are stored in the member's private media
 * library. Audio is mixed in this browser with the Web Audio API; sound
 * clips and video soundtracks are stored server-side (worker/audioClips.js)
 * and the clip plays in sync with the video wherever it is watched.
 * Viewing controls under the video
 * change the live preview the moment they move. The Editor also exports a
 * graded video (the current look baked into the clip, with its sound) and
 * imports public video links for preview; linked videos are session-only
 * and cannot be frame-stilled or graded-exported.
 */
export default function MediaStudio() {
  // B4: shared tab pattern — push history, preserve other params/hash,
  // normalize invalid ?tab= values away with a replace.
  const [tab, setTabParam] = useEnumParam({ param: "tab", allowed: PROJECT_ROUTES, fallback: "generator" });
  const setTab = (next) => {
    hapticSelect();
    // Notices belong to the action that raised them: never carry a
    // stale "Turning your image into a video…" into another tab.
    // Handlers that set a notice after setTab still show theirs.
    setNotice("");
    setError("");
    setTabParam(next);
  };

  const [started,setStarted]=useState(tab!=="generator");
  const [playerMode,setPlayerMode]=useState(false);
  const [campaigns,setCampaigns]=useState([]);
  const [campaignId,setCampaignId]=useState("");
  const [draft,setDraft]=useState(null);
  const [projectRevision,setProjectRevision]=useState(0);
  const [videoDraft,setVideoDraft]=useState({});
  const [restoreVideo,setRestoreVideo]=useState(null);
  const [videoPrompt,setVideoPrompt]=useState({videoGoal:"",videoCategory:"",videoPrompt:""});
  const [tour,setTour]=useState(false);
  const viewportRef=useRef(null);
  const videoGenerateRef=useRef(null);
  const [items, setItems] = useState([]);
  const itemsRef = useRef([]);
  itemsRef.current = items;
  const [libraryOwnerId, setLibraryOwnerId] = useState(null);
  const ownerRef = useRef(undefined);
  const projectEpoch = useRef(0);
  const playbackEpoch = useRef(0);
  const captureProject = () => ({ owner: ownerRef.current, epoch: projectEpoch.current });
  const renderedEpoch=projectEpoch.current;
  const isCurrentProject = scope => scope.epoch === projectEpoch.current && scope.owner === ownerRef.current;
  function invalidateProject() {
    projectEpoch.current++;
    setBusy("");
    stopMix();
    stopTone();
    audioRef.current.buffers = new WeakMap();
    videoRef.current?.pause();
  }
  const [libraryRows, setLibraryRows] = useState([]);
  // Generator prompt lives here (controlled) so tab switches, editor
  // round-trips, remounts and session restore never lose it.
  const [imagePrompt, setImagePrompt] = useState({ title: "", description: "", style: "interstellar", exactCaption: "" });
  const [geminiIdea, setGeminiIdea] = useState("");
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [geminiMessage, setGeminiMessage] = useState("");
  const [geminiError, setGeminiError] = useState("");
  useEffect(() => {
    let live = true;
    const apply = (user) => {
      if (!live) return;
      const ownerId = user && !user.is_anonymous ? user.id : null;
      // Same owner (initial session, token refresh, re-login as the
      // same member): keep items and Editor selection exactly as they
      // are. Resetting here emptied the Editor after generation.
      if (ownerRef.current === ownerId) return;
      ownerRef.current = ownerId;
      invalidateProject();
      const scope = captureProject();
      setLibraryOwnerId(ownerId);
      setDraft(loadProject(localStorage,ownerId));
      setPlayerMode(false);setCampaignId("");setVideoPrompt({});setVideoDraft({});setRestoreVideo(null);setProjectRevision(x=>x+1);
      setImagePrompt({title:"",description:"",style:"interstellar",exactCaption:""});setCaption("");
      setGeneratedImage(null);setVideoFocusNonce(0);lastGeneratedRef.current=null;setGeminiIdea("");setGeminiMessage("");setGeminiError("");setGeminiBusy(false);setNotice("");setError("");setSelectedId("");setItems([]);setLibraryRows([]);stopMix();stopTone();setTracks({voice:null,music:null,effects:null});
      setStarted(Boolean(ownerId)&&tab!=="generator");
      if (!ownerId) setTour(false);
      setDonationCampaign(undefined);
      setCampaigns([]);
      if(ownerId){
        listOwnerCampaigns(authClient()).then(rows=>{if(live&&ownerRef.current===ownerId)setCampaigns(Array.isArray(rows)?rows:[])}).catch(()=>{});
        try{setTour(localStorage.getItem("ifund-media-tour:"+ownerId)!=="seen")}catch{}
      }

      if (!ownerId) {
        setItems([]);
        setSelectedId("");
        setLibraryRows([]);
        return;
      }
      const persisted = loadPersistedLibrary(ownerId);
      setItems((current) => dedupeStudioItems([...current, ...persisted]));
      // Restore the durable project snapshot: prompt, caption, and the
      // selected asset re-opened from its private-library row, so a
      // session expiry + re-login returns to the same Editor project.
      let snapshot = null;
      try { snapshot = parseProjectSnapshot(localStorage.getItem(studioProjectKey(ownerId))); } catch { snapshot = null; }
      const snapshotPrompt = snapshot?.prompt?.title || snapshot?.prompt?.description
        ? snapshot.prompt
        : snapshot?.selected?.promptDescription
          ? { title: snapshot.selected.promptTitle || "",
              description: snapshot.selected.promptDescription,
              style: snapshot.selected.promptStyle || "interstellar", exactCaption: "" }
          : null;
      if (snapshotPrompt)
        setImagePrompt((current) => mergePromptRestore(current, snapshotPrompt));
      if (snapshot?.caption)
        setCaption((current) => current || snapshot.caption);
      listMyMedia(authClient()).then(async (rows) => {
        if (!live || ownerRef.current !== ownerId) return;
        setLibraryRows(rows);
        const byId=new Map(rows.map(row=>[row.id,row]));
        setItems(prev=>prev.map(item=>byId.has(item.mediaId)?{...item,provenance:byId.get(item.mediaId).provenance||"uploaded",provenanceVerified:true}:item));
        const wanted = snapshot?.selected?.mediaId;
        if (!wanted || !isCurrentProject(scope)) return;
        const existing = itemsRef.current.find((entry) => entry.mediaId === wanted);
        if (existing) { setSelectedId(existing.id); return; }
        const row = rows.find((entry) => entry.id === wanted && !entry.deletion_requested_at);
        if (!row) return;
        try {
          const blob = await downloadMyMedia(authClient(), row);
          if (!live || !isCurrentProject(scope)) return;
          const file = new File([blob], row.file_name, { type: row.content_type });
          const rowPrompt = promptMetadataFromRow(row);
          const item = addItem({
            file, url: URL.createObjectURL(blob), name: row.file_name,
            kind: row.content_kind, mediaId: row.id,
            provenance: row.provenance || "uploaded",provenanceVerified:true,
            source: sourceForProvenance(row.provenance || "uploaded"),
            promptTitle: rowPrompt.title || snapshot.selected.promptTitle || "",
            promptDescription: rowPrompt.description || snapshot.selected.promptDescription || "",
            promptStyle: rowPrompt.style || snapshot.selected.promptStyle || "",
            sessionOnly: false,
          });
          if (rowPrompt.title || rowPrompt.description)
            setImagePrompt((current) => mergePromptRestore(current, rowPrompt));
          setSelectedId(item.id);
        } catch { /* asset stays in the Library; nothing is faked */ }
      }).catch(() => {});
    };
    let authRevision = 0;
    authClient().auth.getUser().then(({ data }) => { if (!authRevision) apply(data?.user); }).catch(() => { if (!authRevision) apply(null); });
    const { data } = authClient().auth.onAuthStateChange((event, session) => {
      authRevision++;
      if (event === "TOKEN_REFRESHED") return;
      apply(session?.user || null);
    });
    return () => { live = false; ownerRef.current = undefined; projectEpoch.current++; playbackEpoch.current++; data?.subscription?.unsubscribe(); };
    // addItem is a stable-enough helper defined below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selectedId, setSelectedId] = useState("");
  const [notice, setNotice] = useState("");
  const [caption, setCaption] = useState("");
  const [donationCampaign, setDonationCampaign] = useState(undefined);
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const lastGeneratedRef = useRef(null);
  // Generated image as the current project asset: handed to the unified
  // editor so it is already the video start frame; videoFocusNonce is
  // the "Turn into a video" jump to its Video tab.
  const [generatedImage, setGeneratedImage] = useState(null);
  const [videoFocusNonce, setVideoFocusNonce] = useState(0);

  // Editor state: crash-test lab look, real preview only.
  const [frameId, setFrameId] = useState("9:16");
  const [safeZone, setSafeZone] = useState(true);
  const [anchorX, setAnchorX] = useState("center");
  const [anchorY, setAnchorY] = useState("center");
  const [linkUrl, setLinkUrl] = useState("");
  const [viewing, setViewing] = useState({ brightness: 100, contrast: 100, saturation: 100, warmth: 0, grade: "none" });
  const [videoMeta, setVideoMeta] = useState(null);
  const videoRef = useRef(null);
  const framingRef = useRef(null);
  const exportAudioRef = useRef(null);
  const filter = useMemo(() => buildVideoFilter(viewing), [viewing]);
  const frame = frameForId(frameId);
  const frameNotes = platformNotesForFrame(frameId);
  const anchorPosition = anchorObjectPosition(anchorX, anchorY);

  // Audio state: three uploaded layers mixed in the browser.
  const [tracks, setTracks] = useState({ voice: null, music: null, effects: null });
  const [gains, setGains] = useState({ ...presetForId("balanced").gains });
  const [presetId, setPresetId] = useState("balanced");
  const [muted, setMuted] = useState({ voice: false, music: false, effects: false });
  const [soloed, setSoloed] = useState({ voice: false, music: false, effects: false });
  const [clarity, setClarityState] = useState(0);
  const [ducking, setDuckingState] = useState(false);
  const [customPresets, setCustomPresets] = useState(() => {
    try { return loadCustomPresets(localStorage.getItem(CUSTOM_PRESETS_KEY)); } catch { return []; }
  });
  const [presetName, setPresetName] = useState("");
  const [balance, setBalance] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [meter, setMeter] = useState({ peak: 0, rms: 0 });
  const [snapshotA, setSnapshotA] = useState(null);
  const [snapshotB, setSnapshotB] = useState(null);
  const [activeSnapshot, setActiveSnapshot] = useState("");
  const [toneId, setToneId] = useState("528");
  const [tonePlaying, setTonePlaying] = useState("");
  const audioRef = useRef({ ctx: null, master: null, analyser: null, panner: null, gainNodes: {}, sources: [], raf: 0, buffers: new WeakMap(), tone: null, voiceAnalyser: null, clarityFilter: null, duckFactor: 1, duckingEnabled: false, baseMusicGain: 0 });
  const spectrumRef = useRef(null);

  const selected = items.find((item) => item.id === selectedId) || null;
  const hasVisual=Boolean(selected && selected.kind !== "audio");
  const showPlayer=playerMode && hasVisual;
  const mode=projectMode(tab,selected?.kind);
  const editing=tab==="editor";
  function goMode(next){setPlayerMode(false);setStarted(true);setTab(next);viewportRef.current?.scrollTo({top:0});}
  function resetProject(next="image",campaign=""){
    invalidateProject();
    setSelectedId("");setImagePrompt({title:campaigns.find(c=>c.id===campaign)?.title||"", description:"", style:"interstellar",exactCaption:""});
    setCaption("");setGeneratedImage(null);setVideoFocusNonce(0);setVideoMeta(null);setCampaignId(campaign);setVideoPrompt({});setVideoDraft({});setRestoreVideo(null);
    setProjectRevision(x=>x+1);stopMix();stopTone();setTracks({voice:null,music:null,effects:null});
    setFrameId("9:16");setSafeZone(true);setAnchorX("center");setAnchorY("center");setViewing({brightness:100,contrast:100,saturation:100,warmth:0,grade:"none"});
    setGains({...presetForId("balanced").gains});setMuted({voice:false,music:false,effects:false});setSoloed({voice:false,music:false,effects:false});setPresetId("balanced");setClarityState(0);setDuckingState(false);setBalance(0);setSnapshotA(null);setSnapshotB(null);
    goMode(next);
  }
  async function startUpload(file){resetProject(kindForFile(file));const scope=captureProject();const item=await addUpload(file);if(!item||!isCurrentProject(scope))return;
    setSelectedId(item.id);if(item.kind==="audio"){setTracks({voice:item.file,music:null,effects:null});goMode("audio")}else goMode("editor");
  }
  async function continueProject(){
    if(!draft)return;
    resetProject(draft.editing?"editor":draft.mode,draft.campaignId);
    const scope=captureProject();
    setImagePrompt(draft.imagePrompt||imagePrompt);setCaption(draft.caption||"");
    setVideoPrompt(draft.promptFields||{});setRestoreVideo(draft.video||{});setVideoDraft(draft.video||{});
    const editor=draft.editor||{},audio=draft.audio||{};
    setFrameId(editor.frameId||"9:16");setSafeZone(editor.safeZone!==false);setAnchorX(editor.anchorX||"center");setAnchorY(editor.anchorY||"center");if(editor.viewing)setViewing(editor.viewing);
    if(audio.gains)setGains(audio.gains);if(audio.muted)setMuted(audio.muted);if(audio.soloed)setSoloed(audio.soloed);if(audio.presetId)setPresetId(audio.presetId);setClarityState(audio.clarity||0);setDuckingState(Boolean(audio.ducking));setBalance(audio.balance||0);setSnapshotA(audio.snapshotA||null);setSnapshotB(audio.snapshotB||null);
    const existing=itemsRef.current.find(i=>i.id===draft.selectedId||(draft.mediaId&&i.mediaId===draft.mediaId));
    if(existing)setSelectedId(existing.id);
    else if(draft.mediaId){
      const owner=ownerRef.current;
      try{
        const rows=await listMyMedia(authClient());if(!isCurrentProject(scope))return;const row=rows.find(r=>r.id===draft.mediaId&&!r.deletion_requested_at);
        if(!row)throw Error("Saved media is no longer in your library.");
        const blob=await downloadMyMedia(authClient(),row);
        if(ownerRef.current!==owner||!isCurrentProject(scope))return;
        const item=addItem({file:new File([blob],row.file_name,{type:row.content_type}),url:URL.createObjectURL(blob),name:row.file_name,kind:row.content_kind,mediaId:row.id,provenance:row.provenance||"uploaded",provenanceVerified:true,source:sourceForProvenance(row.provenance),sessionOnly:false});
        setSelectedId(item.id);
      }catch(e){if(isCurrentProject(scope))setError(e.message||"Your saved media could not be reopened. Choose it from Library.");}
    }
    if (!isCurrentProject(scope)) return;
    setNotice(draft.pendingMedia?"Draft settings reopened on this device. Reopen any session-only media or audio tracks.":"On-device draft reopened.");
  }
  function storeProject(){
    try{const snapshot=saveProject(localStorage,libraryOwnerId,{name:campaigns.find(c=>c.id===campaignId)?.title||selected?.name||"Media project",mode,editing,selectedId,mediaId:selected?.mediaId||"",campaignId,imagePrompt,caption,promptFields:videoPrompt,video:videoDraft,editor:{frameId,safeZone,anchorX,anchorY,viewing},audio:{gains,muted,soloed,presetId,clarity,ducking,balance,snapshotA,snapshotB},pendingMedia:Boolean(selected&&!selected.mediaId&&!selected.savedUrl||Object.values(tracks).some(Boolean)||[videoDraft.startFrame,videoDraft.endFrame,...(videoDraft.scenes||[]).map(scene=>scene.frame)].some(frame=>frame?.url))});
      setDraft(snapshot);setNotice("Draft saved on this device. Session-only files must be reopened.");
    }catch(e){setError(e.message||"Draft could not be saved.");}
  }
  const mixCheck = classifyMixLevel(meter);

  // Persist only what survives a reload: saved cover links and image data.
  // Video/audio bytes stay in this browser session and are labelled as such.
  useEffect(() => {
    const key = studioLibraryKey(libraryOwnerId);
    if (!key) return;
    try {
      const durable = items
        .filter((item) => item.savedUrl || item.dataUrl)
        .map((item) => ({ id: item.id, kind: item.kind, name: item.name, savedUrl: item.savedUrl || "", source: item.source, mediaId: item.mediaId || "", provenance: provenanceForItem(item), promptTitle: item.promptTitle || "", promptDescription: item.promptDescription || "", promptStyle: item.promptStyle || "", createdAt: item.createdAt, dataUrl: item.dataUrl || "" }));
      localStorage.setItem(key, JSON.stringify(durable));
    } catch {
      // Storage full or unavailable: session items still work; nothing is faked.
    }
  }, [items, libraryOwnerId]);

  // Durable project snapshot (selected asset identity + prompt +
  // caption) per owner, so session expiry/re-login restores the same
  // Editor project instead of an empty bench.
  const selectedForSnapshot = items.find((item) => item.id === selectedId) || null;
  useEffect(() => {
    const key = studioProjectKey(libraryOwnerId);
    if (!key) return;
    try {
      // Never clobber a saved non-empty prompt with an empty one:
      // owner resolving, a fresh mount, or the Library-Edit route
      // must not erase the generator prompt from the snapshot.
      const existing = parseProjectSnapshot(localStorage.getItem(key));
      localStorage.setItem(key, serializeProjectSnapshot({
        selected: selectedForSnapshot,
        prompt: promptForSnapshotWrite(imagePrompt, existing),
        caption: caption || existing?.caption || "",
      }));
    } catch { /* storage unavailable: session state still works */ }
    // selectedForSnapshot identity changes with items; snapshot fields are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryOwnerId, selectedId, selectedForSnapshot?.mediaId, imagePrompt, caption]);

  // Editor picker lists the private library too: refresh rows when
  // the Editor opens so newly saved media is pickable immediately.
  useEffect(() => {
    if (tab !== "editor" || !libraryOwnerId) return;
    let live = true;
    listMyMedia(authClient())
      .then((rows) => { if(live){setLibraryRows(rows);const byId=new Map(rows.map(row=>[row.id,row]));setItems(prev=>prev.map(item=>byId.has(item.mediaId)?{...item,provenance:byId.get(item.mediaId).provenance||"uploaded",provenanceVerified:true}:item));} })
      .catch(() => {});
    return () => { live = false; };
  }, [tab, libraryOwnerId]);

  // Custom presets are the member's own saved levels, kept in this browser.
  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // Storage full or unavailable: the built-in presets still work.
    }
  }, [customPresets]);

  useEffect(() => () => {
    const engine = audioRef.current;
    if (engine.raf) cancelAnimationFrame(engine.raf);
    for (const source of engine.sources) { try { source.stop(); } catch { /* already stopped */ } }
    if (engine.tone) {
      try { engine.tone.source.stop(); } catch { /* already stopped */ }
      try { engine.tone.gain.disconnect(); } catch { /* already disconnected */ }
    }
    if (engine.ctx) { try { void engine.ctx.close(); } catch { /* already closed */ } }
    const exportAudio = exportAudioRef.current;
    if (exportAudio?.ctx) { try { void exportAudio.ctx.close(); } catch { /* already closed */ } }
  }, []);

  // The File is kept in memory only (never persisted) so the Audio tab can
  // load an uploaded track without a second upload. Linked videos carry
  // embed/provider/sourceUrl instead of a File: they play from their
  // provider and are session-only by design.
  function addItem({ file, url, name, kind, source, savedUrl = "", sessionOnly = true, embed = false, provider = "", sourceUrl = "", mediaId = "", provenance = "", promptTitle = "", promptDescription = "", promptStyle = "", provenanceVerified = false }) {
    // An existing private-library row opens as itself: never a second
    // copy, never relabelled. Re-opening selects the same item.
    if (mediaId) {
      const existing = itemsRef.current.find((entry) => entry.mediaId === mediaId);
      if (existing) {
        const merged = {
          ...existing,
          file: existing.file || file || null,
          url: existing.url || url,
          provenance: provenanceVerified ? (provenance||"uploaded") : provenanceForItem(existing),
          provenanceVerified:provenanceVerified||existing.provenanceVerified||false,
          promptTitle: existing.promptTitle || promptTitle,
          promptDescription: existing.promptDescription || promptDescription,
          promptStyle: existing.promptStyle || promptStyle,
        };
        setItems((current) => dedupeStudioItems(current.map((entry) => (entry.id === existing.id ? merged : entry))));
        return merged;
      }
    }
    const item = {
      id: nextItemId(), file, kind, name, url, savedUrl, source, mediaId,
      promptTitle, promptDescription, promptStyle,
      provenance: provenance || provenanceForItem({ source, kind, mediaId }),provenanceVerified,
      sessionOnly, persisted: !sessionOnly, createdAt: Date.now(),
      embed, provider, sourceUrl,
    };
    setItems((current) => dedupeStudioItems([item, ...current]));
    return item;
  }

  // Open a private-library row in the Editor referencing the row
  // itself (mediaId + stored provenance), so Publish/start-frame use
  // the existing file instead of uploading a duplicate.
  async function openLibraryRow(row) {
    if (!row) return;
    const owner = ownerRef.current;
    const scope=captureProject();
    if (!owner) return;
    const rowPrompt = promptMetadataFromRow(row);
    if (rowPrompt.title || rowPrompt.description)
      setImagePrompt((current) => mergePromptRestore(current, rowPrompt));
    const existing = itemsRef.current.find((entry) => entry.mediaId === row.id);
    if (existing) {
      if (rowPrompt.description && !existing.promptDescription)
        setItems((current) => current.map((entry) => (entry.id === existing.id
          ? { ...entry, promptTitle: entry.promptTitle || rowPrompt.title,
              promptDescription: rowPrompt.description,
              promptStyle: entry.promptStyle || rowPrompt.style } : entry)));
      sendToEditor({ ...existing, promptDescription: existing.promptDescription || rowPrompt.description });
      return;
    }
    setError("");
    try {
      const blob = await downloadMyMedia(authClient(), row);
      if (ownerRef.current !== owner || !isCurrentProject(scope)) return;
      const file = new File([blob], row.file_name, { type: row.content_type });
      const item = addItem({
        file, url: URL.createObjectURL(blob), name: row.file_name,
        kind: row.content_kind, mediaId: row.id,
        provenance: row.provenance || "uploaded",provenanceVerified:true,
        source: sourceForProvenance(row.provenance),
        promptTitle: rowPrompt.title,
        promptDescription: rowPrompt.description,
        promptStyle: rowPrompt.style,
        sessionOnly: false,
      });
      sendToEditor(item);
    } catch (cause) {
      if(isCurrentProject(scope))setError(cause?.message || "That library item could not be opened.");
    }
  }

  async function addUpload(file, source = "uploaded") {
    if (!file) return null;
    const scope=captureProject();
    const kind = kindForFile(file);
    const url = URL.createObjectURL(file);
    const item = addItem({ file, url, name: file.name, kind, source });
    if (kind === "image") {
      const dataUrl = await readAsDataUrl(file);
      // Prefer the data URL as the item's address: the blob URL is owned by
      // the uploader and may be revoked, while the data URL survives.
      if (!isCurrentProject(scope)) return null;
      if (dataUrl) setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, dataUrl, url: dataUrl } : entry)));
    }
    return isCurrentProject(scope) ? item : null;
  }

  // Import a public video from a link for preview: YouTube / Vimeo play
  // from their privacy-safe embed, and IFund public video links play
  // directly. Only approved links are accepted — anything else is refused
  // with an honest reason, never fetched or embedded. Linked videos are
  // session-only: they have no file here, so frame stills and graded
  // export need an uploaded file instead.
  async function importVideoFromLink() {
    const value = linkUrl.trim();
    if (!value || busy) return;
    setBusy("import-link"); setError(""); setNotice("");
    try {
      const found = videoFromUrl(value, { directSources: publicMediaDirectSources(window.location.origin) });
      if (!found) throw new Error("That link is not a YouTube, Vimeo or IFund public video link. Upload the video file instead.");
      const item = addItem({
        file: null, url: found.src, name: `${found.provider} video`, kind: "video",
        source: "linked", sessionOnly: true,
        embed: found.type !== "direct", provider: found.provider, sourceUrl: found.url,
      });
      setSelectedId(item.id);
      setVideoMeta(null);
      setLinkUrl("");
      setNotice(found.type === "direct"
        ? "Video link added — it plays here from its public link."
        : `${found.provider} video added for preview. It plays from ${found.provider}. Frame stills and graded export need an uploaded file.`);
    } catch (cause) {
      setError(cause?.message || "That video link could not be added.");
    } finally {
      setBusy("");
    }
  }

  async function deleteStoredCover(item){
    if(!item?.savedUrl||busy)return;
    if(!window.confirm("Permanently delete this saved cover image from IFund storage? Campaigns using it must be updated first."))return;
    setBusy("delete-cover");setError("");setNotice("");
    try{
      await deleteCampaignCover(authClient(),item.savedUrl);
      setItems(current=>current.flatMap(entry=>{
        if(entry.savedUrl!==item.savedUrl)return [entry];
        if(!entry.file&&!entry.dataUrl)return [];
        return [{...entry,savedUrl:"",sessionOnly:true,persisted:false}];
      }));
      setNotice("Stored image deleted from R2. Campaign images in use are protected.");
    }catch(error){setError(error?.message||"Stored image deletion was not verified.");}
    finally{setBusy("");}
  }
  function removeItem(id) {
    setItems((current) => {
      const target = current.find((entry) => entry.id === id);
      if (target?.url?.startsWith("blob:")) URL.revokeObjectURL(target.url);
      return current.filter((entry) => entry.id !== id);
    });
    if (selectedId === id) setSelectedId("");
  }

  function sendToEditor(item) {
    if (!item) return;
    setSelectedId(item.id);
    setVideoMeta(null);
    setTab("editor");
  }

  // The Editor tab's Edit button re-asserts the bench: it brings the
  // Platform Framing controls into view and focuses the first one, so the
  // loaded item can be framed without scrolling to find the controls.
  // It never saves and never changes the original file.
  function focusFraming() {
    const fieldset = framingRef.current;
    if (!fieldset) return;
    // Framing now lives in a folded stage card — open it before focusing.
    const card = fieldset.closest("details");
    if (card) card.open = true;
    fieldset.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const first = fieldset.querySelector("button, input, select");
    if (first) first.focus();
  }

  // In-studio Gemini prompt assist (text only): Gemini writes a stronger
  // image prompt from the member's own words and it fills the Generator
  // description field for review — Gemini never generates the image here
  // (image generation stays on the IFund generator; Gemini image is
  // bring-your-own-key only), and no API key is asked for in the studio.
  async function runGeminiPromptAssist() {
    const owner = ownerRef.current;
    if (!owner) return;
    if (geminiBusy) return;
    if (!geminiIdea.trim()) {
      setGeminiError("Describe your idea in your own words first.");
      return;
    }
    setGeminiBusy(true); setGeminiError(""); setGeminiMessage("");
    try {
      const result = await generateWithGemini(
        { kind: "text",
          prompt: "Write one vivid image-generation prompt for a fundraising campaign visual based on this idea. Reply with only the prompt text, no preamble, no list of options. Idea: " + geminiIdea.trim() },
        { getToken: async () => {
            const { data, error: sessionError } = await authClient().auth.getSession();
            if (sessionError || !data?.session?.access_token || data.session.user?.id !== owner || ownerRef.current !== owner)
              throw new Error("Sign in again, then return here to use Gemini.");
            return data.session.access_token;
          } },
      );
      if (ownerRef.current !== owner) return;
      const text = typeof result?.text === "string" ? result.text.trim() : "";
      if (!text) throw new Error("Gemini returned no text. Try rewording your idea.");
      setImagePrompt((current) => ({ ...current, description: text }));
      setGeminiMessage("Gemini filled the image description in the Image tab below — review or edit it, then Generate. Gemini wrote text only; the image itself is made by the IFund generator." +
        (result.quotaNote ? " " + result.quotaNote : ""));
    } catch (cause) {
      if (ownerRef.current !== owner) return;
      setGeminiError(isQuotaError(cause)
        ? geminiErrorText(cause) + " Your idea is still here — try again later, or write the description yourself in the Image tab."
        : geminiErrorText(cause));
    } finally {
      if (ownerRef.current === owner) setGeminiBusy(false);
    }
  }

  // --- Generator wiring: AI Image Studio stays the only image generator. ---
  function handleArtworkReady({ file, url, kind, prompt }) {
    if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;
    if (!file || !url) return;
    const item = addItem({ file, url, name: file.name || "Generated artwork", kind: "image", source: "generated", provenance: kind === "improved" ? "uploaded" : "ifund-image",
      promptTitle: prompt?.title || imagePrompt.title,
      promptDescription: prompt?.description || imagePrompt.description,
      promptStyle: prompt?.style || imagePrompt.style });
    lastGeneratedRef.current = { id: item.id, file };
    readAsDataUrl(file).then((dataUrl) => {
      if (dataUrl) setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, dataUrl, url: dataUrl } : entry)));
    });
    // Owner directive 2026-12-20: a generated image must render in the
    // media player/editor, not only save to the library. It opens in
    // the Editor as the selected project asset immediately; the
    // Generator panel stays mounted (hidden) so the prompt and
    // settings are intact when the member goes back.
    setSelectedId(item.id);
    setVideoMeta(null);
    setStarted(true);setTab("editor");
    setNotice("Artwork generated and opened in the Editor. Private-library save is being checked.");
  }

  // Auto-save receipt: attach the private-library row to the studio
  // item and hand the still to the unified project as its start frame.
  function handleArtworkStored({ mediaId, file, kind, prompt, provenance }) {
    if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;
    if (!mediaId) return;
    const targetId = lastGeneratedRef.current?.id;
    setItems((current) => current.map((entry) =>
      (entry.id === targetId || entry.file === file ? { ...entry, mediaId, provenance: provenance || "uploaded", provenanceVerified:true, sessionOnly: false } : entry)));
    setGeneratedImage({ nonce: Date.now(), ownerId: ownerRef.current, mediaId, file,
      fileName: file?.name || "Generated artwork",
      description: prompt?.description || imagePrompt.description,
      title: prompt?.title || imagePrompt.title,
      style: prompt?.style || imagePrompt.style,
      provenance: provenance || "uploaded" });
    setNotice("Artwork saved to your private media library.");
  }

  // One action from the Editor/player: this image becomes the video
  // start frame in the unified project and its Video tab opens.
  async function turnIntoVideo(item) {
    if (!item || item.kind !== "image") return;
    const scope=captureProject();
    setSelectedId(item.id);
    let file = item.file || null;
    if (!item.mediaId && !file && (item.dataUrl || item.url)) {
      // Persisted studio items keep bytes as a data URL, not a File:
      // rehydrate so the start frame is real, never claimed empty.
      try {
        const response = await fetch(item.dataUrl || item.url);
        const blob = await response.blob();
        file = new File([blob], item.name || "studio-image.jpg", { type: blob.type || "image/jpeg" });
      } catch { file = null; }
    }
    if (!isCurrentProject(scope)) return;
    if (!item.mediaId && !file) {
      setError("This image cannot be loaded as a start frame from this session. Download it, then pick it from your library stills in the Generator Image tab.");
      return;
    }
    setError("");
    setGeneratedImage({ nonce: Date.now(), ownerId: scope.owner, mediaId: item.mediaId || "",
      file, fileName: item.name || "Generated artwork",
      url: item.dataUrl || item.url || "",
      description: descriptionForTurnIntoVideo(item, imagePrompt, lastGeneratedRef.current?.id),
      title: item.promptTitle || "",
      style: item.promptStyle || "",
      provenance: provenanceForItem(item) });
    setVideoFocusNonce((current) => current + 1);
    setTab("video");
    setNotice("Turning your image into a video — it is loaded as the start frame. Describe how it should move, then Generate.");
  }

  function handleArtworkSaved(savedUrl) {
    if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;
    if (!savedUrl) return;
    const targetId = lastGeneratedRef.current?.id;
    setItems((current) => {
      const target = targetId ? current.find((entry) => entry.id === targetId) : current.find((entry) => entry.kind === "image" && !entry.savedUrl);
      if (!target) return current;
      return current.map((entry) => (entry.id === target.id ? { ...entry, savedUrl, sessionOnly: false, persisted: true } : entry));
    });
    setNotice("Cover link saved to IFund cover storage and added to your Studio Library.");
  }

  async function saveItemToCoverStorage(item) {
    if (!item || item.kind !== "image" || busy) return;
    const scope=captureProject();
    if(!scope.owner)return;
    setBusy("save-cover"); setError(""); setNotice("");
    try {
      let file = item.file || null;
      if (!file && item.dataUrl) {
        const response = await fetch(item.dataUrl);
        const blob = await response.blob();
        file = new File([blob], item.name || "studio-image.jpg", { type: blob.type || "image/jpeg" });
      } else if (!file && item.url && !item.url.startsWith("blob:")) {
        const response = await fetch(item.url);
        const blob = await response.blob();
        file = new File([blob], item.name || "studio-image.jpg", { type: blob.type || "image/jpeg" });
      }
      if (!file) {
        throw new Error("This image lives only in this browser session. Download it first, then upload it from the Editor to save it.");
      }
      if(!isCurrentProject(scope))return;
      const savedUrl = await uploadCampaignCover(authClient(), file, {expectedOwnerId:scope.owner});
      if(!isCurrentProject(scope))return;
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, savedUrl, sessionOnly: false, persisted: true } : entry)));
      setNotice("Saved to IFund cover storage. The link is ready in the Publish tab.");
      hapticSuccess();
    } catch (cause) {
      if(isCurrentProject(scope)){hapticWarn();setError(cause?.message || "The image could not be saved.");}
    } finally {
      if(isCurrentProject(scope))setBusy("");
    }
  }

  async function saveSelectedVideoForSoundtrack() {
    if (!selected || selected.kind!=="video" || selected.mediaId || !selected.file || busy) return;
    const scope=captureProject();
    if(!scope.owner)return;
    setBusy("save-video");setError("");
    try {
      const saved=await uploadMyMedia(authClient(), selected.file, {expectedOwnerId:scope.owner});
      if(!isCurrentProject(scope))return;
      setItems(current=>current.map(item=>item.id===selected.id?{...item,mediaId:saved.id,provenance:saved.provenance||"uploaded",provenanceVerified:true,sessionOnly:false}:item));
      setNotice("Video saved. Choose a soundtrack for it below.");
    }catch(cause){if(isCurrentProject(scope))setError(cause?.message||"The video could not be saved.");}
    finally{if(isCurrentProject(scope))setBusy("");}
  }

  // --- Editor: frame still export (real render of the current preview). ---
  async function downloadFrameStill() {
    if (!selected || busy) return;
    const scope=captureProject();
    setBusy("frame"); setError(""); setNotice("");
    try {
      const [widthRatio, heightRatio] = frame.aspect.split("/").map(Number);
      const width = 1080;
      const height = Math.round((width * heightRatio) / widthRatio);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare a frame still.");
      context.filter = filter;
      const drawCover = (sourceWidth, sourceHeight, draw) => {
        const { sx, sy, sw, sh } = cropOffsets({
          sourceWidth, sourceHeight, targetAspect: width / height, anchorX, anchorY,
        });
        draw(sx, sy, sw, sh);
      };
      if (selected.kind === "video") {
        const video = videoRef.current;
        if (!video || !video.videoWidth) throw new Error("Load a video and let it play a frame before downloading a still.");
        drawCover(video.videoWidth, video.videoHeight, (sx, sy, sw, sh) => context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height));
      } else if (selected.kind === "image") {
        const image = new Image();
        image.src = selected.url;
        await image.decode();
        drawCover(image.naturalWidth, image.naturalHeight, (sx, sy, sw, sh) => context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height));
      } else {
        throw new Error("Frame stills are available for video and image items.");
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("The frame still could not be rendered.");
      if(!isCurrentProject(scope))return;
      downloadBlob(blob, `ifund-frame-${frameId.replace(":", "x")}.jpg`);
      setNotice(`Frame still downloaded at ${frameId} with the current viewing settings applied. The original file is unchanged.`);
      hapticSuccess();
    } catch (cause) {
      hapticWarn();
      if(isCurrentProject(scope))setError(cause?.message || "The frame still could not be downloaded.");
    } finally {
      if(isCurrentProject(scope))setBusy("");
    }
  }

  // --- Editor: graded video export (current look baked into the clip). ---
  // The preview is re-drawn frame by frame onto a canvas with the same
  // filter string, recorded in real time with the clip's own sound, and
  // downloaded as a WebM. The original file is never changed. Linked
  // (embedded) videos have no playable file here, so they cannot be
  // exported — the button is not shown for them. A browser without
  // MediaRecorder or canvas filters gets an honest refusal, not a
  // silent ungraded file.
  async function downloadGradedVideo() {
    if (!selected || selected.kind !== "video" || selected.embed || busy) return;
    const scope=captureProject();
    setBusy("graded-video"); setError(""); setNotice("");
    const video = videoRef.current;
    let raf = 0;
    let recorder = null;
    try {
      if (!video || !video.videoWidth) throw new Error("Load a video and let it play a frame before exporting it.");
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("This video has no playable length to export.");
      if (video.duration > 120) throw new Error("Clips longer than 2 minutes cannot be exported in the browser. Download a frame still or the original file instead.");
      if (typeof MediaRecorder === "undefined") throw new Error("This browser cannot record a graded video. Download a frame still instead.");
      const mimeType = pickRecorderMimeType(MediaRecorder.isTypeSupported?.bind(MediaRecorder));
      if (!mimeType) throw new Error("This browser cannot record a graded video. Download a frame still instead.");
      const [widthRatio, heightRatio] = frame.aspect.split("/").map(Number);
      const width = 1080;
      const height = Math.round((width * heightRatio) / widthRatio);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context || !("filter" in context)) throw new Error("This browser cannot bake the viewing settings into a video. Download a frame still instead.");
      context.filter = filter;
      const stream = canvas.captureStream(30);
      // Route the clip's sound into the recording. A media element can
      // only be captured once, so the routing is kept for the session and
      // rebuilt only when the preview switches to a different element.
      let exportAudio = exportAudioRef.current;
      if (!exportAudio || exportAudio.element !== video) {
        if (exportAudio?.ctx) { try { void exportAudio.ctx.close(); } catch { /* already closed */ } }
        exportAudio = null;
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
          try {
            const ctx = new AudioContextClass();
            const source = ctx.createMediaElementSource(video);
            const destination = ctx.createMediaStreamDestination();
            source.connect(destination);
            source.connect(ctx.destination);
            exportAudio = { ctx, source, destination, element: video };
            exportAudioRef.current = exportAudio;
          } catch { /* the video exports without its sound if audio routing fails */ }
        }
      }
      if (exportAudio?.destination) {
        for (const track of exportAudio.destination.stream.getAudioTracks()) stream.addTrack(track);
      }
      const chunks = [];
      recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
      let exportError = null;
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = () => reject(new Error("The graded video could not be recorded."));
      });
      const stopRecording = () => { try { recorder.stop(); } catch { /* already stopped */ } };
      const onPaused = () => {
        // A natural end also pauses the element — only a real mid-clip
        // pause is an export failure.
        if (video.ended) return;
        exportError = new Error("The export stopped because the video was paused. Press play and export again from the start.");
        stopRecording();
      };
      const onEnded = () => stopRecording();
      video.addEventListener("ended", onEnded, { once: true });
      video.addEventListener("pause", onPaused);
      const drawFrame = () => {
        const { sx, sy, sw, sh } = cropOffsets({
          sourceWidth: video.videoWidth, sourceHeight: video.videoHeight,
          targetAspect: width / height, anchorX, anchorY,
        });
        context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
        if (!video.ended && !video.paused) raf = requestAnimationFrame(drawFrame);
      };
      try {
        video.muted = false;
        video.volume = 1;
        video.currentTime = 0;
        await video.play();
        if(!isCurrentProject(scope)){video.pause();return;}
        recorder.start(250);
        raf = requestAnimationFrame(drawFrame);
        const watchdog = window.setTimeout(stopRecording, Math.ceil(video.duration * 1000) + 15000);
        await finished;
        window.clearTimeout(watchdog);
      } finally {
        video.removeEventListener("ended", onEnded);
        video.removeEventListener("pause", onPaused);
      }
      if(!isCurrentProject(scope))return;
      if (exportError) throw exportError;
      const blob = new Blob(chunks, { type: "video/webm" });
      if (!blob.size) throw new Error("The graded video came out empty. Download a frame still instead.");
      downloadBlob(blob, gradedExportFilename(frameId));
      setNotice(`Graded video downloaded at ${frameId} with the current viewing settings applied. The original file is unchanged.`);
    } catch (cause) {
      if(isCurrentProject(scope))setError(cause?.message || "The graded video could not be exported.");
      try { video?.pause(); } catch { /* already paused */ }
    } finally {
      if (raf) cancelAnimationFrame(raf);
      if(isCurrentProject(scope))setBusy("");
    }
  }

  function downloadOriginal(item) {
    if (!item) return;
    const anchor = document.createElement("a");
    anchor.href = item.url;
    anchor.download = item.name || "ifund-media";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  // --- Audio: real Web Audio mixing, metering and test tones. ---
  function ensureAudioEngine(mutedState = muted, soloedState = soloed) {
    const engine = audioRef.current;
    if (!engine.ctx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error("This browser does not support the Web Audio API, so audio mixing is unavailable here.");
      engine.ctx = new AudioContextClass();
      engine.master = engine.ctx.createGain();
      engine.analyser = engine.ctx.createAnalyser();
      engine.analyser.fftSize = 2048;
      engine.panner = engine.ctx.createStereoPanner();
      engine.master.connect(engine.analyser);
      engine.analyser.connect(engine.panner);
      engine.panner.connect(engine.ctx.destination);
      engine.gainNodes = {};
      for (const layer of AUDIO_LAYERS) {
        const node = engine.ctx.createGain();
        node.gain.value = effectiveGains({ gains, muted: mutedState, soloed: soloedState })[layer.id] ?? 0;
        if (layer.id === "voice") {
          // Voice chain: gain -> clarity filter -> voice analyser -> master.
          // The analyser measures the voice alone so the music can soften
          // under it; the filter is the one voice-clarity control.
          const params = clarityFilterParams(clarity);
          const filterNode = engine.ctx.createBiquadFilter();
          filterNode.type = params.type;
          filterNode.frequency.value = params.frequency;
          filterNode.Q.value = params.q;
          filterNode.gain.value = params.gain;
          const voiceAnalyser = engine.ctx.createAnalyser();
          voiceAnalyser.fftSize = 1024;
          node.connect(filterNode);
          filterNode.connect(voiceAnalyser);
          voiceAnalyser.connect(engine.master);
          engine.clarityFilter = filterNode;
          engine.voiceAnalyser = voiceAnalyser;
        } else {
          node.connect(engine.master);
        }
        engine.gainNodes[layer.id] = node;
      }
      engine.baseMusicGain = effectiveGains({ gains, muted: mutedState, soloed: soloedState }).music ?? 0;
      engine.duckFactor = 1;
      engine.duckingEnabled = ducking;
    }
    return engine;
  }

  function applyGains(next, engine = audioRef.current, mutedState = muted, soloedState = soloed) {
    if (!engine.ctx) return;
    const effective = effectiveGains({ gains: next, muted: mutedState, soloed: soloedState });
    engine.baseMusicGain = effective.music ?? 0;
    for (const layer of AUDIO_LAYERS) {
      const node = engine.gainNodes[layer.id];
      if (!node) continue;
      // The music node carries the live ducking multiplier on top of its
      // level while ducking is on; every other layer plays its level.
      const value = layer.id === "music"
        ? (effective.music ?? 0) * (engine.duckingEnabled ? (engine.duckFactor ?? 1) : 1)
        : (effective[layer.id] ?? 0);
      node.gain.setTargetAtTime(value, engine.ctx.currentTime, 0.03);
    }
  }

  // While the mix plays, measure the voice alone: when someone is
  // speaking, the music softens to about a third, and returns when the
  // voice stops. Live playback only — the exported file uses the levels.
  function updateDucking() {
    const engine = audioRef.current;
    if (!engine.ctx || !engine.duckingEnabled || !engine.voiceAnalyser || !engine.gainNodes.music) return;
    const time = new Float32Array(engine.voiceAnalyser.fftSize);
    engine.voiceAnalyser.getFloatTimeDomainData(time);
    let sum = 0;
    for (const sample of time) sum += sample * sample;
    const factor = duckFactorForVoiceLevel(Math.sqrt(sum / time.length), true);
    if (factor === engine.duckFactor) return;
    engine.duckFactor = factor;
    engine.gainNodes.music.gain.setTargetAtTime(
      (engine.baseMusicGain ?? 0) * factor, engine.ctx.currentTime, 0.05);
  }

  async function decodeTrack(file) {
    const engine = ensureAudioEngine();
    const cache=engine.buffers;
    if (cache.has(file)) return cache.get(file);
    const bytes = await file.arrayBuffer();
    const buffer = await engine.ctx.decodeAudioData(bytes);
    cache.set(file, buffer);
    return buffer;
  }

  function stopSources() {
    const engine = audioRef.current;
    if (engine.raf) cancelAnimationFrame(engine.raf);
    engine.raf = 0;
    for (const source of engine.sources) { try { source.stop(); } catch { /* already stopped */ } }
    engine.sources = [];
  }

  function drawSpectrum() {
    const engine = audioRef.current;
    const canvas = spectrumRef.current;
    if (!engine.analyser || !canvas) return;
    const frequency = new Uint8Array(engine.analyser.frequencyBinCount);
    engine.analyser.getByteFrequencyData(frequency);
    const time = new Float32Array(engine.analyser.fftSize);
    engine.analyser.getFloatTimeDomainData(time);
    let peak = 0; let sum = 0;
    for (const sample of time) { peak = Math.max(peak, Math.abs(sample)); sum += sample * sample; }
    setMeter({ peak, rms: Math.sqrt(sum / time.length) });
    const context = canvas.getContext("2d");
    if (context) {
      const width = canvas.width; const height = canvas.height;
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#0b0f1e";
      context.fillRect(0, 0, width, height);
      const bars = 48;
      const step = Math.floor(frequency.length / bars);
      for (let i = 0; i < bars; i += 1) {
        const value = frequency[i * step] / 255;
        const barHeight = Math.max(2, value * height);
        context.fillStyle = value > 0.8 ? "#facc15" : "#2dd4bf";
        context.fillRect((width / bars) * i + 1, height - barHeight, width / bars - 2, barHeight);
      }
    }
    updateDucking();
    engine.raf = requestAnimationFrame(drawSpectrum);
  }

  async function playMix({ keepSnapshot = false, mutedOverride, soloedOverride } = {}) {
    const scope=captureProject();
    const playback=++playbackEpoch.current;
    const active=()=>isCurrentProject(scope)&&playback===playbackEpoch.current;
    stopSources();
    setError(""); setNotice("");
    try {
      // Overrides exist so "Listen alone" can start playback with the
      // solo it just set, before React has flushed the state update.
      const engine = ensureAudioEngine(mutedOverride ?? muted, soloedOverride ?? soloed);
      if (engine.ctx.state === "suspended") await engine.ctx.resume();
      if(!active())return;
      engine.duckFactor = 1;
      const loaded = [];
      for (const layer of AUDIO_LAYERS) {
        const file = tracks[layer.id];
        if (!file) continue;
        const buffer = await decodeTrack(file);
        if(!active())return;
        loaded.push({layer,buffer});
      }
      if (!loaded.length) throw new Error("Add at least one audio file — voice, music, or effects — before playing the mix.");
      const startAt=engine.ctx.currentTime+0.03;
      for(const {layer,buffer} of loaded){
        const source = engine.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(engine.gainNodes[layer.id]);
        source.start(startAt);
        engine.sources.push(source);
      }
      engine.panner.pan.value = balance;
      applyGains(gains, engine, mutedOverride ?? muted, soloedOverride ?? soloed);
      setPlaying(true);
      if (!keepSnapshot) setActiveSnapshot("");
      drawSpectrum();
    } catch (cause) {
      // A stale play request must not stop a newer mix.
      if(!active())return;
      stopSources();
      setPlaying(false);
      setError(cause?.message || "The mix could not be played.");
    }
  }

  function stopMix() {
    playbackEpoch.current++;
    stopSources();
    setPlaying(false);
    setMeter({ peak: 0, rms: 0 });
    audioRef.current.duckFactor = 1;
  }

  function applyPreset(preset) {
    hapticSelect();
    setPresetId(preset.id);
    setGains({ ...preset.gains });
    setActiveSnapshot("");
    applyGains(preset.gains);
  }

  function setLayerGain(layerId, value) {
    const next = { ...gains, [layerId]: value };
    setGains(next);
    setPresetId("");
    setActiveSnapshot("");
    applyGains(next);
  }

  // Solo / mute / audition: hearing one layer alone, or silencing one.
  // The level sliders stay where they were — mute and solo only change
  // what is heard, never the saved levels.
  function toggleMute(layerId) {
    const next = { ...muted, [layerId]: !muted[layerId] };
    setMuted(next);
    applyGains(gains, audioRef.current, next, soloed);
  }

  function toggleSolo(layerId) {
    const next = { ...soloed, [layerId]: !soloed[layerId] };
    setSoloed(next);
    applyGains(gains, audioRef.current, muted, next);
  }

  function auditionLayer(layerId) {
    if (!tracks[layerId]) {
      setError(`Add a ${layerId} file first, then listen to it alone.`);
      return;
    }
    const nextSolo = { voice: false, music: false, effects: false, [layerId]: true };
    const nextMuted = { voice: false, music: false, effects: false };
    setSoloed(nextSolo);
    setMuted(nextMuted);
    applyGains(gains, audioRef.current, nextMuted, nextSolo);
    setError("");
    setNotice(`Listening to the ${layerId} track alone. Solo another track, or turn solo off, to hear the mix again.`);
    if (!playing) void playMix({ mutedOverride: nextMuted, soloedOverride: nextSolo });
  }

  function setClarity(value) {
    const next = Math.max(-6, Math.min(6, Number(value) || 0));
    setClarityState(next);
    const filterNode = audioRef.current.clarityFilter;
    const engine = audioRef.current;
    if (filterNode && engine.ctx) filterNode.gain.setTargetAtTime(next, engine.ctx.currentTime, 0.03);
  }

  function setDucking(enabled) {
    setDuckingState(enabled);
    const engine = audioRef.current;
    engine.duckingEnabled = enabled;
    if (!enabled) {
      engine.duckFactor = 1;
      applyGains(gains);
    }
  }

  function saveCurrentPreset() {
    const valid = validateCustomPreset({ name: presetName, gains });
    if (!valid) {
      setError("Name the preset (1 to 40 characters) before saving the current levels.");
      return;
    }
    setCustomPresets((current) => saveCustomPreset(current, valid));
    setPresetName("");
    setError("");
    setNotice(`Preset “${valid.name}” saved in this browser.`);
  }

  function applyCustomPreset(preset) {
    setGains({ ...preset.gains });
    setPresetId("");
    setActiveSnapshot("");
    applyGains(preset.gains);
    setNotice(`Preset “${preset.name}” applied.`);
  }

  function removeCustomPreset(preset) {
    setCustomPresets((current) => deleteCustomPreset(current, preset.name));
    setNotice(`Preset “${preset.name}” removed from this browser.`);
  }

  // Export the finished mix as a WAV file: the live mix is rendered
  // offline with the current levels, balance and voice clarity, then
  // encoded as 16-bit PCM. Music-softening under voice is a live
  // playback setting and is not baked into the file. Nothing is uploaded.
  async function downloadMix() {
    if (busy) return;
    const scope=captureProject();
    setBusy("export-mix"); setError(""); setNotice("");
    try {
      const loaded = AUDIO_LAYERS.filter((layer) => tracks[layer.id]);
      if (!loaded.length) throw new Error("Add at least one audio file — voice, music, or effects — before exporting the mix.");
      const sampleRate = 44100;
      const buffers = {};
      for (const layer of loaded) buffers[layer.id] = await decodeTrack(tracks[layer.id]);
      const duration = Math.max(...loaded.map((layer) => buffers[layer.id].duration));
      if (!duration || !Number.isFinite(duration)) throw new Error("The mix has no playable length to export.");
      if (duration > 600) throw new Error("Mixes longer than 10 minutes cannot be exported in the browser.");
      const OfflineClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OfflineClass) throw new Error("This browser cannot render a mix file. Play the mix here instead.");
      const offline = new OfflineClass(2, Math.ceil(sampleRate * duration), sampleRate);
      const master = offline.createGain();
      const panner = offline.createStereoPanner();
      panner.pan.value = balance;
      master.connect(panner);
      panner.connect(offline.destination);
      const effective = effectiveGains({ gains, muted, soloed });
      for (const layer of loaded) {
        const source = offline.createBufferSource();
        source.buffer = buffers[layer.id];
        const gain = offline.createGain();
        gain.gain.value = effective[layer.id] ?? 0;
        source.connect(gain);
        if (layer.id === "voice") {
          const params = clarityFilterParams(clarity);
          const filterNode = offline.createBiquadFilter();
          filterNode.type = params.type;
          filterNode.frequency.value = params.frequency;
          filterNode.Q.value = params.q;
          filterNode.gain.value = params.gain;
          gain.connect(filterNode);
          filterNode.connect(master);
        } else {
          gain.connect(master);
        }
        source.start();
      }
      const rendered = await offline.startRendering();
      const bytes = encodeWavPCM16({
        channels: [rendered.getChannelData(0), rendered.getChannelData(1)],
        sampleRate,
      });
      if(!isCurrentProject(scope))return;
      downloadBlob(new Blob([bytes], { type: "audio/wav" }), "ifund-mix.wav");
      setNotice("Mix downloaded as a WAV file with the current levels, balance, and voice clarity applied. The live mix is unchanged.");
    } catch (cause) {
      if(isCurrentProject(scope))setError(cause?.message || "The mix could not be exported.");
    } finally {
      if(isCurrentProject(scope))setBusy("");
    }
  }

  function listenSnapshot(which) {
    const snapshot = which === "A" ? snapshotA : snapshotB;
    if (!snapshot) { setError(`Save a ${which} mix first, then listen to compare it.`); return; }
    setGains({ ...snapshot });
    setActiveSnapshot(which);
    applyGains(snapshot);
    if (!playing) void playMix({ keepSnapshot: true });
  }

  function playTone(kind) {
    try {
      const engine = ensureAudioEngine();
      if (engine.ctx.state === "suspended") void engine.ctx.resume();
      stopTone();
      const gain = engine.ctx.createGain();
      gain.gain.value = 0.12;
      gain.connect(engine.ctx.destination);
      let source;
      if (kind === "noise") {
        const length = engine.ctx.sampleRate * 2;
        const buffer = engine.ctx.createBuffer(length, 1, engine.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let last = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          data[i] = last * 3.5;
        }
        source = engine.ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
      } else {
        source = engine.ctx.createOscillator();
        source.type = "sine";
        source.frequency.value = toneForId(toneId).frequency;
      }
      source.connect(gain);
      source.start();
      engine.tone = { source, gain };
      setTonePlaying(kind);
    } catch (cause) {
      setError(cause?.message || "The test tone could not be played.");
    }
  }

  function stopTone() {
    const engine = audioRef.current;
    if (engine.tone) {
      try { engine.tone.source.stop(); } catch { /* already stopped */ }
      try { engine.tone.gain.disconnect(); } catch { /* already disconnected */ }
      engine.tone = null;
    }
    setTonePlaying("");
  }

  function loadAudioItem(item) {
    if (!item?.file) {
      setError("That audio file lives only in its original upload. Upload it again in the Audio tab to mix it.");
      return;
    }
    const empty = AUDIO_LAYERS.find((layer) => !tracks[layer.id]);
    if (!empty) {
      setError("All three layers are already loaded. Clear a layer in the Audio tab first, then load this file.");
      return;
    }
    setTracks((current) => ({ ...current, [empty.id]: item.file }));
    setError("");
    setNotice(`${item.name} loaded as the ${empty.label} track. Move it to another layer by uploading it there instead.`);
    setTab("audio");
  }

  // Generated content links to the owner's donation page: resolve it once
  // for publish captions. An explicit ?donationCampaign=<id> (from the
  // donation-page generator's "Create content for it") wins when that
  // campaign is in the owner's own list; otherwise newest active, else
  // newest draft. Someone else's id never links.
  const [searchParams] = useSearchParams();
  const explicitDonationCampaignId = searchParams.get("donationCampaign") || "";
  useEffect(() => {
    let active = true;
    if (!libraryOwnerId) { setDonationCampaign(null); return; }
    const owner = libraryOwnerId;
    listOwnerCampaigns(authClient())
      .then(rows => { if (active && ownerRef.current === owner)
        setDonationCampaign(pickDonationCampaign(rows, campaignId || explicitDonationCampaignId)); })
      .catch(() => { if (active) setDonationCampaign(null); });
    return () => { active = false; };
  }, [explicitDonationCampaignId, libraryOwnerId, campaignId]);
  const donationUrl = donationCampaign
    ? donationPageUrl(window.location.origin, donationCampaign.id) : "";
  // The composer caption itself carries the donation link exactly once:
  // prefill/append when the donation page resolves, preserving user
  // edits and never duplicating on re-render (guarded per URL).
  const captionLinkApplied = useRef("");
  useEffect(() => { captionLinkApplied.current = ""; }, [libraryOwnerId, projectRevision]);
  useEffect(() => {
    if (!donationUrl || captionLinkApplied.current === donationUrl) return;
    captionLinkApplied.current = donationUrl;
    setCaption((current) => captionWithDonationLink(current, donationUrl, donationCampaign?.title));
  }, [donationUrl, donationCampaign?.title]);

  // Post carry-over: the selected video/image/audio and the caption go
  // straight into the IFund Social composer, attached — no re-picking.
  // Items not yet in the private library are uploaded there first.
  async function postSelected() {
    if (!selected || busy) return;
    const scope=captureProject();
    if(!scope.owner)return;
    setBusy("post"); setError(""); setNotice("");
    try {
      let mediaId = selected.mediaId || "";
      if (!mediaId) {
        let file = selected.file || null;
        if (!file && selected.url && !selected.embed) {
          const response = await fetch(selected.url);
          const blob = await response.blob();
          file = new File([blob], selected.name || "ifund-media", { type: blob.type });
        }
        if (!file) throw new Error("This item has no file to attach. Download it, then upload it in the composer.");
        if(!isCurrentProject(scope))return;
        const saved = await uploadMyMedia(authClient(), file, {expectedOwnerId:scope.owner});
        if(!isCurrentProject(scope))return;
        mediaId = saved.id;
        setItems((current) => current.map((entry) =>
          entry.id === selected.id ? { ...entry, mediaId, provenance: saved.provenance || "uploaded", provenanceVerified:true, sessionOnly: false } : entry));
      }
      if(!isCurrentProject(scope))return;
      navigate("/social?attachMedia=" + encodeURIComponent(mediaId) +
        "&caption=" + encodeURIComponent(captionWithDonationLink(caption, donationUrl, donationCampaign?.title)));
    } catch (cause) {
      if(isCurrentProject(scope))setError(cause?.message || "That item could not be prepared for posting.");
    } finally {
      if(isCurrentProject(scope))setBusy("");
    }
  }

  function copyPostText() {
    if (!selected?.savedUrl) return;
    const text = captionWithDonationLink(
      caption.trim() ? `${caption.trim()}\n\n${selected.savedUrl}` : `New artwork for my fundraiser:\n\n${selected.savedUrl}`,
      donationUrl, donationCampaign?.title);
    const done = () => {
      hapticSuccess();
      setNotice("Post text copied. Paste it into the social composer to share the link.");
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => { hapticWarn(); setError("Copy is unavailable. Select the link below and copy it by hand."); });
    else { hapticWarn(); setError("Copy is unavailable in this browser. Select the link below and copy it by hand."); }
  }

  const questions=mode==="image"?[{id:"title",label:"Campaign title",max:150},{id:"description",label:"What should the picture show?",max:900},{id:"exactCaption",label:"Words to print (optional)",max:100}]:["video","storyboard"].includes(mode)?[...(!campaignId?[{id:"videoGoal",label:"Goal or plan this video promotes",max:120},{id:"videoCategory",label:"Goal category (optional)",max:60}]:[]),{id:"videoPrompt",label:"Describe the video",max:900}]:[];
  function requestGenerate(){
    if(mode==="image")document.getElementById("studio-image-form")?.requestSubmit();
    else videoGenerateRef.current?.();
  }
  function tourStep(step){if(step==="Project")setStarted(false);else if(step==="Save")storeProject();else goMode(step.toLowerCase());}
  return (
    <main className="ifund-studio-screen ifund-project-frame mx-auto flex w-full max-w-6xl flex-col gap-2 overflow-hidden px-3 py-2">
      <header className="ifund-project-heading"><div className="min-w-0"><h1 className="text-xl font-bold">{showPlayer ? "Eclipse Player" : "Eclipse Studio"}</h1><p className="text-xs text-muted-foreground truncate">{campaigns.find(c=>c.id===campaignId)?.title||selected?.name||"Media project"}{draft?" · Draft on device":""}</p></div>
      <div className="flex gap-1">{started && hasVisual && <button type="button" aria-pressed={showPlayer} className={button} onClick={()=>{hapticSelect();setPlayerMode(value=>!value);}}>{showPlayer ? "Studio" : "Player"}</button>}<button hidden={showPlayer} type="button" className={button} onClick={()=>{setPlayerMode(false);videoRef.current?.pause();setStarted(false);}}>Project</button><button hidden={showPlayer} type="button" className={button} aria-label="Media studio walkthrough" onClick={()=>setTour(true)}>?</button></div></header>
      <MediaTour owner={libraryOwnerId} open={tour} onClose={()=>setTour(false)} onStep={tourStep}/>
      {!started&&<div className="ifund-project-entry-wrap"><ProjectEntry draft={draft} campaigns={campaigns} onNew={()=>resetProject()} onUpload={startUpload} onContinue={continueProject} onCampaign={id=>resetProject("image",id)} onLibrary={()=>goMode("library")}/></div>}
      <div hidden={!started} className="ifund-project-workspace">
        <div hidden={showPlayer} role="tablist" aria-label="Media Studio sections" className="ifund-tabbar ifund-studio-tabbar ifund-project-tabs shrink-0" onKeyDown={e=>handleTablistKeyDown(e,goMode)}>
          {PROJECT_TABS.map(item=><button key={item.id} type="button" role="tab" id={`studio-tab-${item.id}`} data-tab-id={item.id} tabIndex={mode===item.id?0:-1} aria-selected={mode===item.id} aria-controls="studio-active-workspace" className="ifund-unified-tab ifund-studio-tab" onClick={()=>goMode(item.id)}>{item.label}</button>)}
        </div>
        <div hidden={showPlayer} className="ifund-project-tools" aria-label="Project tools">
          <button type="button" onClick={()=>goMode(mode==="library"?"image":mode)}>Create</button><button type="button" onClick={()=>goMode("editor")}>Edit</button>
          <button type="button" onClick={()=>goMode("library")}>Library</button>
          <button type="button" onClick={()=>window.dispatchEvent(new CustomEvent("ifund-collapsible-all",{detail:{open:true}}))}>Expand all</button>
          <button type="button" onClick={()=>window.dispatchEvent(new CustomEvent("ifund-collapsible-all",{detail:{open:false}}))}>Collapse all</button>
        </div>
        <div hidden={showPlayer}><ProjectToolFinder viewportRef={viewportRef} mode={mode} editing={editing}/></div>
        <div className="ifund-project-current" aria-label="Current project item">{selected?<><strong>{selected.name}</strong><span>{provenanceMeta(provenanceForItem(selected)).label}</span></>:<span>No media selected yet</span>}</div>
        {started && hasVisual && <section aria-label="Eclipse media player" className={`ifund-eclipse-stage ${showPlayer ? "ifund-eclipse-stage-expanded" : ""}`}>
                            <div className="ifund-eclipse-canvas" style={{ aspectRatio: frame.aspect, "--eclipse-ratio": Number(frame.aspect.split("/")[0]) / Number(frame.aspect.split("/")[1]) }}>
                    <div className="relative h-full w-full">
                      {selected.embed ? (
                        <iframe src={selected.url} title={`Preview of ${selected.name} on ${selected.provider}`}
                          className="h-full w-full border-0" allowFullScreen
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
                      ) : selected.kind === "video" ? (
                        <VideoWithSoundtrack externalVideoRef={videoRef} key={selected.id} videoSrc={selected.url} videoMediaId={selected.mediaId} compact label={`Preview of ${selected.name}`}
                          videoClassName="h-full w-full object-cover" videoStyle={{ filter, objectPosition: anchorPosition }}
                          onLoadedMetadata={(e) => {
                            const video = e.currentTarget;
                            setVideoMeta({
                              duration: `${Math.floor(video.duration / 60)}:${String(Math.floor(video.duration % 60)).padStart(2, "0")}`,
                            });
                          }} />
                      ) : (
                        <img src={selected.url} alt={`Preview of ${selected.name}`} className="h-full w-full object-cover" style={{ filter, objectPosition: anchorPosition }} />
                      )}
                      {safeZone && editing && !showPlayer && (
                        <div aria-hidden="true" className="pointer-events-none absolute inset-[10%] rounded-lg border-2 border-dashed border-yellow-400/90">
                          <span className="absolute -top-3 left-2 bg-yellow-400 px-2 py-0.5 font-mono text-[10px] font-bold text-black">SAFE ZONE — KEEP TEXT INSIDE</span>
                          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 bg-black/70 px-2 py-0.5 font-mono text-[10px] text-slate-200">Captions sit above the bottom edge on most apps</span>
                        </div>
                      )}
                    </div>
                  </div>
        </section>}
        <div className="ifund-project-status">{error&&<p role="alert" className="ifund-feedback-error">{error}</p>}{notice&&<p role="status" className="ifund-feedback-success">{notice}</p>}</div>
        <div hidden={showPlayer} ref={viewportRef} id="studio-active-workspace" role="tabpanel" aria-label={editing?"Edit media":mode==="library"?"Library":PROJECT_TABS.find(t=>t.id===mode)?.label} className="ifund-project-content">
      {/* Generator stays mounted while other tabs show (hidden, not
          unmounted) so a generated image can auto-open in the Editor
          without losing the prompt, settings, or unified project. */}
        <div role="region" id="studio-panel-generator" aria-label="Creation tools" hidden={editing||mode==="library"} className="ifund-studio-generator-panel flex min-h-0 flex-1 flex-col">
          {mode === "image" && <>
          <CollapsibleSection title="Gemini prompt assist" accent="violet" defaultOpen={false}
            description="Gemini writes text only — it fills your image description; the IFund generator makes the image.">
            <div className="space-y-3">
              <label className="block text-sm font-medium">Your idea, in your own words
                <textarea className={field} rows={2} maxLength={1000}
                  value={geminiIdea} disabled={geminiBusy}
                  onChange={(e) => setGeminiIdea(e.target.value)}
                  placeholder="e.g. neighbors planting a community garden at sunrise" />
              </label>
              <button type="button" className={button} disabled={geminiBusy}
                onClick={runGeminiPromptAssist}>
                {geminiBusy ? "Gemini is writing…" : "Write my image prompt with Gemini"}
              </button>
              <p className="text-xs text-muted-foreground">
                Free Gemini text help, subject to its free quota. No API key is asked for here —
                connect your own free key in Connections if the studio says none is configured.
              </p>
              {geminiMessage && <p role="status" className="ifund-feedback-success">{geminiMessage}</p>}
              {geminiError && <p role="alert" className="ifund-feedback-error">{geminiError}</p>}
            </div>
          </CollapsibleSection>
          </>}
          <AIVideoStudio key={"video-"+libraryOwnerId+"-"+projectRevision}
            activeSection={mode==="library"?"image":mode} onSectionChange={goMode} generateRef={videoGenerateRef} initialDraft={restoreVideo} onDraftChange={setVideoDraft} projectCampaignId={campaignId} onCampaignChange={setCampaignId} promptValues={videoPrompt} onPromptChange={setVideoPrompt}
            projectOwnerId={libraryOwnerId} donationCampaignId={campaignId || explicitDonationCampaignId}
            generatedImage={generatedImage}
            videoFocusNonce={videoFocusNonce}
            imageStudio={(
              <AIImageStudio
                promptValue={imagePrompt} usePromptDock={true} projectOwnerId={libraryOwnerId}
                onPromptChange={setImagePrompt}
                onArtworkReady={handleArtworkReady}
                onArtworkSaved={handleArtworkSaved}
                onArtworkStored={handleArtworkStored}
                onSendToEditor={({ file, url, kind }) => {
                  if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;
                  const item = items.find((entry) => entry.file === file || entry.url === url) || addItem({ file, url, name: file?.name || "Generated artwork", kind: "image", source: "generated" });
                  sendToEditor(item);
                }}
              />
            )}
            onVideoReady={({file,url,mediaId,provenance})=>{if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;const item=addItem({file,url:URL.createObjectURL(file),name:file.name,kind:"video",source:"generated",mediaId,provenance:provenance||"uploaded",provenanceVerified:true,sessionOnly:false});setSelectedId(item.id);setTab("editor");setNotice("Video saved to your private library and opened in the Editor.");}}
            onSendToEditor={({ file, url, kind, mediaId, provenance }) => {
              if(ownerRef.current!==libraryOwnerId||projectEpoch.current!==renderedEpoch)return;
              const item = addItem({ file, url, mediaId,
                name: file?.name || (kind === "image" ? "Extracted frame" : "Generated video"),
                kind: kind === "image" ? "image" : "video", source: "generated",
                provenance: provenance || "uploaded",provenanceVerified:Boolean(mediaId&&provenance) });
              sendToEditor(item);
            }}
          />
        </div>

        <div hidden={tab !== "editor"} role="region" id="studio-panel-editor" aria-label="Edit your media" className="ifund-studio-panel space-y-5">
          <section className="space-y-4 rounded-2xl border border-yellow-400/60 bg-[#0b0f1e] p-5 text-slate-100 sm:p-6" aria-label="Media editing controls">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold tracking-wide">Edit your media</h2>
              <span className="text-xs text-slate-200">Live preview of your file</span>
            </div>


            <div className="flex flex-wrap items-center gap-3">
              <label className="ifund-interactive inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-yellow-400 px-4 font-semibold text-black has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cyan-500">
                Upload video or image
                <input type="file" accept="video/*,image/*" className="sr-only"
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0] || null;
                    e.currentTarget.value = "";
                    if (!file) return;
                    setError(""); setNotice("");
                    const item = await addUpload(file);
                    if (item) { setSelectedId(item.id); setVideoMeta(null); }
                  }} />
              </label>
              {(items.length > 0 || libraryRows.length > 0) && (
                <SearchableSelect label="Open an item from the Library — type to find"
                  value={selected ? "item:" + selected.id : ""}
                  options={[{ value: "", label: "Choose media…" },
                    ...editorPickerOptions(items, libraryRows).map((option) => ({
                      value: option.value,
                      label: option.label + " — " + provenanceMeta(option.provenance).label,
                    }))]}
                  onChange={(value) => {
                    setVideoMeta(null);
                    if (value.startsWith("library:")) {
                      const row = libraryRows.find((entry) => entry.id === value.slice(8));
                      if (row) void openLibraryRow(row);
                    } else if (value.startsWith("item:")) {
                      setSelectedId(value.slice(5));
                    } else setSelectedId("");
                  }} className="sm:max-w-md" />
              )}
            </div>
            <details className="rounded-xl border-2 border-slate-500 p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-yellow-300">Import a video from a link (optional)</summary>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <label className="block min-w-0 flex-1 text-sm font-medium">Import a video from a link
                <input type="url" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" value={linkUrl} disabled={busy === "import-link"}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=… or a Vimeo or IFund public video link"
                  className="mt-2 min-h-11 w-full rounded-xl border border-slate-500 bg-slate-900 px-3 py-2 text-slate-100" />
              </label>
              <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-slate-500 px-4 py-2 font-semibold text-slate-100 disabled:opacity-60"
                disabled={busy === "import-link" || !linkUrl.trim()} onClick={importVideoFromLink}>
                {busy === "import-link" ? "Importing…" : "Import link"}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Linked videos stay in this session and cannot be frame-stilled or graded-exported. Upload to edit.
            </p>
            </details>

            {!selected || selected.kind === "audio" ? (
              <p className="rounded-xl border border-dashed border-slate-500 p-5 text-sm text-slate-300">
                {selected?.kind === "audio"
                  ? "Audio lives in the Audio tab."
                  : "Nothing here yet — generate, upload, or import media."}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-slate-300">
                    <span>FILE: {selected.name}</span>
                    <span>{selected.kind === "video" && videoMeta ? `DURATION ${videoMeta.duration} · ` : ""}FRAME {frame.label.toUpperCase()}</span>
                  </div>
                  <p className="text-sm text-slate-300">
                    <span className="font-semibold text-yellow-300">Edit — {selected.name}.</span>{" "}
                    Preview only — your original file never changes.
                  </p>
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-yellow-300">What editing changes</summary>
                    <p className="text-sm text-slate-300">
                      Framing and viewing changes apply to this preview and to a downloaded frame still only.
                      They do not change the original file. Saving is optional — never required before
                      downloading or publishing.
                    </p>
                  </details>
                  <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-slate-500 px-4 py-2 font-semibold text-slate-100" onClick={focusFraming}>
                    Edit
                  </button>
                  {selected.kind === "image" && (
                    <div className="flex flex-wrap gap-2" aria-label="Use this image">
                      <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-yellow-400 px-4 py-2 font-semibold text-black" onClick={() => turnIntoVideo(selected)}>
                        Turn into a video
                      </button>
                      <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-slate-500 px-4 py-2 font-semibold text-slate-100" onClick={() => setTab("audio")}>
                        Add sounds
                      </button>
                      <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-slate-500 px-4 py-2 font-semibold text-slate-100" onClick={() => setTab("publish")}>
                        Publish
                      </button>
                      <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-slate-500 px-4 py-2 font-semibold text-slate-100" onClick={() => setTab("image")}>
                        Back to Generator
                      </button>
                      <span className={"inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold " + provenanceMeta(provenanceForItem(selected)).chip}>
                        {provenanceMeta(provenanceForItem(selected)).label}
                      </span>
                    </div>
                  )}
                  <p className="font-mono text-xs text-slate-400">
                    PREVIEW CHECK — frame {frame.label} · safe zone {safeZone ? "on" : "off"} · subject {anchorX}/{anchorY} · brightness {viewing.brightness}% · contrast {viewing.contrast}% · color {viewing.saturation}% · warmth {viewing.warmth} · grade {VIEW_GRADES.find((grade) => grade.id === viewing.grade)?.label}
                  </p>
                </div>

                <details className="rounded-xl border-2 border-slate-500 p-3">
                  <summary className="flex min-h-11 cursor-pointer items-center font-mono text-sm font-semibold text-yellow-300">1. Platform framing</summary>
                <fieldset ref={framingRef} className="mt-2 space-y-3">
                  <legend className="px-2 font-mono text-sm font-semibold text-yellow-300">PLATFORM FRAMING</legend>
                  <div className="flex flex-wrap gap-2">
                    {FRAME_OPTIONS.map((option) => (
                      <button key={option.id} type="button" onClick={() => { hapticSelect(); setFrameId(option.id); }}
                        aria-pressed={frameId === option.id}
                        className={`${button} ${frameId === option.id ? "bg-yellow-400 text-black" : "text-slate-100"}`}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-sm text-slate-300">
                    {frameNotes.platforms} — {frameNotes.note}
                  </p>
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <input type="checkbox" checked={safeZone} onChange={(e) => setSafeZone(e.target.checked)} />
                    Show the safe-zone guide (where apps cover the edges with buttons and captions)
                  </label>
                </fieldset>
                </details>

                <details className="rounded-xl border-2 border-slate-500 p-3">
                  <summary className="flex min-h-11 cursor-pointer items-center font-mono text-sm font-semibold text-yellow-300">2. Subject in frame</summary>
                <fieldset className="mt-2 space-y-3">
                  <legend className="px-2 font-mono text-sm font-semibold text-yellow-300">SUBJECT IN FRAME</legend>
                  <p className="text-sm text-slate-300">
                    Pick the edge your subject sits on — every crop keeps it there. No tracking and no score.
                  </p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Subject left, centre or right">
                    {SUBJECT_ANCHOR_X.map((option) => (
                      <button key={option.id} type="button" onClick={() => setAnchorX(option.id)}
                        aria-pressed={anchorX === option.id}
                        className={`${button} ${anchorX === option.id ? "bg-yellow-400 text-black" : "text-slate-100"}`}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Subject top, centre or bottom">
                    {SUBJECT_ANCHOR_Y.map((option) => (
                      <button key={option.id} type="button" onClick={() => setAnchorY(option.id)}
                        aria-pressed={anchorY === option.id}
                        className={`${button} ${anchorY === option.id ? "bg-yellow-400 text-black" : "text-slate-100"}`}>
                        {option.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
                </details>

                <details className="rounded-xl border-2 border-slate-500 p-3">
                  <summary className="flex min-h-11 cursor-pointer items-center font-mono text-sm font-semibold text-yellow-300">3. Viewing controls</summary>
                <fieldset className="mt-2 space-y-4">
                  <legend className="px-2 font-mono text-sm font-semibold text-yellow-300">VIEWING CONTROLS — UNDER THE VIDEO, LIVE AS CHANGED</legend>
                  <p className="text-sm text-slate-300">
                    These controls change this preview the moment you move them. The original file is unchanged.
                  </p>
                  {[["brightness", "Brightness", 0, 200], ["contrast", "Contrast", 0, 200], ["saturation", "Colour", 0, 200], ["warmth", "Warmth (cool to warm)", -50, 50]].map(([key, label, min, max]) => (
                    <label key={key} className="block text-sm font-medium">
                      {label}: {viewing[key]}%
                      <input type="range" min={min} max={max} value={viewing[key]} aria-label={label}
                        className="mt-2 w-full accent-yellow-400"
                        onChange={(e) => setViewing((current) => ({ ...current, [key]: Number(e.target.value) }))} />
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    {VIEW_GRADES.map((grade) => (
                      <button key={grade.id} type="button" onClick={() => { hapticSelect(); setViewing((current) => ({ ...current, grade: grade.id })); }}
                        aria-pressed={viewing.grade === grade.id}
                        className={`${button} ${viewing.grade === grade.id ? "bg-yellow-400 text-black" : "text-slate-100"}`}>
                        {grade.label}
                      </button>
                    ))}
                    <button type="button" className={`${button} text-slate-100`}
                      onClick={() => setViewing({ brightness: 100, contrast: 100, saturation: 100, warmth: 0, grade: "none" })}>
                      Reset viewing controls
                    </button>
                  </div>
                </fieldset>
                </details>

                <div className="flex flex-wrap gap-3">
                  {!selected.embed && (
                    <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-yellow-400 px-5 font-semibold text-black disabled:opacity-60"
                      disabled={busy === "frame"} onClick={downloadFrameStill}>
                      {busy === "frame" ? "Rendering still…" : "Download frame still (current look + frame)"}
                    </button>
                  )}
                  {selected.kind === "video" && !selected.embed && (
                    <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-yellow-400 px-5 font-semibold text-black disabled:opacity-60"
                      disabled={busy === "graded-video"} onClick={downloadGradedVideo}>
                      {busy === "graded-video" ? "Exporting graded video…" : "Download graded video (current look + frame)"}
                    </button>
                  )}
                  {selected.embed ? (
                    <a href={selected.sourceUrl || selected.url} target="_blank" rel="noopener noreferrer"
                      className={`${button} inline-flex items-center text-slate-100`}>
                      Open on {selected.provider || "the video site"}
                    </a>
                  ) : (
                    <button type="button" className={`${button} text-slate-100`} onClick={() => downloadOriginal(selected)}>
                      Download original file
                    </button>
                  )}
                  {selected.kind === "image" && (
                    <button type="button" className={`${button} text-slate-100`} disabled={busy === "save-cover"}
                      onClick={() => saveItemToCoverStorage(selected)}>
                      {busy === "save-cover" ? "Saving…" : selected.savedUrl ? "Save again to IFund cover storage" : "Save to IFund cover storage"}
                    </button>
                  )}
                </div>
                {selected.kind === "video" && !selected.embed && (
                  <p className="text-xs text-slate-400">
                    It records the clip in real time with sound from the original file, not a separately attached soundtrack. Clips longer than 2 minutes cannot be exported here.
                  </p>
                )}
              </>
            )}
          </section>
        </div>

        <div hidden={tab !== "audio"} role="region" id="studio-panel-audio" aria-labelledby="studio-tab-audio" className="ifund-studio-panel space-y-5">
          <h2 className="text-xl font-bold">Audio for social posts</h2>
          {selected?.kind === "image" && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
              <img src={selected.url} alt={`Preview of ${selected.name}`} className="h-20 w-20 rounded-xl object-cover" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Sounds for {selected.name}{" "}
                  <span className={"inline-flex rounded-full px-2 py-0.5 text-xs font-bold " + provenanceMeta(provenanceForItem(selected)).chip}>
                    {provenanceMeta(provenanceForItem(selected)).label}
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  Mix voice, music, and effects here. Sound plays with a video, so turn this
                  image into a video and attach your clip to it — the image stays selected as
                  your project while you work.
                </p>
              </div>
              <button type="button" className={button} onClick={() => turnIntoVideo(selected)}>Turn into a video</button>
              <button type="button" className={button} onClick={() => sendToEditor(selected)}>Back to Editor</button>
            </div>
          )}
          <CollapsibleSection title="1. Tracks" accent="hazard" ariaLabel="Stage 1: Tracks" storageKey="studio-audio-tracks"
            description="Voice, music, effects.">
            <p className="text-sm text-muted-foreground">
              Three tracks: voice, music, effects. Mix stays in this browser, never claimed to be split into layers; sound clips attach below. Download WAV below.
            </p>

            <div className="ifund-card-grid grid gap-4 md:grid-cols-3">
              {AUDIO_LAYERS.map((layer) => (
                <div key={layer.id} className="space-y-2 rounded-xl border border-border p-4">
                  <h3 className="font-semibold">{layer.label} track</h3>
                  <label className="block text-sm">Choose an audio file
                    <input type="file" accept="audio/*" className="mt-2 w-full rounded-xl border border-input bg-background p-3 text-sm"
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0] || null;
                        e.currentTarget.value = "";
                        setTracks((current) => ({ ...current, [layer.id]: file }));
                      }} />
                  </label>
                  <p className="break-all text-xs text-muted-foreground">{tracks[layer.id] ? tracks[layer.id].name : "No file loaded."}</p>
                  {tracks[layer.id] && (
                    <button type="button" className="min-h-11 text-sm font-semibold text-primary underline"
                      onClick={() => setTracks((current) => ({ ...current, [layer.id]: null }))}>
                      Clear {layer.label.toLowerCase()} track
                    </button>
                  )}
                  <label className="block text-sm font-medium">Level: {Math.round((gains[layer.id] ?? 0) * 100)}%
                    <input type="range" min={0} max={100} value={Math.round((gains[layer.id] ?? 0) * 100)} aria-label={`${layer.label} level`}
                      className="mt-2 w-full"
                      onChange={(e) => setLayerGain(layer.id, Number(e.target.value) / 100)} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} aria-pressed={muted[layer.id]} onClick={() => toggleMute(layer.id)}>
                      {muted[layer.id] ? "Unmute" : "Mute"}
                    </button>
                    <button type="button" className={button} aria-pressed={soloed[layer.id]} onClick={() => toggleSolo(layer.id)}>
                      {soloed[layer.id] ? "Unsolo" : "Solo"}
                    </button>
                    <button type="button" className={button} disabled={!tracks[layer.id]} onClick={() => auditionLayer(layer.id)}>
                      Listen alone
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {muted[layer.id] ? "Muted — the level stays where it was." : soloed[layer.id] ? "Soloed — only this track is heard." : "Mute silences this track; solo hears only this track."}
                  </p>
                </div>
              ))}
            </div>

          </CollapsibleSection>
          <CollapsibleSection title="2. Voice & presets" accent="hazard" ariaLabel="Stage 2: Voice and presets" defaultOpen={false} storageKey="studio-audio-voice"
            description="Clarity, presets, balance.">
            <div className="space-y-2">
              <h3 className="font-semibold">Voice clarity</h3>
              <p className="text-sm text-muted-foreground">
                One control to help the voice cut through the music.
              </p>
              <label className="block text-sm font-medium">Voice clarity: {clarity === 0 ? "Off" : clarity > 0 ? `Clearer +${clarity}` : `Softer ${clarity}`}
                <input type="range" min={-6} max={6} step={1} value={clarity} aria-label="Voice clarity"
                  className="mt-2 w-full"
                  onChange={(e) => setClarity(Number(e.target.value))} />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" checked={ducking} onChange={(e) => setDucking(e.target.checked)} />
                Music softens under voice (the music drops while someone speaks, and returns when they stop)
              </label>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold">Mix presets</h3>
              <div className="flex flex-wrap gap-2">
                {AUDIO_PRESETS.map((preset) => (
                  <button key={preset.id} type="button" onClick={() => applyPreset(preset)} aria-pressed={presetId === preset.id}
                    className={`${button} ${presetId === preset.id ? "bg-primary text-primary-foreground" : ""}`}>
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">{describeBalance(gains)}</p>
              {customPresets.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold">Your saved presets</h4>
                  <ul className="space-y-2">
                    {customPresets.map((preset) => (
                      <li key={preset.id} className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{preset.name}</span>
                        <button type="button" className={button} onClick={() => applyCustomPreset(preset)}>Apply</button>
                        <button type="button" className={button} onClick={() => removeCustomPreset(preset)}>Delete</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <label className="block text-sm font-medium">Save the current levels as a preset
                  <input type="text" value={presetName} maxLength={40}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="e.g. Quiet interview"
                    className="mt-2 min-h-11 w-full rounded-xl border border-input bg-background px-4 py-2 sm:w-64" />
                </label>
                <button type="button" className={button} disabled={!presetName.trim()} onClick={saveCurrentPreset}>
                  Save current levels as a preset
                </button>
              </div>
              <p className="text-xs text-muted-foreground">Saved presets live in this browser only. Saving under an existing name replaces that preset.</p>
              <label className="block text-sm font-medium">Left / right balance: {balance === 0 ? "Centered" : balance < 0 ? `Left ${Math.round(-balance * 100)}%` : `Right ${Math.round(balance * 100)}%`}
                <input type="range" min={-100} max={100} value={Math.round(balance * 100)} aria-label="Left right balance"
                  className="mt-2 w-full"
                  onChange={(e) => {
                    const next = Number(e.target.value) / 100;
                    setBalance(next);
                    if (audioRef.current.panner) audioRef.current.panner.pan.value = next;
                  }} />
              </label>
            </div>

          </CollapsibleSection>
          <CollapsibleSection title="3. Play & download" accent="hazard" ariaLabel="Stage 3: Play and download" defaultOpen={false} storageKey="studio-audio-play"
            description="Listen, compare, save WAV.">
            <div className="flex flex-wrap gap-3">
              <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-60"
                disabled={playing} onClick={() => playMix()}>Play mix</button>
              <button type="button" className={button} disabled={!playing} onClick={stopMix}>Stop</button>
              <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-60"
                disabled={busy === "export-mix"} onClick={downloadMix}>
                {busy === "export-mix" ? "Rendering mix…" : "Download mix as WAV"}
              </button>
              <button type="button" className={button} onClick={() => setSnapshotA({ ...gains })}>Save mix as A</button>
              <button type="button" className={button} onClick={() => setSnapshotB({ ...gains })}>Save mix as B</button>
              <button type="button" className={button} disabled={!snapshotA} onClick={() => listenSnapshot("A")}>Listen to A{activeSnapshot === "A" ? " (playing)" : ""}</button>
              <button type="button" className={button} disabled={!snapshotB} onClick={() => listenSnapshot("B")}>Listen to B{activeSnapshot === "B" ? " (playing)" : ""}</button>
            </div>
            <p className="text-xs text-muted-foreground">A/B compare: save two mixes, then switch between them while listening. Only saved mixes can be compared — nothing is guessed. The downloaded WAV uses the current levels, balance, and voice clarity. Music-softening under voice is live playback only and is not baked into the file.</p>

          </CollapsibleSection>
          <CollapsibleSection title="4. Sound check" accent="hazard" ariaLabel="Stage 4: Sound check" defaultOpen={false} storageKey="studio-audio-check"
            description="Measured live. Tone check inside.">
            <div className="space-y-2">
              <h3 className="font-semibold">Sound check — measured live from your mix</h3>
              <canvas ref={spectrumRef} width={640} height={120} className="w-full rounded-xl border border-border" role="img" aria-label="Live sound spectrum of the playing mix" />
              <p className="text-sm" role="status">
                {playing ? `${mixCheck.level}: ${mixCheck.note}` : "Press Play mix to measure the sound. The spectrum and level come from the audio actually playing — not from a stored score."}
              </p>
            </div>

            <div className="space-y-3 rounded-xl border border-border p-4">
              <h3 className="font-semibold">Tone check (made in your browser)</h3>
              <p className="text-sm text-muted-foreground">Test tones for headphones and speakers.</p>
              <div className="flex flex-wrap gap-2">
                {TONE_PRESETS.map((tone) => (
                  <button key={tone.id} type="button" onClick={() => { hapticSelect(); setToneId(tone.id); }} aria-pressed={toneId === tone.id}
                    className={`${button} ${toneId === tone.id ? "bg-primary text-primary-foreground" : ""}`}>{tone.label}</button>
                ))}
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="button" className={button} onClick={() => playTone("tone")}>
                  {tonePlaying === "tone" ? `Playing ${toneForId(toneId).label}` : `Play ${toneForId(toneId).label}`}
                </button>
                <button type="button" className={button} onClick={() => playTone("noise")}>
                  {tonePlaying === "noise" ? "Playing soft noise" : "Play soft noise"}
                </button>
                <button type="button" className={button} disabled={!tonePlaying} onClick={stopTone}>Stop tone</button>
              </div>
            </div>
          </CollapsibleSection>
          <VideoSoundtrackSection projectItem={selected} onChooseLibrary={()=>goMode("library")} onSaveVideo={saveSelectedVideoForSoundtrack} saving={busy==="save-video"} />
        </div>

        <div hidden={tab !== "library"} role="region" id="studio-panel-library" aria-label="Media library" className="ifund-studio-panel space-y-5">
          <StoredCoverLibrary/>
          <PrivateMediaLibrary onOpenMedia={async (file, row)=>{
            if (row?.id) { await openLibraryRow(row); return; }
            setError("That library item could not be identified, so it was not opened as a copy.");
          }}/>
          <CollapsibleSection title="Library" accent="hazard" ariaLabel="Studio library" defaultOpen={false} storageKey="studio-library"
            description="Media kept on this device.">
            <p className="text-sm text-muted-foreground">
              Local items stay on this device. Deleting a local item does not delete a stored cover image or cloud file.
            </p>
            <label className="ifund-interactive inline-flex min-h-11 cursor-pointer items-center rounded-xl border-2 border-input px-4 font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cyan-500">
              Upload media
              <input type="file" accept="video/*,image/*,audio/*" className="sr-only"
                onChange={async (e) => {
                  const file = e.currentTarget.files?.[0] || null;
                  e.currentTarget.value = "";
                  if (!file) return;
                  const item = await addUpload(file);
                  if (item) setNotice(`${item.name} added to your Library.`);
                }} />
            </label>
            {items.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-dashed border-border p-5">
                <p className="text-sm text-muted-foreground">
                  No media on this device yet. Generate artwork or upload a file above — saved cloud media is in the sections above.
                </p>
                <button type="button" className={button} onClick={() => setTab("image")}>Make an image</button>
              </div>
            ) : (
              <ul className="space-y-3">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <MediaItemThumb kind={item.kind} url={item.embed ? "" : item.url} name={item.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{item.name}</p>
                      <p className="mt-1"><span className={"inline-flex rounded-full px-2 py-0.5 text-xs font-bold " + provenanceMeta(provenanceForItem(item)).chip}>{provenanceMeta(provenanceForItem(item)).label}</span></p>
                      <p className="text-xs text-muted-foreground">
                        {item.kind} · {item.source === "generated" ? "Generated here" : item.source === "saved" ? "Saved on this device" : "Uploaded"} · {item.sessionOnly ? "This session only" : "Saved on this device"}
                        {item.savedUrl ? " · Cover link saved" : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {item.kind !== "audio" && (
                        <button type="button" className={button} onClick={() => sendToEditor(item)}>Edit</button>
                      )}
                      {item.kind === "audio" && (
                        <button type="button" className={button} onClick={() => loadAudioItem(item)}>Load into Audio mix</button>
                      )}
                      {item.kind === "image" && (
                        <button type="button" className={button} disabled={busy === "save-cover"} onClick={() => saveItemToCoverStorage(item)}>
                          {busy === "save-cover" ? "Saving…" : item.savedUrl ? "Save again to cover storage" : "Save to cover storage"}
                        </button>
                      )}
                      {item.embed ? (
                        <a href={item.sourceUrl || item.url} target="_blank" rel="noopener noreferrer" className={`${button} inline-flex items-center`}>
                          Open on {item.provider || "the video site"}
                        </a>
                      ) : (
                        <button type="button" className={button} onClick={() => downloadOriginal(item)}>Download</button>
                      )}
                      {item.savedUrl&&<button type="button" className={button} disabled={!!busy}
                        onClick={()=>void deleteStoredCover(item)}>Delete saved cover</button>}
                      <button type="button" className={button} onClick={() => removeItem(item.id)}>Remove locally</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CollapsibleSection>
        </div>

        <div hidden={tab !== "publish"} role="region" id="studio-panel-publish" aria-labelledby="studio-tab-publish" className="ifund-studio-panel space-y-5">
          <CollapsibleSection title="Publish" accent="hazard" ariaLabel="Publish finished media" storageKey="studio-publish"
            description="Share the finished item.">
            <p className="text-sm text-muted-foreground">
              Post to IFund Social — the selected video, image, or audio and your caption carry into the composer, attached.
            </p>
            {selected?.kind === "image" && (
              <div className="flex flex-wrap items-center gap-3">
                <img src={selected.url} alt={`Preview of ${selected.name}`} className="h-24 w-24 rounded-xl object-cover" />
                <p className="min-w-0 flex-1 text-sm">
                  <span className="font-semibold">{selected.name}</span> is the item that will
                  post, with your caption below.
                  <span className={"ml-2 inline-flex rounded-full px-2 py-0.5 text-xs font-bold " + provenanceMeta(provenanceForItem(selected)).chip}>
                    {provenanceMeta(provenanceForItem(selected)).label}
                  </span>
                </p>
              </div>
            )}
            {donationCampaign ? (
              <p className="text-sm">Posts link to your donation page:{" "}
                <Link className="font-semibold text-primary underline" to={`/campaign/${donationCampaign.id}`}>{donationCampaign.title}</Link>
                {donationCampaign.status !== "active" && <span className="text-muted-foreground"> (draft — publish it to receive donations)</span>}
              </p>
            ) : donationCampaign === null && (
              <p className="text-sm">No donation page yet.{" "}
                <Link className="font-semibold text-primary underline" to="/donation-page">Generate one</Link>
                {" "}so your content can link to it.</p>
            )}
            <label className="block text-sm font-medium">Caption
              <textarea className={field} rows={3} maxLength={1000} value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Say what this media is about…" />
            </label>
            {selected && !selected.embed && (
              <button type="button" className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-60"
                disabled={Boolean(busy)} onClick={postSelected}>
                {busy === "post" ? "Preparing…" : "Post to IFund Social"}
              </button>
            )}
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                Nothing to publish yet. Make or upload media first.
              </p>
            ) : (
              <>
                <SearchableSelect label="Choose the finished item — type to find" value={selectedId}
                  options={[{ value: "", label: "Choose media…" }, ...items.map((item) => ({ value: item.id, label: `${item.name} (${item.kind})` }))]}
                  onChange={setSelectedId} />
                {selected && selected.kind === "image" && selected.savedUrl && (
                  <div className="space-y-3">
                    <label className="block text-sm font-medium">Saved cover link
                      <input type="text" readOnly value={selected.savedUrl} className={field} onFocus={(e) => e.target.select()} />
                    </label>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" className={button} onClick={() => sendToEditor(selected)}>Edit</button>
                      <button type="button" className={button} disabled={busy === "save-cover"} onClick={() => saveItemToCoverStorage(selected)}>
                        {busy === "save-cover" ? "Saving…" : "Save again to IFund cover storage"}
                      </button>
                      <button type="button" className={button} onClick={copyPostText}>Copy post text with link</button>
                      <Link to="/social" className={`${button} inline-flex items-center`}>Open the social composer</Link>
                    </div>
                  </div>
                )}
                {selected && selected.kind === "image" && !selected.savedUrl && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">This image has no shareable link yet. Save it to IFund cover storage first, then copy the post text here.</p>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" className={button} onClick={() => sendToEditor(selected)}>Edit</button>
                      <button type="button" className={button} disabled={busy === "save-cover"} onClick={() => saveItemToCoverStorage(selected)}>
                        {busy === "save-cover" ? "Saving…" : "Save to IFund cover storage"}
                      </button>
                    </div>
                  </div>
                )}
                {selected && selected.kind === "video" && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">Post above carries this video and caption into the composer attached, or download the finished file to share it elsewhere.</p>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" className={button} onClick={() => sendToEditor(selected)}>Edit</button>
                      <button type="button" className={button} onClick={() => downloadOriginal(selected)}>Download {selected.kind} file</button>
                      <MediaLibraryLink label="Open your media library" hint="" />
                    </div>
                  </div>
                )}
                {selected && selected.kind === "audio" && (
                  <div className="space-y-3">
                    <p className="text-sm text-muted-foreground">Post above carries this audio and caption into the composer attached. You can also attach the clip to a video in the Audio tab.</p>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" className={button} onClick={() => sendToEditor(selected)}>Edit</button>
                      <button type="button" className={button} onClick={() => downloadOriginal(selected)}>Download {selected.kind} file</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CollapsibleSection>
        </div>
        </div>
        {!showPlayer&&!editing&&<PromptDock questions={questions} values={mode==="image"?imagePrompt:videoPrompt} onChange={(key,value)=>mode==="image"?setImagePrompt(prev=>({...prev,[key]:value})):setVideoPrompt(prev=>({...prev,[key]:value}))} compact/>}
        <footer hidden={showPlayer} className="ifund-project-actions"><button type="button" className={button} onClick={storeProject}>Save draft</button>{!editing&&["image","video","storyboard"].includes(mode)&&<button type="button" className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground font-semibold" onClick={requestGenerate}>Generate</button>}<button type="button" className={button} onClick={()=>goMode("publish")}>Post / Publish</button></footer>
      </div>
    </main>
  );
}
