import { useEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { listMyMedia, downloadMyMedia } from "@/api/memberMedia";
import { listOwnerCampaigns } from "@/api/ownerCampaigns";
import PremiumOpportunity from "@/components/subscriptions/PremiumOpportunity";
import TrialCreationBalance from "@/components/subscriptions/TrialCreationBalance";
import VideoWithSoundtrack from "@/components/media/VideoWithSoundtrack";
import SoundtrackPicker from "@/components/media/SoundtrackPicker";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { plural } from "@/lib/plural.mjs";
import MediaLibraryLink from "@/components/media/MediaLibraryLink";

const field = "mt-2 w-full min-h-11 rounded-xl border border-input bg-background px-4 py-2";
const button = "ifund-interactive min-h-11 rounded-xl border border-border px-4 py-2 font-semibold disabled:opacity-60";

const RESOLUTIONS = [
  ["480P", "480p — fastest, lowest provider cost"],
  ["720P", "720p"],
  ["1080P", "1080p — highest provider cost"],
];
const RATIOS = [
  ["adaptive", "Adaptive"],
  ["9:16", "Vertical 9:16 (Shorts/Reels)"],
  ["16:9", "Wide 16:9"],
  ["1:1", "Square 1:1"],
  ["4:3", "Classic 4:3"],
  ["3:4", "Portrait 3:4"],
];
const ACTIVE_STATES = new Set(["submitted", "running", "provider_pending"]);
const SELF_HOSTED_ACTIVE_STATES = new Set(["awaiting_self_hosted", "running", "provider_pending"]);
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
 * Concierge jobs are queued instead — the site AI prepares the video
 * from the chosen campaign and it lands in the library when ready; the
 * queued state says so plainly and never fakes an instant result.
 * A generated video is never discarded because saving failed — the job
 * keeps the finished generation and Advance retries only the save. When
 * the deployment has not enabled the provider flag, this section says so
 * plainly instead of pretending to generate.
 */
export default function AIVideoStudio({ onSendToEditor } = {}) {
  const [availability, setAvailability] = useState("checking");
  const [platformEnabled, setPlatformEnabled] = useState(false);
  const [selfHostedAvailable, setSelfHostedAvailable] = useState(false);
  const [providerChoice, setProviderChoice] = useState("platform");
  const [provider, setProvider] = useState(null);
  const [server, setServer] = useState(null);
  const [serverLoaded, setServerLoaded] = useState(false);
  const [serverType, setServerType] = useState("connector");
  const [serverUrl, setServerUrl] = useState("");
  const [serverKey, setServerKey] = useState("");
  const [serverModel, setServerModel] = useState("Wan2.2-TI2V-5B");
  const [serverWorkflow, setServerWorkflow] = useState("");
  const [connectorToken, setConnectorToken] = useState("");
  const [serverBusy, setServerBusy] = useState("");
  const [serverError, setServerError] = useState("");
  const [serverMessage, setServerMessage] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pilot, setPilot] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [campaignId, setCampaignId] = useState("");
  const [goalTitle, setGoalTitle] = useState("");
  const [goalCategory, setGoalCategory] = useState("");
  const [prompt, setPrompt] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [resolution, setResolution] = useState("480P");
  const [ratio, setRatio] = useState("9:16");
  const [duration, setDuration] = useState(5);
  const [job, setJob] = useState(null);
  const [queueDepth, setQueueDepth] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewFile, setPreviewFile] = useState(null);
  const mounted = useRef(true);
  const objectUrl = useRef("");
  const requestId = useRef("");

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
      .then((rows) => { if (mounted.current) setCampaigns(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (mounted.current) setCampaigns([]); });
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
    const imageMode = imageUrl.trim().length > 0;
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
            ...(imageMode ? { image_url: imageUrl.trim(), rights_confirmed: rightsConfirmed } : {}),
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
    setPreviewFile(new File([blob], row.file_name, { type: row.content_type }));
  }

  function serverConfigBody() {
    return {
      type: serverType,
      ...(serverUrl.trim() ? { base_url: serverUrl.trim() } : {}),
      ...(serverKey ? { api_key: serverKey } : {}),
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
      setServerKey("");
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
        (server.base_url || "") !== serverUrl.trim() || Boolean(serverKey);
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
      setServer(null); setServerKey("");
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
    // Concierge jobs are queued, not run by Advance: the executive
    // concierge — an outside agent, not an on-site model — picks the job
    // up and prepares the video off-platform. Poll the job itself for a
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
    if (busy) return;
    if (prompt.trim().length < 20 || prompt.trim().length > 900) {
      setError("Describe the video in 20 to 900 characters.");
      return;
    }
    if (imageUrl.trim() && !rightsConfirmed) {
      setError("Confirm you have the right to animate that image before generating.");
      return;
    }
    if (providerChoice === "self-hosted" && !server) {
      setError("Set up your own server first — save the setup above, test the connection, then generate.");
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
        setMessage("Your video is queued with the executive concierge — an outside agent " +
          "prepares it by hand from your campaign or plan, so it takes a little while, not seconds. " +
          "When ready, it will be saved to your private media library, like an upload — open it from the library link here.");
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
        setMessage(finished.provider === "self-hosted"
          ? "Generated on your server and saved to your private media library. Attach it to a social post, or send it to the Editor."
          : "Video generated and saved to your private media library. Attach it to a social post, or send it to the Editor.");
        requestId.current = "";
      } else
        setMessage("Your video is still generating. Check back in a moment — nothing was lost.");
    } catch (cause) {
      if (mounted.current) setError(cause?.message || "Video generation failed.");
    } finally {
      if (mounted.current) setBusy("");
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

  if (availability !== "enabled") {
    return (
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
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Video generation">
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Video generation</h2>
        <p className="text-sm text-muted-foreground">
          {provider === "executive-concierge"
            ? <>Short campaign video, prepared for you. Queued — lands in your private library.</>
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
      <form onSubmit={generate} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Where this video is made</legend>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="radio" name="video-provider" className="mt-1 size-5 shrink-0"
              checked={providerChoice === "platform"} disabled={Boolean(busy) || !platformEnabled}
              onChange={() => setProviderChoice("platform")} />
            <span>
              {provider === "executive-concierge"
                ? "Prepared for you (concierge)"
                : "IFund video provider"}
              <span className="block text-xs font-normal text-muted-foreground">
                {platformEnabled
                  ? provider === "executive-concierge"
                    ? "An outside agent prepares it by hand from your campaign or plan. Queued — lands in your library."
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
                Detailed video models on your own computer. Free — uses your GPU.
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
                <input className={field} type="url" autoComplete="off" autoCapitalize="off"
                  spellCheck={false} inputMode="url" maxLength={2048}
                  value={serverUrl} disabled={Boolean(busy || serverBusy)}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://your-server.example.com" />
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Must be a public https address. A computer at home with no public
                  address uses the IFund Connector instead — no port forwarding.
                </span>
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">
                The Connector script runs next to ComfyUI on your computer and picks up
                your jobs from IFund. Save to get its token, start it, then test.
              </p>
            )}
            <label className="block text-sm font-medium">API key (optional)
              <input className={field} type="password" autoComplete="off" maxLength={512}
                value={serverKey} disabled={Boolean(busy || serverBusy)}
                onChange={(e) => setServerKey(e.target.value)}
                placeholder={server?.api_key_saved
                  ? "A key is saved — leave blank to keep it"
                  : "Only if your server requires one"} />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Stored encrypted and never shown again after you save.
              </span>
            </label>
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
        {!campaignId && (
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
        <label className="block text-sm font-medium">Describe the video
          <textarea className={field} rows={3} minLength={20} maxLength={900} required
            value={prompt} disabled={Boolean(busy)}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="A slow sunrise over a community garden, volunteers setting up a free book stall, warm morning light" />
        </label>
        <label className="block text-sm font-medium">Starting image link (optional — image-to-video)
          <input className={field} type="url" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" maxLength={2048}
            value={imageUrl} disabled={Boolean(busy)}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://… a public link to an image you have the right to animate" />
        </label>
        {imageUrl.trim() && (
          <div className="space-y-2">
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 size-5 shrink-0" checked={rightsConfirmed}
                disabled={Boolean(busy)} onChange={(e) => setRightsConfirmed(e.target.checked)} />
              <span>I confirm this image is mine or I have the right to animate it. The provider receives the image link to generate the video.</span>
            </label>
            <p className="text-xs text-muted-foreground">
              720p/1080p only. Images from your private media library cannot be starting images.
            </p>
          </div>
        )}
        <div className="ifund-card-grid grid gap-4 sm:grid-cols-3">
          <label className="block text-sm font-medium">Resolution
            <select className={field} value={imageUrl.trim() && resolution === "480P" ? "720P" : resolution} disabled={Boolean(busy)} onChange={(e) => setResolution(e.target.value)}>
              {RESOLUTIONS.filter(([value]) => !imageUrl.trim() || value !== "480P")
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
        <button type="submit" className="ifund-interactive min-h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground disabled:opacity-60" disabled={Boolean(busy)}>
          {busy === "generate" ? "Generating video… this can take a few minutes" : "Generate video"}
        </button>
      </form>
      {job && ACTIVE_STATES.has(job.state) && (
        <p role="status" className="text-sm text-muted-foreground">
          Generation in progress ({job.state.replace("_", " ")}). Keep this tab open. If the connection drops,
          the job is saved and resumes with the same description.
        </p>
      )}
      {job?.state === "awaiting_concierge" && (
        <p role="status" className="text-sm text-muted-foreground">
          Queued with the executive concierge — an outside agent prepares your video by hand
          from the brief{job.campaign_id ? " for your campaign" : ""}, so this takes a little while, not seconds.
          {queueDepth === null
            ? ""
            : queueDepth <= 1
              ? " Yours is next in the queue."
              : ` There ${queueDepth - 1 === 1 ? "is 1 video" : `are ${queueDepth - 1} videos`} ahead of yours in the queue.`}{" "}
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
              : "Rendering on your server"}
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
      {error && <p role="alert" className="ifund-feedback-error">{error}</p>}
      {message && <p role="status" className="ifund-feedback-success">{message}</p>}
      {previewUrl && (
        <div className="space-y-3">
          <VideoWithSoundtrack videoSrc={previewUrl} videoMediaId={job?.media_id} label="Generated video preview" />
          <p role="status" className="text-sm font-semibold">
            {job?.provenance ? job.provenance + " — saved" : "Saved"} to your private media library.
          </p>
          <MediaLibraryLink label="Open it in your media library" />
          <div className="flex flex-wrap gap-3">
            <button type="button" className={button} onClick={retrySave} disabled={Boolean(busy)}>
              {busy === "save" ? "Saving…" : "Save again to private media library"}
            </button>
            {onSendToEditor && previewFile && (
              <button type="button" className={button}
                onClick={() => onSendToEditor({ file: previewFile, url: previewUrl, kind: "video" })}>
                Edit
              </button>
            )}
            <a href={previewUrl} download={previewFile?.name || "ifund-generated-video.mp4"} className={button}>Download video</a>
          </div>
          {job?.state === "completed" && job?.media_id && (
            <CollapsibleSection title="Add sound to this video" accent="fuchsia" ariaLabel="Add sound to this video"
              description="Generated videos are silent until you attach a clip — narration, music, or effects play in sync with live sound bars.">
              <SoundtrackPicker videoMediaId={job.media_id} videoTitle="this video" />
            </CollapsibleSection>
          )}
        </div>
      )}
    </section>
  );
}
