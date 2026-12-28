import { useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { listMyMedia, downloadMyMedia, uploadMyMedia } from "@/api/memberMedia";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import PremiumOpportunity from "@/components/subscriptions/PremiumOpportunity";
import TrialCreationBalance from "@/components/subscriptions/TrialCreationBalance";
import VideoWithSoundtrack from "@/components/media/VideoWithSoundtrack";
import SoundtrackPicker from "@/components/media/SoundtrackPicker";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { plural } from "@/lib/plural.mjs";
import MediaLibraryLink from "@/components/media/MediaLibraryLink";
import { provenanceMeta } from "@/lib/mediaStudio.mjs";
import { motionPromptForImage } from "@/lib/studioProjectState.mjs";
import { captionWithDonationLink, donationPageUrl, pickDonationCampaign } from "@/lib/donationPage.mjs";
import { Link } from "react-router-dom";

const field = "mt-2 w-full min-h-11 rounded-xl border border-input bg-background px-4 py-2";
const button = "ifund-interactive min-h-11 rounded-xl border border-border px-4 py-2 font-semibold disabled:opacity-60";

// Speed/quality labels only: concierge and self-hosted routes are $0 to
// the member, so no provider-cost claim belongs on this choice.
const RESOLUTIONS = [
  ["480P", "480p — fastest, smallest file"],
  ["720P", "720p — balanced speed and sharpness"],
  ["1080P", "1080p — sharpest, slowest to prepare"],
];
const JOB_STATE_LABELS = {
  awaiting_concierge: "Queued with the automated concierge",
  awaiting_self_hosted: "Waiting for your server",
  submitted: "Submitted",
  running: "Generating",
  provider_pending: "Generating",
  provider_completed: "Generated — saving to your library",
  completed: "Done — saved to your library",
  failed: "Did not finish",
};
const RATIOS = [
  ["adaptive", "Adaptive"],
  ["9:16", "Vertical 9:16 (Shorts/Reels)"],
  ["16:9", "Wide 16:9"],
  ["1:1", "Square 1:1"],
  ["4:3", "Classic 4:3"],
  ["3:4", "Portrait 3:4"],
];
const ACTIVE_STATES = new Set(["submitted", "running", "provider_pending"]);
const SELF_HOSTED_ACTIVE_STATES = new Set(["awaiting_self_hosted", "running", "provider_pending", "saving"]);
const EDITOR_TABS = [
  ["image", "Image", "Image"], ["video", "Video", "Video"],
  ["storyboard", "Scenes", "Storyboard"], ["audio", "Audio", "Audio"],
  ["publish", "Post", "Publish"],
];
const PROVENANCE_LABELS = {
  "ifund-image": "IFund-generated image",
  uploaded: "Uploaded image",
  "external-url": "External image link",
  "extracted-frame": "Uploaded image (extracted frame)",
};
const provenanceLabel = (frame) =>
  frame?.url ? PROVENANCE_LABELS["external-url"]
    : provenanceMeta(frame?.provenance).label;
const ProvenanceBadge = ({ frame }) => (
  <span className={"inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-bold " +
    provenanceMeta(frame?.url ? "external-url" : frame?.provenance).chip}>
    {provenanceLabel(frame)}
  </span>
);
function FrameThumb({ frame, libraryImages }) {
  const [src, setSrc] = useState(frame?.thumb_url || frame?.url || "");
  useEffect(() => {
    setSrc(frame?.thumb_url || frame?.url || "");
    if (frame?.thumb_url || frame?.url || !frame?.media_id) return undefined;
    const row = (libraryImages || []).find((entry) => entry.id === frame.media_id);
    if (!row) return undefined;
    let live = true;
    let objectUrl = "";
    downloadMyMedia(authClient(), row).then((blob) => {
      if (!live) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [frame, libraryImages]);
  if (!frame) return null;
  return src
    ? <img src={src} alt={"Start frame: " + (frame.file_name || "library still")}
        className="h-20 w-20 shrink-0 rounded-xl object-cover" />
    : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">Still loading…</span>;
}
const framePayload = (frame, rightsConfirmed) => !frame ? undefined
  : frame.url ? { url: frame.url, rights_confirmed: rightsConfirmed }
  : { media_id: frame.media_id };
const DRAFT_KEY = "ifund-unified-video-project-v1";
const SERVER_TYPES = [
  ["connector", "IFund Connector — runs on your computer, no port forwarding"],
  ["comfyui", "ComfyUI — public https address IFund can reach"],
  ["custom", "Custom API — your own service (POST /jobs contract)"],
];

/**
 * AI video generation through the allowance-gated Worker (provider-
 * swappable: Alibaba Wan adapters, or the executive-concierge queue).
 * Generation is a durable job: submit reserves one shared AI creation,
 * Advance runs the provider and stores the finished video in the
 * member's private media library through the same pipeline as an upload.
 * Concierge jobs are queued instead — the automated concierge checks
 * the queue about every 15 minutes, prepares the video from the chosen
 * campaign or plan, and it lands in the library when ready; the queued
 * state says so plainly and never fakes an instant result.
 * A generated video is never discarded because saving failed — the job
 * keeps the finished generation and Advance retries only the save. When
 * the deployment has not enabled the provider flag, this section says so
 * plainly instead of pretending to generate.
 */
export default function AIVideoStudio({ onSendToEditor, imageStudio, generatedImage, videoFocusNonce, activeSection, onSectionChange, generateRef, initialDraft, onDraftChange, projectCampaignId, onCampaignChange, promptValues, onPromptChange, onVideoReady, projectOwnerId, donationCampaignId = "" } = {}) {
  const [availability, setAvailability] = useState("checking");
  const [platformEnabled, setPlatformEnabled] = useState(false);
  const [selfHostedAvailable, setSelfHostedAvailable] = useState(false);
  const [providerChoice, setProviderChoice] = useState(initialDraft?.providerChoice||"platform");
  const [provider, setProvider] = useState(null);
  const [server, setServer] = useState(null);
  const [serverLoaded, setServerLoaded] = useState(false);
  const [serverType, setServerType] = useState("connector");
  const [serverUrl, setServerUrl] = useState("");
  const [serverModel, setServerModel] = useState("Wan2.2-TI2V-5B");
  const [serverWorkflow, setServerWorkflow] = useState("");
  const [connectorToken, setConnectorToken] = useState("");
  const [serverBusy, setServerBusy] = useState("");
  const [serverError, setServerError] = useState("");
  const [serverMessage, setServerMessage] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pilot, setPilot] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [campaignsLoaded, setCampaignsLoaded] = useState(false);
  const [localCampaignId,setLocalCampaignId]=useState("");
  const campaignId=projectCampaignId??localCampaignId;
  const setCampaignId=onCampaignChange||setLocalCampaignId;
  const [localGoalTitle,setLocalGoalTitle]=useState("");
  const goalTitle=promptValues?promptValues.videoGoal||"":localGoalTitle;
  const setGoalTitle=value=>promptValues?onPromptChange?.(prev=>({...prev,videoGoal:value})):setLocalGoalTitle(value);
  const [localGoalCategory,setLocalGoalCategory]=useState("");
  const goalCategory=promptValues?promptValues.videoCategory||"":localGoalCategory;
  const setGoalCategory=value=>promptValues?onPromptChange?.(prev=>({...prev,videoCategory:value})):setLocalGoalCategory(value);
  const [localPrompt,setLocalPrompt]=useState("");
  const prompt=promptValues?promptValues.videoPrompt||"":localPrompt;
  const setPrompt=value=>promptValues?onPromptChange?.(prev=>({...prev,videoPrompt:value})):setLocalPrompt(value);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [resolution, setResolution] = useState(initialDraft?.resolution||"480P");
  const [ratio, setRatio] = useState(initialDraft?.ratio||"9:16");
  const [duration, setDuration] = useState(initialDraft?.duration||5);
  const [job, setJob] = useState(null);
  const [queueDepth, setQueueDepth] = useState(null);
  const [myJobs, setMyJobs] = useState(null);
  const [myJobsError, setMyJobsError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewFile, setPreviewFile] = useState(null);
  // Unified image + video project (one project across every editor tab;
  // switching tabs never unmounts a panel, so nothing typed is lost).
  const [localTab,setLocalTab]=useState("video");
  const editorTab=activeSection||localTab;
  const setEditorTab=onSectionChange||setLocalTab;
  const [libraryImages, setLibraryImages] = useState([]);
  const [libraryError, setLibraryError] = useState("");
  const [startFrame, setStartFrame] = useState(initialDraft?.startFrame||null);
  const [endFrame, setEndFrame] = useState(initialDraft?.endFrame||null);
  const [scenes, setScenes] = useState(initialDraft?.scenes||[]);
  const [sceneStill, setSceneStill] = useState(null);
  const [extractAt, setExtractAt] = useState(0);
  const [extracted, setExtracted] = useState(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [caption, setCaption] = useState("");
  const [stillQuery, setStillQuery] = useState({});
  useEffect(()=>{onDraftChange?.({startFrame,endFrame,scenes,resolution,ratio,duration,providerChoice});},[startFrame,endFrame,scenes,resolution,ratio,duration,providerChoice,onDraftChange]);
  useEffect(()=>{if(generateRef){generateRef.current=generate;return()=>{generateRef.current=null}}});
  const mounted = useRef(true);
  const objectUrl = useRef("");
  const requestId = useRef("");

  // A freshly generated image is the current project asset: it becomes
  // the video start frame automatically (its private-library row when
  // auto-save landed, otherwise the file is stored once here), so
  // "Turn into a video" lands on the Video tab ready to describe motion.
  const appliedGeneratedNonce = useRef(0);
  const promptEditedRef = useRef(false);
  useEffect(() => {
    if (!generatedImage?.nonce || generatedImage.nonce === appliedGeneratedNonce.current) return;
    appliedGeneratedNonce.current = generatedImage.nonce;
    (async () => {
      try {
        if (generatedImage.mediaId) {
          if (!mounted.current) return;
          setStartFrame({ media_id: generatedImage.mediaId,
            file_name: generatedImage.fileName || "Generated artwork",
            thumb_url: generatedImage.url || "",
            description: generatedImage.description || "",
            provenance: generatedImage.provenance || "ifund-image" });
          if (!promptEditedRef.current && generatedImage.description) {
            if(promptValues)onPromptChange?.(prev=>prev.videoPrompt?.trim()?prev:{...prev,videoPrompt:motionPromptForImage(generatedImage.description)});
            else if(!prompt.trim())setPrompt(motionPromptForImage(generatedImage.description));
          }
          requestId.current = "";
          refreshLibrary().catch(() => {});
          return;
        }
        if (!generatedImage.file) return;
        const receipt = await uploadMyMedia(authClient(), generatedImage.file,
          { source: "uploaded", expectedOwnerId: generatedImage.ownerId,
            prompt: generatedImage.description
              ? { title: generatedImage.title || "", description: generatedImage.description, style: generatedImage.style || "" }
              : null });
        const images = await refreshLibrary();
        const row = images.find((item) => item.id === receipt.id);
        if (!mounted.current) return;
        setStartFrame({ media_id: receipt.id,
          file_name: row?.file_name || generatedImage.fileName || "Generated artwork",
          thumb_url: generatedImage.url || "",
          description: generatedImage.description || row?.prompt_description || "",
          provenance: row?.provenance || "uploaded" });
        if (!promptEditedRef.current && generatedImage.description) {
          if(promptValues)onPromptChange?.(prev=>prev.videoPrompt?.trim()?prev:{...prev,videoPrompt:motionPromptForImage(generatedImage.description)});
          else if(!prompt.trim())setPrompt(motionPromptForImage(generatedImage.description));
        }
        requestId.current = "";
      } catch (cause) {
        if (mounted.current)
          setError(cause?.message || "Your generated image could not be loaded as the start frame. Pick it from your library stills in the Image tab.");
      }
    })();
    // refreshLibrary is a stable-enough helper defined below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generatedImage]);
  const appliedVideoFocusNonce = useRef(0);
  useEffect(() => {
    if (!videoFocusNonce || videoFocusNonce === appliedVideoFocusNonce.current) return;
    appliedVideoFocusNonce.current = videoFocusNonce;
    setEditorTab("video");
    setMessage("Your image is loaded as the start frame. Describe how it should move, then Generate — add sound in Audio and publish from Post, same project.");
  }, [videoFocusNonce]);

  useEffect(() => {
    mounted.current = true;
    fetch("/api/ai/videos/status")
      .then((r) => r.json())
      .then((data) => { if (mounted.current) {
        const platform = data?.videoGeneration === "enabled";
        const selfHosted = data?.self_hosted_available === true;
        setPlatformEnabled(platform);
        setSelfHostedAvailable(selfHosted);
        setAvailability(platform || selfHosted ? "enabled" : "not_configured");
        if (!platform && selfHosted) setProviderChoice("self-hosted");
        setProvider(typeof data?.provider === "string" ? data.provider : null);
        if (Array.isArray(data?.pilot)) setPilot({ entries: data.pilot, expiresAt: data.pilot_expires_at || null });
      } })
      .catch(() => { if (mounted.current) setAvailability("unreachable"); });
    // Every video is anchored to a subject: offer the member's own
    // campaigns as that subject. A load failure simply leaves the picker
    // empty — the member can still name a goal or plan as the subject,
    // but a description alone is never enough to generate.
    listOwnerCampaigns(authClient())
      .then((rows) => { if (mounted.current) {
        setCampaigns(Array.isArray(rows) ? rows : []);
        setCampaignsLoaded(true);
      } })
      .catch(() => { if (mounted.current) { setCampaigns([]); setCampaignsLoaded(true); } });
    // Library stills for start/end frames and storyboard scenes — IFund
    // image generator stills and uploaded stills alike, each labelled
    // with its stored provenance.
    listMyMedia(authClient())
      .then((rows) => { if (mounted.current)
        setLibraryImages(rows.filter((row) => row.content_kind === "image" && !row.deletion_requested_at)); })
      .catch(() => { if (mounted.current)
        setLibraryError("Your media library could not be loaded, so library stills cannot be picked right now. You can still upload a still or use an image link."); });
    try {
      const draft = null; // embedded project owns account-scoped draft restore; legacy unscoped key is ignored
      if (draft && typeof draft === "object") {
        if (typeof draft.prompt === "string" && draft.prompt && !appliedGeneratedNonce.current) {
          promptEditedRef.current = true;
          setPrompt(draft.prompt);
        } else if (draft.startFrame?.description && !appliedGeneratedNonce.current)
          setPrompt(motionPromptForImage(draft.startFrame.description));
        if (draft.startFrame && !appliedGeneratedNonce.current) setStartFrame(draft.startFrame);
        if (draft.endFrame) setEndFrame(draft.endFrame);
        if (Array.isArray(draft.scenes)) setScenes(draft.scenes.slice(0, 8));
        if (typeof draft.goalTitle === "string") setGoalTitle(draft.goalTitle);
      }
    } catch { /* a broken draft never blocks the studio */ }
    return () => {
      mounted.current = false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  // Honest elapsed time while a job is with the member's own server
  // (progress is shown only when their server reports it).
  useEffect(() => {
    if (!job || job.provider !== "self-hosted" || !SELF_HOSTED_ACTIVE_STATES.has(job.state))
      return undefined;
    const started = new Date(job.created_at).getTime();
    const tick = () => setElapsedSeconds(
      Math.max(0, Math.floor((Date.now() - started) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [job]);

  useEffect(() => {
    if (providerChoice !== "self-hosted" || serverLoaded) return;
    setServerLoaded(true);
    (async () => {
      try {
        const token = await sessionToken();
        const result = await api("/api/ai/videos/self-hosted/server", token);
        if (!mounted.current) return;
        setServer(result?.server || null);
        if (result?.server) {
          setServerType(result.server.type);
          setServerUrl(result.server.base_url || "");
          setServerModel(result.server.model || "Wan2.2-TI2V-5B");
        }
      } catch (cause) {
        if (mounted.current)
          setServerError(cause?.message || "Your server setup could not be loaded.");
      }
    })();
    // sessionToken/api are stable helpers defined below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerChoice, serverLoaded]);

  // Durable job list (owner-scoped RPC; the jobs table itself is never
  // readable from the browser) so a queued concierge/self-hosted video
  // stays visible after navigating away and back.
  async function loadMyJobs() {
    try {
      const { data, error: rpcError } = await authClient().rpc("ifund_my_video_jobs");
      if (!mounted.current) return;
      if (rpcError) throw rpcError;
      setMyJobs(Array.isArray(data) ? data : []);
      setMyJobsError("");
    } catch {
      if (mounted.current)
        setMyJobsError("Your video jobs could not be loaded right now. Queued videos still land in your media library when ready.");
    }
  }
  useEffect(() => { loadMyJobs(); }, []);

  async function sessionToken() {
    const client = authClient();
    const before = await client.auth.getUser();
    const { data: session, error: sessionError } = await client.auth.getSession();
    if (before.error || sessionError || !before.data?.user?.id ||
        before.data.user.id !== session?.session?.user?.id ||
        !session.session.access_token)
      throw new Error("Sign in to a verified account before generating a video.");
    return session.session.access_token;
  }

  async function api(path, token, method = "GET", body) {
    const response = await fetch(path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || "That request could not be completed.");
    return result;
  }

  async function call(path, token, method = "GET") {
    const imageMode = Boolean(startFrame || endFrame ||
      scenes.some((scene) => scene.frame));
    const effectiveResolution = imageMode && resolution === "480P" ? "720P" : resolution;
    const response = await fetch(path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      ...(method === "POST" && path.endsWith("/generate")
        ? { body: JSON.stringify({
            prompt: prompt.trim(), resolution: effectiveResolution, ratio, duration,
            request_id: requestId.current,
            ...(providerChoice === "self-hosted" ? { provider: "self-hosted" } : {}),
            ...(campaignId ? { campaign_id: campaignId } : goalTitle.trim()
              ? { goal_title: goalTitle.trim(),
                  ...(goalCategory.trim() ? { goal_category: goalCategory.trim() } : {}) }
              : {}),
            ...(startFrame ? { start_frame: framePayload(startFrame, rightsConfirmed) } : {}),
            ...(endFrame ? { end_frame: framePayload(endFrame, rightsConfirmed) } : {}),
            ...(scenes.length > 0 ? { scenes: scenes.map((scene) => ({
              prompt: scene.prompt.trim(), duration_seconds: scene.duration,
              ...(scene.frame ? { frame: framePayload(scene.frame, rightsConfirmed) } : {}),
            })) } : {}),
          }) }
        : {}),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || "Video generation is currently unavailable.");
    return result?.job || null;
  }

  async function showStoredVideo(finished) {
    const rows = await listMyMedia(authClient());
    const row = rows.find((item) => item.id === finished.media_id);
    if (!row) throw new Error("The video was saved, but it is not in your media library yet. Open your media library (Stage 4 · Library) in a moment.");
    const blob = await downloadMyMedia(authClient(), row);
    if (!mounted.current) return;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    const url = URL.createObjectURL(blob);
    objectUrl.current = url;
    setPreviewUrl(url);
    const file=new File([blob], row.file_name, { type: row.content_type });
    setPreviewFile(file);
    onVideoReady?.({file,url:objectUrl.current,mediaId:row.id,provenance:row.provenance||"uploaded"});
  }

  function serverConfigBody() {
    return {
      type: serverType,
      ...(serverUrl.trim() ? { base_url: serverUrl.trim() } : {}),
      ...(serverModel.trim() ? { model: serverModel.trim() } : {}),
      ...(serverWorkflow.trim() ? { workflow: serverWorkflow.trim() } : {}),
    };
  }

  async function saveServer() {
    if (serverBusy) return;
    setServerBusy("save"); setServerError(""); setServerMessage(""); setConnectorToken("");
    try {
      const token = await sessionToken();
      const result = await api("/api/ai/videos/self-hosted/server", token, "PUT", serverConfigBody());
      if (!mounted.current) return;
      setServer(result?.server || null);
      // No server key is ever kept in this UI or browser storage: the
      // one-time connector token below is the only secret shown, once,
      // and it is cleared at the start of the next save/remove.
      if (result?.connector_token) setConnectorToken(result.connector_token);
      setServerMessage(result?.connector_token
        ? "Saved. Copy the connector token below now — it is shown only once. Start the Connector on your computer, then test the connection."
        : "Saved. Test the connection before generating.");
    } catch (cause) {
      if (mounted.current) setServerError(cause?.message || "Your server setup could not be saved.");
    } finally {
      if (mounted.current) setServerBusy("");
    }
  }

  async function testServer() {
    if (serverBusy) return;
    setServerBusy("test"); setServerError(""); setServerMessage("");
    try {
      const token = await sessionToken();
      // Test what is on screen when it differs from the saved setup;
      // otherwise test the saved setup and record the result on it.
      const unsaved = !server || server.type !== serverType ||
        (server.base_url || "") !== serverUrl.trim();
      const result = await api("/api/ai/videos/self-hosted/server/test", token, "POST",
        unsaved ? serverConfigBody() : {});
      if (!mounted.current) return;
      if (result?.server) setServer(result.server);
      if (result?.test?.ok) setServerMessage(result.test.detail);
      else setServerError(result?.test?.detail || "The connection test did not pass.");
    } catch (cause) {
      if (mounted.current) setServerError(cause?.message || "The connection test could not run.");
    } finally {
      if (mounted.current) setServerBusy("");
    }
  }

  async function removeServer() {
    if (serverBusy) return;
    setServerBusy("remove"); setServerError(""); setServerMessage(""); setConnectorToken("");
    try {
      const token = await sessionToken();
      await api("/api/ai/videos/self-hosted/server", token, "DELETE");
      if (!mounted.current) return;
      setServer(null); setConnectorToken("");
      setServerMessage("Your server setup was removed. Videos already in your library stay there.");
    } catch (cause) {
      if (mounted.current) setServerError(cause?.message || "Your server setup could not be removed.");
    } finally {
      if (mounted.current) setServerBusy("");
    }
  }

  // Poll a self-hosted job by advancing it: Advance dispatches to a
  // ComfyUI/Custom server or checks its progress; a Connector job just
  // waits for pickup. Bounded so the tab is not held forever — the job
  // is durable and "Check again" resumes watching it.
  async function watchSelfHosted(token, current) {
    for (let step = 0; step < 120 && current &&
        SELF_HOSTED_ACTIVE_STATES.has(current.state); step += 1) {
      if (current.state === "awaiting_self_hosted" && current.error) break;
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (!mounted.current) return null;
      try {
        current = await call(`/api/ai/videos/jobs/${current.request_id}/advance`, token, "POST");
      } catch {
        current = await call(`/api/ai/videos/jobs/${current.request_id}`, token);
      }
      if (!mounted.current) return null;
      setJob(current);
    }
    return current;
  }

  async function runJob(token) {
    let current = await call("/api/ai/videos/generate", token, "POST");
    if (mounted.current) setJob(current);
    // Concierge jobs are queued, not run by Advance: the automated
    // concierge checks the queue about every 15 minutes, claims the job
    // and prepares the video. Poll the job itself for a
    // bounded while so a quick return lands in this session; after that
    // the member checks Saved media — the job is durable either way and
    // nothing about it is faked as instant.
    for (let step = 0; step < 24 && current?.state === "awaiting_concierge"; step += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (!mounted.current) return null;
      current = await call(`/api/ai/videos/jobs/${current.request_id}`, token);
      if (mounted.current) setJob(current);
    }
    if (current?.state === "awaiting_concierge") return current;
    if (current?.provider === "self-hosted") {
      // First Advance dispatches (or confirms the Connector queue).
      current = await call(`/api/ai/videos/jobs/${current.request_id}/advance`, token, "POST");
      if (!mounted.current) return null;
      setJob(current);
      return watchSelfHosted(token, current);
    }
    // Advance performs the provider call and the save. If the connection
    // drops mid-generation the job survives server-side; polling plus a
    // fresh Advance resumes it without repeating the provider call.
    for (let step = 0; step < 60 && current && ACTIVE_STATES.has(current.state); step += 1) {
      try {
        current = await call(`/api/ai/videos/jobs/${current.request_id}/advance`, token, "POST");
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        current = await call(`/api/ai/videos/jobs/${current.request_id}`, token);
      }
      if (!mounted.current) return null;
      setJob(current);
      if (ACTIVE_STATES.has(current?.state))
        await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return current;
  }

  async function generate(event) {
    event?.preventDefault();
    // Defense in depth: the image studio embedded in the Image tab owns
    // its own form. A submit bubbling up from that nested form must never
    // run video validation here — it switched the editor to the Video tab
    // with an empty prompt, which read as the image form silently
    // resetting (Orbital Dispatch, 2026-12-20).
    if (event?.target && event?.currentTarget && event.target !== event.currentTarget) return;
    if (busy) return;
    if (prompt.trim().length < 20 || prompt.trim().length > 900) {
      setError("Describe the video in 20 to 900 characters.");
      setEditorTab("video");
      return;
    }
    const urlFrames = [startFrame, endFrame, ...scenes.map((scene) => scene.frame)]
      .some((frame) => frame?.url);
    if (urlFrames && !rightsConfirmed) {
      setError("Confirm you have the right to animate those linked images before generating.");
      setEditorTab("image");
      return;
    }
    if (scenes.some((scene) => scene.prompt.trim().length < 3)) {
      setError("Describe every storyboard scene (3 to 300 characters), or remove the empty scene.");
      setEditorTab("storyboard");
      return;
    }
    if (providerChoice === "platform" && provider && provider !== "executive-concierge" &&
        (endFrame || scenes.length > 0)) {
      setError("An end frame or storyboard needs the approved generator on your host or the concierge — the IFund video provider animates one clip from a start frame. Choose the approved generator on your host, or remove the end frame and scenes.");
      return;
    }
    if (providerChoice === "self-hosted" && !server) {
      setError("Set up the approved generator on your host first — save the setup above, test the connection, then generate.");
      return;
    }
    if (!campaignId && !goalTitle.trim()) {
      setError(campaigns.length > 0
        ? "Choose what this video is for — pick a campaign, or name the goal or plan it promotes below."
        : "Name the goal or plan this video promotes. Videos are prepared from a campaign's story or your plan's context, never from a description alone.");
      return;
    }
    setBusy("generate"); setError(""); setMessage(""); setJob(null);
    setPreviewUrl(""); setPreviewFile(null);
    if (!requestId.current) requestId.current = crypto.randomUUID();
    try {
      const token = await sessionToken();
      const finished = await runJob(token);
      if (!mounted.current || !finished) return;
      if (finished.state === "failed")
        setError(finished.error || "The video provider could not finish this generation.");
      else if (finished.state === "awaiting_concierge") {
        // Ask the status endpoint how many videos are ahead of this one
        // so the queued state can name the member's place in line. A
        // failed status read simply leaves the generic queued copy.
        fetch("/api/ai/videos/status")
          .then((r) => r.json())
          .then((data) => {
            if (mounted.current && typeof data?.concierge_queue?.pending === "number")
              setQueueDepth(data.concierge_queue.pending);
          })
          .catch(() => {});
        setMessage("Your video is queued with the automated concierge, which checks the queue " +
          "about every 15 minutes and prepares it from your campaign or plan — so it takes a " +
          "little while, not seconds. When ready, it will be saved to your private media " +
          "library, like an upload — open it from the library link here.");
      }
      else if (finished.state === "awaiting_self_hosted" || finished.state === "provider_pending")
        setMessage(finished.error ||
          "Your video is still with your server. Keep the Connector or server running — " +
          "check again here in a bit, or open your media library when it lands. Nothing was lost.");
      else if (finished.state === "provider_completed")
        setError(finished.error || "Your video was generated but could not be saved yet. Retry saving — the generation will not be repeated.");
      else if (finished.state === "completed") {
        await showStoredVideo(finished);
        window.dispatchEvent(new Event("ifund-ai-creation-completed"));
        if(!activeSection)setEditorTab("publish");
        setMessage(finished.provider === "self-hosted"
          ? "Generated on your server and saved to your private media library. Add sound in Audio, extract a frame, or publish from here."
          : "Video generated and saved to your private media library. Add sound in Audio, extract a frame, or publish from here.");
        requestId.current = "";
      } else
        setMessage("Your video is still generating. Check back in a moment — nothing was lost.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "Video generation failed.");
    } finally {
      if (mounted.current) { setBusy(""); loadMyJobs(); }
    }
  }

  async function retrySave() {
    if (busy || !job) return;
    setBusy("save"); setError(""); setMessage("");
    try {
      const token = await sessionToken();
      const current = await call(`/api/ai/videos/jobs/${job.request_id}/advance`, token, "POST");
      if (!mounted.current || !current) return;
      setJob(current);
      if (current.state === "completed") {
        await showStoredVideo(current);
        window.dispatchEvent(new Event("ifund-ai-creation-completed"));
        setMessage("Video saved to your private media library.");
      } else if (current.state === "provider_completed")
        setError(current.error || "The video still could not be saved. Your library may be full — free space and try again.");
      else
        setError(current.error || "The save could not be finished yet. Retry in a moment.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "The save could not be finished yet.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  async function checkAgain() {
    if (busy || !job) return;
    setBusy("check"); setError(""); setMessage("");
    try {
      const token = await sessionToken();
      let current = await call(`/api/ai/videos/jobs/${job.request_id}/advance`, token, "POST");
      if (!mounted.current || !current) return;
      setJob(current);
      if (current.provider === "self-hosted")
        current = await watchSelfHosted(token, current);
      if (!mounted.current || !current) return;
      setJob(current);
      if (current.state === "completed") {
        await showStoredVideo(current);
        window.dispatchEvent(new Event("ifund-ai-creation-completed"));
        setMessage("Generated on your server and saved to your private media library.");
        requestId.current = "";
      } else if (current.state === "failed")
        setError(current.error || "Your server could not finish this video.");
      else if (current.error)
        setError(current.error);
      else
        setMessage("Still rendering on your server. Check again in a bit — nothing was lost.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That check could not run yet.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }


  async function saveDraft() {
    try {
      const {data}=await authClient().auth.getUser();
      if(!data?.user?.id)throw Error("Sign in first");
      localStorage.setItem(DRAFT_KEY+":"+data.user.id, JSON.stringify({
        prompt, startFrame, endFrame, scenes, goalTitle,
      }));
      setDraftMessage("Project saved on this device — frames, storyboard, and description stay together across tabs.");
    } catch {
      setDraftMessage("This browser would not save the project draft. Your work is still on screen.");
    }
  }

  async function refreshLibrary() {
    const rows = await listMyMedia(authClient());
    const images = rows.filter((row) => row.content_kind === "image" && !row.deletion_requested_at);
    if (mounted.current) setLibraryImages(images);
    return images;
  }

  // Upload an external still (for example one made in another tool): it
  // lands in the same library, labelled uploaded — never IFund-generated.
  async function uploadStill(file, apply) {
    if (!file || busy) return;
    setBusy("upload"); setError("");
    try {
      const receipt = await uploadMyMedia(authClient(), file, { source: "uploaded", expectedOwnerId:projectOwnerId });
      const images = await refreshLibrary();
      const row = images.find((item) => item.id === receipt.id);
      if (!row) throw new Error("The still was uploaded but is not in your library list yet. Refresh in a moment.");
      apply({ media_id: row.id, file_name: row.file_name, provenance: row.provenance || "uploaded" });
      setMessage("Still uploaded to your library and labelled as an uploaded image.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That still could not be uploaded.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  // Frame-level loop: pause-point frame out of the finished video via
  // canvas, saved to the library, then edited or used as the start
  // frame to regenerate that segment.
  async function extractFrame() {
    if (!previewUrl || busy) return;
    setBusy("extract"); setError("");
    try {
      const video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.src = previewUrl;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("That video could not be read for a frame."));
      });
      const at = Math.min(Math.max(0, Number(extractAt) || 0),
        Math.max(0, (video.duration || 0) - 0.05));
      await new Promise((resolve, reject) => {
        video.onseeked = resolve;
        video.onerror = () => reject(new Error("That frame could not be reached."));
        video.currentTime = at;
      });
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("That frame could not be captured.");
      const file = new File([blob], "extracted-frame.jpg", { type: "image/jpeg" });
      const receipt = await uploadMyMedia(authClient(), file, { source: "extracted-frame", expectedOwnerId:projectOwnerId });
      const images = await refreshLibrary();
      const row = images.find((item) => item.id === receipt.id);
      const frame = { media_id: receipt.id, file_name: row?.file_name || file.name,
        provenance: row?.provenance || "extracted-frame" };
      if (!mounted.current) return;
      setExtracted({ file, url: URL.createObjectURL(blob), frame });
      setMessage("Frame extracted at " + at.toFixed(1) + "s and saved to your library. Edit it, or use it as the start frame to regenerate this segment.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "That frame could not be extracted.");
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  function moveScene(index, delta) {
    setScenes((current) => {
      const next = [...current];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  // Type-to-find library picker: type part of a file name, tap the still.
  // Provenance is shown on every option and on the chosen frame.
  function framePicker({ label, value, onChange, hint }) {
    const listId = "frames-" + label.replace(/[^a-z]+/gi, "-").toLowerCase();
    return (
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">{label}</legend>
        {value ? (
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
            <FrameThumb frame={value} libraryImages={libraryImages} />
            <span className="font-semibold">{value.url ? value.url : value.file_name || "Library still"}</span>
            <ProvenanceBadge frame={value} />
          </div>
        ) : <p className="text-xs text-muted-foreground">{hint}</p>}
        <div className="space-y-2">
          <label className="block text-sm font-medium">Find a still in your library
            <input className={field} type="search" autoComplete="off" inputMode="search"
              disabled={Boolean(busy)} placeholder="Type part of the file name…"
              value={stillQuery[label] || ""}
              onChange={(e) => setStillQuery((current) => ({ ...current, [label]: e.target.value }))} />
          </label>
          {libraryImages.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No library stills yet — generate one above, upload below, or{" "}
              <button type="button" className="min-h-11 font-semibold underline" disabled={Boolean(busy)}
                onClick={() => refreshLibrary().catch(() => setLibraryError("Your media library could not be loaded."))}>
                refresh your library</button>.
            </p>
          ) : (
            <ul className="space-y-1" aria-label={label + " library options"}>
              {libraryImages
                .filter((row) => !stillQuery[label] ||
                  row.file_name.toLowerCase().includes(stillQuery[label].toLowerCase()))
                .slice(0, 8)
                .map((row) => (
                  <li key={row.id}>
                    <button type="button" disabled={Boolean(busy)}
                      className="flex min-h-11 w-full flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2 text-left text-sm font-medium disabled:opacity-60"
                      onClick={() => {
                        onChange({ media_id: row.id, file_name: row.file_name,
                          description: row.prompt_description || "",
                          provenance: row.provenance || "uploaded" });
                        if (label === "Start frame" && !promptEditedRef.current && row.prompt_description)
                          setPrompt(motionPromptForImage(row.prompt_description));
                      }}>
                      <span className="min-w-0 flex-1 break-words">{row.file_name}</span>
                      <ProvenanceBadge frame={row} />
                    </button>
                  </li>
                ))}
            </ul>
          )}
          {libraryImages.length > 0 && stillQuery[label] &&
            libraryImages.filter((row) =>
              row.file_name.toLowerCase().includes(stillQuery[label].toLowerCase())).length === 0 && (
            <p className="text-xs text-muted-foreground">{`No still matches that search — clear it to see all ${libraryImages.length}.`}</p>
          )}
        </div>
        <label className="block text-sm font-medium">Or upload a still
          <input className={field} type="file" accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={Boolean(busy)}
            onChange={(e) => { uploadStill(e.target.files?.[0], onChange); e.target.value = ""; }} />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            Stills from other tools are welcome — they are labelled uploaded, never IFund-generated.
          </span>
        </label>
        <label className="block text-sm font-medium">Or a public image link
          <input className={field} type="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
            inputMode="url" maxLength={2048} disabled={Boolean(busy)}
            value={value?.url || ""}
            onChange={(e) => onChange(e.target.value.trim() ? { url: e.target.value.trim() } : null)}
            placeholder="https://… an image you have the right to animate" />
        </label>
        {value && (
          <button type="button" className={button} disabled={Boolean(busy)}
            onClick={() => onChange(null)}>Clear {label.toLowerCase()}</button>
        )}
      </fieldset>
    );
  }

  // Generated content links to the owner's donation page: both Post
  // carry-overs append it to the caption exactly once.
  // undefined = still resolving; null = no donation page yet. An
  // explicit owned campaign (from Media Studio) wins over the default.
  const donationCampaign = campaignsLoaded
    ? pickDonationCampaign(campaigns, donationCampaignId) : undefined;
  const donationUrl = donationCampaign
    ? donationPageUrl(window.location.origin, donationCampaign.id) : "";
  const postCaption = captionWithDonationLink(
    caption || prompt, donationUrl, donationCampaign?.title);

  if (availability !== "enabled") {
    // Image generation is independent of video availability: never hide
    // the embedded image studio behind a video status check.
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <section className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-label="Video generation status">
          <h2 className="text-xl font-semibold">Video generation</h2>
          <p className="text-sm text-muted-foreground">
            {availability === "checking"
              ? "Checking whether video generation is enabled…"
              : availability === "unreachable"
                ? <>Couldn't check video status. Refresh, or upload in the Editor tab.</>
                : <>Video generation is turned off on this deployment — this Studio will not pretend to generate a video. Upload in the Editor.</>}
          </p>
        </section>
        {imageStudio}
      </div>
    );
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 rounded-2xl border border-border bg-card p-3 sm:gap-3 sm:p-5" aria-label="Video generation">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold sm:text-xl">Video generation</h2>
        <p className="hidden text-sm text-muted-foreground sm:block">
          {provider === "executive-concierge"
            ? <>Short campaign video, prepared for you by the automated concierge. Queued — lands in your private library.</>
            : <>Short AI campaign video. Saved to your private library.</>}
        </p>
        <MediaLibraryLink />
      </div>
      <TrialCreationBalance />
      <PremiumOpportunity context="video" />
      {pilot && pilot.entries.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Free pilot: {pilot.entries.map((entry) =>
            `${entry.remaining_seconds} of ${plural(entry.quota_seconds,"second")} left (${entry.model})`).join(" · ")}
          {pilot.expiresAt ? ` · pilot ends ${new Date(pilot.expiresAt).toLocaleDateString()}` : ""}.
          When the pilot fills, generation pauses — it never switches to paid generation on its own.
        </p>
      )}
      {/* Not a <form>: the Image tab embeds AIImageStudio, which owns its
          own form. Nested forms made the image submit bubble into video
          validation, switching tabs and looking like a silent reset. */}
      <div className="ifund-unified-editor" role="group" aria-label="Unified image and video editor">
        {!activeSection&&<div role="tablist" aria-label="Editor sections" className="ifund-unified-tabs">
          {EDITOR_TABS.map(([id, label, fullLabel]) => (
            <button key={id} type="button" role="tab" id={"unified-tab-" + id}
              aria-selected={editorTab === id} aria-controls={"unified-panel-" + id} aria-label={fullLabel}
              className="ifund-unified-tab" onClick={() => { setEditorTab(id); setMessage(""); setError("");
              if (id === "image" || id === "storyboard")
                refreshLibrary().catch(() => {}); }}>
              {label}
            </button>
          ))}
        </div>}
        <div role="tabpanel" id="unified-panel-image" aria-label="Image tools"
          hidden={editorTab !== "image"} className="ifund-unified-panel space-y-4">
          {imageStudio}
          <p className="text-sm text-muted-foreground">
            Generate or edit stills right here — they save to your library —
            then pick the exact start and end frames here. Uploaded stills from other tools
            work the same way and stay labelled uploaded.
          </p>
          {libraryError && <p role="alert" className="ifund-feedback-error">{libraryError}</p>}
          {framePicker({ label: "Start frame", value: startFrame, onChange: setStartFrame,
            hint: "Optional. The video animates from this exact still." })}
          {framePicker({ label: "End frame", value: endFrame, onChange: setEndFrame,
            hint: "Optional. The video finishes on this exact still. Needs the approved generator on your host or the concierge." })}
          {[startFrame, endFrame, ...scenes.map((scene) => scene.frame)].some((frame) => frame?.url) && (
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 size-5 shrink-0" checked={rightsConfirmed}
                disabled={Boolean(busy)} onChange={(e) => setRightsConfirmed(e.target.checked)} />
              <span>I confirm these linked images are mine or I have the right to animate them. The renderer receives the image links to generate the video.</span>
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            Library stills stay private: your server or the concierge downloads them through
            IFund, and the IFund video provider gets a one-job signed link — never a public URL.
            Frame videos generate at 720p/1080p.
          </p>
        </div>
        <div role="tabpanel" id="unified-panel-video" aria-label="Video tools"
          hidden={editorTab !== "video"} className="ifund-unified-panel space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Where this video is made</legend>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="radio" name="video-provider" className="mt-1 size-5 shrink-0"
              checked={providerChoice === "platform"} disabled={Boolean(busy) || !platformEnabled}
              onChange={() => setProviderChoice("platform")} />
            <span>
              {provider === "executive-concierge"
                ? "Prepared for you (automated concierge)"
                : "IFund video provider"}
              <span className="block text-xs font-normal text-muted-foreground">
                {platformEnabled
                  ? provider === "executive-concierge"
                    ? "The automated concierge checks the queue about every 15 minutes and prepares it from your campaign or plan. Queued — lands in your library."
                    : "Rendered by IFund's video provider. Saved to your private library."
                  : "Not available on this deployment right now."}
              </span>
            </span>
          </label>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="radio" name="video-provider" className="mt-1 size-5 shrink-0"
              checked={providerChoice === "self-hosted"} disabled={Boolean(busy) || !selfHostedAvailable}
              onChange={() => setProviderChoice("self-hosted")} />
            <span>
              My own server (self-hosted)
              <span className="block text-xs font-normal text-muted-foreground">
                The IFund-approved generator package (Wan2.2-TI2V-5B) running on your host — faster generation on your GPU, free. Speed depends on your hardware; nothing is promised beyond what your machine reports.
                {!selfHostedAvailable ? " Not available on this deployment right now." : ""}
              </span>
            </span>
          </label>
        </fieldset>
        {providerChoice === "self-hosted" && (
          <div className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Your server setup</h3>
              <a href="/help/self-hosted-video" className="text-sm font-semibold underline">
                Setup guide
              </a>
            </div>
            <p className="text-xs text-muted-foreground">
              On a phone? Generate, edit, and publish here while your computer does the
              rendering through the Connector. Rendering on the phone itself needs about
              12 GB of RAM for a light model and is slow — the guide explains the honest limits.
            </p>
            <label className="block text-sm font-medium">Server type
              <select className={field} value={serverType} disabled={Boolean(busy || serverBusy)}
                onChange={(e) => setServerType(e.target.value)}>
                {SERVER_TYPES.map(([value, label]) =>
                  <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {serverType !== "connector" ? (
              <label className="block text-sm font-medium">Server address
                <input className={field} type="url" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url"
                  maxLength={2048}
                  value={serverUrl} disabled={Boolean(busy || serverBusy)}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://your-server.example.com" />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Must be a public HTTPS address without API-key authentication. For password-protected or local servers use the IFund Connector — no port forwarding.
                </span>
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">
                The Connector script runs next to ComfyUI on your computer and picks up
                your jobs from IFund. Save to get its token, start it, then test.
              </p>
            )}
                        <label className="block text-sm font-medium">Model
              <input className={field} type="text" maxLength={120}
                value={serverModel} disabled={Boolean(busy || serverBusy)}
                onChange={(e) => setServerModel(e.target.value)} />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Wan2.2-TI2V-5B does text-to-video and image-to-video, fits 8 GB GPU
                memory with ComfyUI offloading (12 GB is the realistic target), and has
                no sound of its own — add narration or music in the editor.
              </span>
            </label>
            <CollapsibleSection title="Use your own ComfyUI workflow (optional)" accent="fuchsia" defaultOpen={false}
              ariaLabel="Use your own ComfyUI workflow"
              description="Paste a ComfyUI workflow in API format. Placeholders __IFUND_PROMPT__, __IFUND_WIDTH__, __IFUND_HEIGHT__, __IFUND_LENGTH__, __IFUND_FPS__ and __IFUND_SEED__ are filled in per job.">
              <label className="block text-sm font-medium">Workflow JSON
                <textarea className={field} rows={4} maxLength={60000}
                  value={serverWorkflow} disabled={Boolean(busy || serverBusy)}
                  onChange={(e) => setServerWorkflow(e.target.value)}
                  placeholder={server?.workflow_saved
                    ? "A workflow is saved — paste a new one to replace it"
                    : "Leave blank for the built-in Wan2.2-TI2V-5B workflow"} />
              </label>
            </CollapsibleSection>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={button} onClick={saveServer}
                disabled={Boolean(busy || serverBusy)}>
                {serverBusy === "save" ? "Saving…" : "Save setup"}
              </button>
              <button type="button" className={button} onClick={testServer}
                disabled={Boolean(busy || serverBusy)}>
                {serverBusy === "test" ? "Testing…" : "Test connection"}
              </button>
              {server && (
                <button type="button" className={button} onClick={removeServer}
                  disabled={Boolean(busy || serverBusy)}>
                  {serverBusy === "remove" ? "Removing…" : "Remove setup"}
                </button>
              )}
            </div>
            {server?.last_test_at && (
              <p role="status" className="text-xs text-muted-foreground">
                Last test {new Date(server.last_test_at).toLocaleString()}:{" "}
                {server.last_test_ok ? "passed" : "did not pass"}
                {server.last_test_detail ? " — " + server.last_test_detail : ""}
              </p>
            )}
            {connectorToken && (
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  Connector token — shown once, copy it now:
                </p>
                <code className="block break-all rounded-xl border border-border bg-background px-3 py-2 text-xs">
                  {connectorToken}
                </code>
                <p className="text-xs text-muted-foreground">
                  Run on your computer:{" "}
                  <code>IFUND_CONNECTOR_TOKEN=&lt;token&gt; python3 ifund-video-connector.py</code>
                  {" "}Keep the token on that computer; saving again replaces it.
                </p>
              </div>
            )}
            {serverError && <p role="alert" className="ifund-feedback-error">{serverError}</p>}
            {serverMessage && <p role="status" className="ifund-feedback-success">{serverMessage}</p>}
          </div>
        )}
        {campaigns.length > 0 && (
          <label className="block text-sm font-medium">Campaign this video is for
            <select className={field} value={campaignId} disabled={Boolean(busy)}
              onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Choose a campaign…</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>{campaign.title || "Untitled campaign"}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Uses this campaign's story and cover.
            </span>
          </label>
        )}
        {!campaignId && !promptValues && (
          <>
            <label className="block text-sm font-medium">Goal or plan this video promotes
              <input className={field} type="text" maxLength={120}
                value={goalTitle} disabled={Boolean(busy)}
                onChange={(e) => setGoalTitle(e.target.value)}
                placeholder="e.g. A tools library for our neighborhood" />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                No campaign? Name the goal — every video needs a subject.
              </span>
            </label>
            <label className="block text-sm font-medium">Goal category (optional)
              <input className={field} type="text" maxLength={60}
                value={goalCategory} disabled={Boolean(busy)}
                onChange={(e) => setGoalCategory(e.target.value)}
                placeholder="e.g. community" />
            </label>
          </>
        )}
        {!promptValues&&<label className="block text-sm font-medium">Describe the video
          <textarea className={field} rows={3} maxLength={900}
            value={prompt} disabled={Boolean(busy)}
            onChange={(e) => { promptEditedRef.current = true; setPrompt(e.target.value); }}
            placeholder="Describe how this image should move" />
        </label>
        }
        {startFrame || endFrame || scenes.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {startFrame && <FrameThumb frame={startFrame} libraryImages={libraryImages} />}
            <p>
              Frames: {startFrame ? <>start — {startFrame.file_name || "library still"} <ProvenanceBadge frame={startFrame} /></> : "no start frame"}
              {endFrame ? " · end — " + provenanceLabel(endFrame) : ""}
              {scenes.length > 0 ? " · " + scenes.length + " storyboard scene" + (scenes.length === 1 ? "" : "s") : ""}.
              Change them in the Image and Storyboard tabs — same project.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No frames yet. Pick start/end stills in the Image tab, or build a storyboard — or generate from words alone.</p>
        )}
        <div className="ifund-card-grid grid gap-4 sm:grid-cols-3">
          <label className="block text-sm font-medium">Resolution
            <select className={field} value={(startFrame || endFrame) && resolution === "480P" ? "720P" : resolution} disabled={Boolean(busy)} onChange={(e) => setResolution(e.target.value)}>
              {RESOLUTIONS.filter(([value]) => !(startFrame || endFrame) || value !== "480P")
                .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Format
            <select className={field} value={ratio} disabled={Boolean(busy)} onChange={(e) => setRatio(e.target.value)}>
              {RATIOS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Length (seconds)
            <select className={field} value={duration} disabled={Boolean(busy)} onChange={(e) => setDuration(Number(e.target.value))}>
              {[3, 4, 5, 6, 7, 8, 9, 10].map((seconds) => <option key={seconds} value={seconds}>{seconds}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          Illustrative scenes only — never pass AI people off as real. One idea per video, with one clear ask.
        </p>
        {job && ACTIVE_STATES.has(job.state) && (
          <p role="status" className="text-sm text-muted-foreground">
            Generation in progress ({job.state.replace("_", " ")}). Keep this tab open. If the connection drops,
            the job is saved and resumes with the same description.
          </p>
        )}
        {job?.state === "awaiting_concierge" && (
          <p role="status" className="text-sm text-muted-foreground">
            {job.claimed_at &&
              Date.now() - new Date(job.claimed_at).getTime() < 45 * 60 * 1000
              ? <>The automated concierge is preparing your video now
                  {job.campaign_id ? " from your campaign" : " from your plan"}.</>
              : <>Queued with the automated concierge, which checks the queue about every
                  15 minutes and prepares your video
                  {job.campaign_id ? " from your campaign" : " from your plan"} — so this
                  takes a little while, not seconds.</>}
            {typeof job.queue_position === "number"
              ? job.queue_position <= 1
                ? " Yours is next in the queue."
                : ` Yours is number ${job.queue_position} in the queue` +
                  (typeof job.queue_pending === "number" && job.queue_pending > job.queue_position
                    ? ` of ${job.queue_pending} waiting.` : ".")
              : queueDepth === null
                ? ""
                : queueDepth <= 1
                  ? " Yours is next in the queue."
                  : ` There ${queueDepth - 1 === 1 ? "is 1 video" : `are ${queueDepth - 1} videos`} ahead of yours in the queue.`}{" "}
            {job.created_at && (
              <>Waiting since {new Date(job.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. </>
            )}
            When ready, the finished video will be saved
            to your private media library, like an upload.
            <span className="mt-3 block"><MediaLibraryLink label="Open your media library" hint="Your finished video will appear here" /></span>
          </p>
        )}
        {job?.provider === "self-hosted" && SELF_HOSTED_ACTIVE_STATES.has(job.state) && (
          <div className="space-y-3">
            <p role="status" className="text-sm text-muted-foreground">
              {job.state === "awaiting_self_hosted"
                ? "Waiting for your server to pick this up"
                : job.state === "saving" ? "Saving the finished video to your library" : "Rendering on your server"}
              {" "}— {Math.floor(elapsedSeconds / 60)}m {elapsedSeconds % 60}s elapsed
              {typeof job.progress === "number" ? `, ${Math.round(job.progress)}% reported by your server` : ""}.
              Keep your server or Connector running. The finished video lands in your
              private media library, labeled “Generated on your server”.
            </p>
            {job.error && <p role="alert" className="ifund-feedback-error">{job.error}</p>}
            {!busy && (
              <button type="button" className={button} onClick={checkAgain}>
                Check again
              </button>
            )}
          </div>
        )}
        {job?.state === "provider_completed" && (
          <div className="space-y-3">
            <p role="alert" className="ifund-feedback-error">
              {job.error || "Your video was generated but could not be saved yet."}
            </p>
            <button type="button" className={button} onClick={retrySave} disabled={Boolean(busy)}>
              {busy === "save" ? "Saving…" : "Retry saving the finished video"}
            </button>
          </div>
        )}
        <CollapsibleSection title="Your video jobs" accent="cyan" defaultOpen={false}
          description="Queued and finished videos stay listed here after you leave and come back.">
          <div className="space-y-3">
            {myJobsError && <p role="alert" className="ifund-feedback-error">{myJobsError}</p>}
            {myJobs === null && !myJobsError && (
              <p role="status" className="text-sm text-muted-foreground">Loading your video jobs…</p>
            )}
            {myJobs?.length === 0 && (
              <p className="text-sm text-muted-foreground">No video jobs yet. Generate one above and it will be listed here until it lands in your library.</p>
            )}
            {myJobs?.length > 0 && (
              <ul className="space-y-2" aria-label="Your recent video jobs">
                {myJobs.map((row) => (
                  <li key={row.request_id} className="space-y-1 rounded-xl border border-border p-3 text-sm">
                    <p className="font-semibold">
                      {JOB_STATE_LABELS[row.state] || row.state.replace(/_/g, " ")}
                      {row.state === "awaiting_concierge" && typeof row.queue_position === "number"
                        ? row.queue_position <= 1
                          ? " · next in the queue"
                          : ` · number ${row.queue_position} in the queue`
                        : ""}
                      {row.provider === "self-hosted" ? " · on your server" : ""}
                    </p>
                    {typeof row.prompt === "string" && row.prompt && (
                      <p className="text-muted-foreground">{row.prompt}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Started {new Date(row.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      {row.state === "awaiting_concierge"
                        ? " · the automated concierge checks about every 15 minutes; you can cancel it below until it is picked up, and the finished video will be saved to your private media library."
                        : ""}
                    </p>
                    {["awaiting_concierge", "awaiting_self_hosted", "submitted"].includes(row.state) && !row.claimed_at && (
                      <button type="button" className={button} disabled={Boolean(busy)}
                        onClick={async () => {
                          setBusy("cancelling"); setError("");
                          try {
                            const token = await sessionToken();
                            await api(`/api/ai/videos/jobs/${row.request_id}/cancel`, token, "POST", {});
                            setMessage("That queued video was cancelled. No video was generated.");
                            await loadMyJobs();
                          } catch (e) { setError(e.message); }
                          finally { setBusy(""); }
                        }}>
                        Cancel this queued video
                      </button>
                    )}
                    {row.state === "failed" && row.error && (
                      <p role="alert" className="ifund-feedback-error">{row.error}</p>
                    )}
                    {row.state === "failed" && row.campaign_id && typeof row.prompt === "string" && (
                      <button type="button" className={button} disabled={Boolean(busy)}
                        onClick={() => {
                          promptEditedRef.current = true;
                          setPrompt(row.prompt);
                          setCampaignId(row.campaign_id);
                          requestId.current = "";
                          setError("");
                          setMessage("That video's description and campaign are filled in above. Tap Generate to queue it again — a new try uses a new AI creation.");
                        }}>
                        Use this prompt again
                      </button>
                    )}
                    {row.state === "completed" && (
                      <MediaLibraryLink label="Open it in your media library" hint="Finished videos are saved there" />
                    )}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className={button} disabled={Boolean(busy)}
              onClick={() => loadMyJobs()}>
              Refresh job list
            </button>
          </div>
        </CollapsibleSection>
        </div>
        <div role="tabpanel" id="unified-panel-storyboard" aria-label="Storyboard tools"
          hidden={editorTab !== "storyboard"} className="ifund-unified-panel space-y-4">
          <p className="text-sm text-muted-foreground">
            Sequence your stills into scenes. Each scene animates from its still with its own
            prompt and length, in this order. Storyboards render with the approved generator on your host or with
            the concierge, which join the scenes.
          </p>
          {framePicker({ label: "Scene still", value: sceneStill, onChange: setSceneStill,
            hint: "Pick the still for the next scene, then add the scene." })}
          <button type="button" className={button} disabled={Boolean(busy) || scenes.length >= 8}
            onClick={() => { setScenes((current) => [...current,
              { frame: sceneStill, prompt: "", duration: 5 }]); setSceneStill(null); }}>
            Add scene{scenes.length >= 8 ? " (8 maximum)" : ""}
          </button>
          {scenes.map((scene, index) => (
            <fieldset key={index} className="space-y-2 rounded-xl border border-border p-3">
              <legend className="px-1 text-sm font-medium">Scene {index + 1}</legend>
              <p className="text-xs text-muted-foreground">
                {scene.frame
                  ? (scene.frame.url || scene.frame.file_name || "Library still") + " — " + provenanceLabel(scene.frame)
                  : "No still — this scene generates from words."}
              </p>
              <label className="block text-sm font-medium">Scene prompt
                <textarea className={field} rows={2} maxLength={300} value={scene.prompt}
                  disabled={Boolean(busy)}
                  onChange={(e) => setScenes((current) => current.map((item, i) =>
                    i === index ? { ...item, prompt: e.target.value } : item))}
                  placeholder="What happens in this scene" />
              </label>
              <label className="block text-sm font-medium">Scene length (seconds)
                <select className={field} value={scene.duration} disabled={Boolean(busy)}
                  onChange={(e) => setScenes((current) => current.map((item, i) =>
                    i === index ? { ...item, duration: Number(e.target.value) } : item))}>
                  {[3, 4, 5, 6, 7, 8, 9, 10].map((seconds) =>
                    <option key={seconds} value={seconds}>{seconds}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={Boolean(busy) || index === 0}
                  onClick={() => moveScene(index, -1)}>Move up</button>
                <button type="button" className={button}
                  disabled={Boolean(busy) || index === scenes.length - 1}
                  onClick={() => moveScene(index, 1)}>Move down</button>
                <button type="button" className={button} disabled={Boolean(busy)}
                  onClick={() => setScenes((current) => current.filter((_, i) => i !== index))}>
                  Remove scene</button>
              </div>
            </fieldset>
          ))}
        </div>
        <div role="tabpanel" id="unified-panel-audio" aria-label="Audio tools"
          hidden={editorTab !== "audio" || Boolean(onVideoReady)} className="ifund-unified-panel space-y-4">
          {!onVideoReady && (job?.state === "completed" && job?.media_id ? (
            <>
              <p className="text-sm text-muted-foreground">
                Generated videos are silent until you attach a clip — narration, music, or
                effects play in sync with live sound bars.
              </p>
              <SoundtrackPicker videoMediaId={job.media_id} videoTitle="this video" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sound attaches to the finished video. Generate in the Video tab first — the
              project stays put while you switch tabs — then add narration or music here.
            </p>
          ))}
        </div>
        <div role="tabpanel" id="unified-panel-publish" aria-label="Publish tools"
          hidden={editorTab !== "publish"} className="ifund-unified-panel space-y-4">
        {previewUrl && (
          <div className="space-y-3">
            {!onVideoReady && <VideoWithSoundtrack videoSrc={previewUrl} videoMediaId={job?.media_id} label="Generated video preview" />}
            <p role="status" className="text-sm font-semibold">
              {job?.provenance ? job.provenance + " — saved" : "Saved"} to your private media library.
            </p>
            {!onVideoReady && <>
            <label className="block text-sm font-medium">Caption
              <textarea className={field} rows={3} maxLength={1000} value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Say what this video is about…" />
            </label>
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
            {job?.media_id && (
              <Link className={button + " inline-flex items-center"}
                to={"/social?attachMedia=" + encodeURIComponent(job.media_id) +
                  "&caption=" + encodeURIComponent(postCaption)}>
                Post to IFund Social — video and caption carry over
              </Link>
            )}
            </>}
            <MediaLibraryLink label="Open it in your media library" />
            <div className="flex flex-wrap gap-3">
              <button type="button" className={button} onClick={retrySave} disabled={Boolean(busy)}>
                {busy === "save" ? "Saving…" : "Save again to private media library"}
              </button>
              {onSendToEditor && previewFile && (
                <button type="button" className={button}
                  onClick={() => onSendToEditor({ file: previewFile, url: previewUrl, kind: "video", mediaId: job?.media_id || "",provenance:job?.provenance||"uploaded" })}>
                  Edit
                </button>
              )}
              <a href={previewUrl} download={previewFile?.name || "ifund-generated-video.mp4"} className={button}>Download video</a>
            </div>
          </div>
        )}
          {previewUrl && (
            <fieldset className="space-y-2 rounded-xl border border-border p-3">
              <legend className="px-1 text-sm font-medium">Extract a frame</legend>
              <label className="block text-sm font-medium">At second
                <input className={field} type="number" inputMode="decimal" min="0" step="0.1" value={extractAt}
                  disabled={Boolean(busy)}
                  onChange={(e) => setExtractAt(e.target.value)} />
              </label>
              <button type="button" className={button} disabled={Boolean(busy)}
                onClick={extractFrame}>
                {busy === "extract" ? "Extracting…" : "Extract frame to library"}
              </button>
              {extracted && (
                <div className="space-y-2">
                  <img src={extracted.url} alt="Extracted frame" className="max-h-48 w-full rounded-xl object-contain" />
                  <div className="flex flex-wrap gap-2">
                    {onSendToEditor && (
                      <button type="button" className={button}
                        onClick={() => onSendToEditor({ file: extracted.file, url: extracted.url, kind: "image",mediaId:extracted.frame?.media_id,provenance:extracted.frame?.provenance||"uploaded" })}>
                        Edit this frame</button>
                    )}
                    <button type="button" className={button} disabled={Boolean(busy)}
                      onClick={() => { setStartFrame(extracted.frame); requestId.current = "";
                        setEditorTab("video");
                        setMessage("Extracted frame is now the start frame. Describe the change and generate to regenerate this segment."); }}>
                      Use as start frame and regenerate</button>
                  </div>
                </div>
              )}
            </fieldset>
          )}
          {!previewUrl && !onVideoReady && (
            <p className="text-sm text-muted-foreground">
              Nothing to publish yet. The finished video lands here and in your private
              library — send it to the Editor, attach it to a campaign or post, or download it.
            </p>
          )}
          <MediaLibraryLink label="Open your media library" />
        </div>
        <div className="ifund-unified-messages">
          {error && <p role="alert" className="ifund-feedback-error">{error}</p>}
          {message && <p role="status" className="ifund-feedback-success">{message}</p>}
          {draftMessage && <p role="status" className="text-xs text-muted-foreground">{draftMessage}</p>}
        </div>
        {!activeSection&&<div className="ifund-unified-bar">
          <button type="button" className={button} onClick={saveDraft} disabled={Boolean(busy)} aria-label="Save project">
            Save
          </button>
          <button type="button" onClick={generate} className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-60" disabled={Boolean(busy)}>
            {busy === "generate" ? "Generating…" : "Generate"}
          </button>
          {job?.media_id && previewFile ? (
            <Link className={button + " inline-flex items-center justify-center"}
              to={"/social?attachMedia=" + encodeURIComponent(job.media_id) +
                "&caption=" + encodeURIComponent(postCaption)}>
              Post
            </Link>
          ) : (
            <button type="button" className={button} disabled={!previewFile || Boolean(busy)}
              onClick={() => setEditorTab("publish")}>
              Post
            </button>
          )}
        </div>}
      </div>
    </section>
  );
}
