// Owner-scoped Media Studio actions. Route through the same authenticated
// production service as the editor; never use an executive token or accept a
// model-supplied destination. All writes require an explicit member action.
import { UUID } from "./memberApi.js";
import { redactTeamCredentials } from "./teamContext.js";

const ORIGIN = "https://interplanetaryfund.com";
const MEDIA_PATH = "/media-studio";
const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const match = (text, pattern) => new RegExp("^" + pattern + "$", "i").exec(text);
const id = value => String(value || "").toLowerCase();
export const MEDIA_AGENT_ACTION_KINDS = Object.freeze(["list_owner_media", "list_owner_clips", "rename_owner_clip",
  "delete_owner_clip", "set_owner_soundtrack", "get_owner_video_job"]);
const KINDS = new Set(MEDIA_AGENT_ACTION_KINDS);

export function detectMediaAgentAction(question) {
  const text = String(question || "").trim().replace(/^please\s+/i, "")
    .replace(/^(?:can|could|would) you\s+(?:please\s+)?/i,"").replace(/\?$/,"").trim();
  let m;
  if (match(text, "(?:list|show) my (?:media|media library)"))
    return {kind:"list_owner_media"};
  if (match(text, "(?:list|show) my (?:sound |audio )?clips"))
    return {kind:"list_owner_clips"};
  if ((m = match(text, 'rename (?:sound |audio )?clip '+ID+' to "([^"\\r\\n]{1,120})"')))
    return {kind:"rename_owner_clip", clipId:id(m[1]), title:m[2].trim()};
  if ((m = match(text, "confirm delete (?:sound |audio )?clip "+ID)))
    return {kind:"delete_owner_clip",clipId:id(m[1])};
  if ((m = match(text, "delete (?:sound |audio )?clip "+ID)))
    return {kind:"media_delete_checkpoint",clipId:id(m[1])};
  if ((m = match(text, "attach (?:sound |audio )?clip "+ID+" to video "+ID)))
    return {kind:"set_owner_soundtrack",clipId:id(m[1]),videoId:id(m[2])};
  if ((m = match(text, "remove soundtrack from video "+ID)))
    return {kind:"set_owner_soundtrack",clipId:null,videoId:id(m[1])};
  if ((m = match(text, "(?:show|check) video job "+ID)))
    return {kind:"get_owner_video_job", requestId:id(m[1])};
  // A malformed/compound media request must never be interpreted as a
  // campaign edit, deletion, or queued external post. Require a single
  // supported command, anchored to the member's explicit intent.
  if (/^(?:(?:do not|don't|never|go ahead and)\s+)?(?:rename|delete|confirm delete|attach|remove|show|list|check)\s+(?:(?:my|the|a|an)\s+)?(?:(?:sound|audio)\s+)?(?:clip(?:s)?|video(?:\s+job)?|soundtrack|media(?:\s+library)?)\b/i.test(text))
    return {kind:"media_command_help"};
  return null;
}

export function isMediaAgentAction(kind) {
  return KINDS.has(kind) || kind === "media_delete_checkpoint" || kind === "media_command_help";
}

const cleanLabel = value => redactTeamCredentials(String(value || "")).replace(/[\r\n]+/g," ").slice(0,120);
const validId = value => typeof value === "string" && UUID.test(value);
const receipt = (kind, details={}) => ({
  kind, receipt_path:MEDIA_PATH, receipt_url:ORIGIN+MEDIA_PATH,
  published:false, ...details,
});

// The service enforces account lifecycle/terms, owner scope, verified R2
// receipts, clip permissions and actual API status. No retries on mutations:
// ambiguous errors do not prove a write failed. Auth goes only to fixed
// canonical IFund URLs; manual redirect handling prevents credential forwarding.
export async function executeMediaAgentAction({api, action, fetcher=fetch}) {
  const owner = api?.user?.id;
  const stop = (answer, details={}) => ({answer, actions_performed:false,
    action:receipt(action.kind,details)});
  const done = (answer, details={}) => ({answer, actions_performed:true,
    action:receipt(action.kind,details)});
  if (!validId(owner) || !api?.jwt || !isMediaAgentAction(action.kind))
    return stop("Sign in with an active member account first.");
  if (action.kind === "media_command_help")
    return stop('No change made. Use one media command: list my media; list my clips; rename clip ID to "Name"; delete clip ID; attach clip ID to video ID; remove soundtrack from video ID; or show video job ID.');
  if (action.kind === "media_delete_checkpoint") {
    if (!validId(action.clipId)) return stop("Choose the clip's exact ID.");
    return stop("Deleting a clip will not delete the original audio. To confirm deletion, say: confirm delete clip " + action.clipId + ".");
  }

  async function request(path, method="GET", body) {
    const res = await fetcher(ORIGIN+path,{
      method, redirect:"manual", signal:AbortSignal.timeout(20000),
      headers:{authorization:"Bearer "+api.jwt,origin:ORIGIN,
        ...(body !== undefined ? {"content-type":"application/json"}:{})},
      ...(body !== undefined ? {body:JSON.stringify(body)}:{})
    });
    if (!res.ok) throw Object.assign(Error("service"),{httpStatus:res.status});
    return res.json();
  }

  const clipPath = clipId => "/api/ai/audio/clips/"+clipId;
  const mediaLink = " Open " + ORIGIN + MEDIA_PATH + " to continue.";
  try {
    if (action.kind === "list_owner_media") {
      const data = await request("/api/media/library");
      if (!Array.isArray(data.items) || data.items.some(row =>
        row.owner_id !== owner || !validId(row.id) || !["image","video","audio"].includes(row.content_kind)))
        throw Error("invalid media inventory");
      const items = data.items.filter(row => !row.deletion_requested_at).slice(0,8)
        .map(row=>({id:row.id,kind:row.content_kind,name:cleanLabel(row.file_name),
          provenance:cleanLabel(row.provenance || "legacy-unknown")}));
      return stop(items.length ? "Your active media (first " + items.length + "): " +
        items.map(row=>row.name+" ("+row.kind+", "+row.provenance+"): "+row.id).join("; ")+ "."+mediaLink
        : "No active items were found in your media library."+mediaLink,
        {items});
    }
    if (action.kind === "list_owner_clips") {
      const data = await request("/api/ai/audio/clips");
      if (!Array.isArray(data.clips) || data.clips.some(row =>
        !validId(row.id) || (row.owner_id !== owner && row.shared !== true)))
        throw Error("invalid clip inventory");
      const clips = data.clips.filter(row=>row.owner_id===owner).slice(0,8)
        .map(row=>({id:row.id,title:cleanLabel(row.title)}));
      return stop(clips.length ? "Your sound clips: "+clips.map(row=>row.title+": "+row.id).join("; ")+"."+mediaLink
        : "No sound clips were found in your account."+mediaLink,{clips});
    }
    if (action.kind === "rename_owner_clip") {
      const title = cleanLabel(action.title).trim();
      if (!validId(action.clipId) || !title || title !== action.title)
        return stop("Choose an exact clip ID and a name of up to 120 characters.");
      const {clip} = await request(clipPath(action.clipId),"PATCH",{title});
      if (clip?.id !== action.clipId || clip.owner_id !== owner || clip.title !== title)
        throw Error("unverified rename");
      return done('Renamed your sound clip to "'+title+'".'+mediaLink,
        {clip_id:clip.id,title, status:"saved"});
    }
    if (action.kind === "delete_owner_clip") {
      if (!validId(action.clipId)) return stop("Choose the clip's exact ID.");
      const result = await request(clipPath(action.clipId),"DELETE");
      if (result.deleted !== true || result.clip_id !== action.clipId) throw Error("unverified deletion");
      return done("Deleted the confirmed sound clip. Its original library audio remains intact."+mediaLink,
        {clip_id:action.clipId,status:"deleted"});
    }
    if (action.kind === "set_owner_soundtrack") {
      if (!validId(action.videoId) || (action.clipId !== null && !validId(action.clipId)))
        return stop("Choose your video's exact ID and a valid sound clip.");
      const path="/api/ai/videos/"+action.videoId+"/soundtrack";
      const result = await request(path,"POST",{clip_id:action.clipId});
      if (result.clip_id !== action.clipId) throw Error("unverified soundtrack write");
      const saved = await request(path);
      if (saved.clip_id !== action.clipId) throw Error("unverified soundtrack readback");
      return done(action.clipId ? "Attached the sound clip to your video player. The original video file is unchanged; no audio was baked into it."+mediaLink
        : "Removed the soundtrack from your video's player without deleting either file."+mediaLink,
        {video_media_id:action.videoId,clip_id:action.clipId,status:"saved"});
    }
    if (action.kind === "get_owner_video_job") {
      if (!validId(action.requestId)) return stop("Choose your video's job ID.");
      // Isolated agent worker has no service role. Prefer the existing
      // owner RPC for recent jobs; if an older job is absent, use the
      // same owner-authenticated API as the editor.
      let job;
      if (typeof api.rpc === "function") {
        const rows = await api.rpc("ifund_my_video_jobs", {});
        if (!Array.isArray(rows) || rows.some(row => row?.owner_id !== owner)) throw Error("invalid job inventory");
        const found = rows.filter(row => row.request_id === action.requestId);
        if(found.length > 1) throw Error("ambiguous job inventory");
        job = found[0];
      }
      if (!job) ({job} = await request("/api/ai/videos/jobs/"+action.requestId));
      if (job?.request_id!==action.requestId || !["awaiting_concierge","awaiting_self_hosted","submitted","running",
        "provider_pending","provider_completed","saving","completed","failed"].includes(job.state))
        throw Error("unverified job");
      if (job.state==="completed" && !validId(job.media_id)) throw Error("missing media receipt");
      return stop("Your video job's recorded state is "+job.state.replaceAll("_"," ")+
        (job.state==="completed" ? ". Saved library item: "+job.media_id : ". No completed video is confirmed")+
        "."+mediaLink,{request_id:job.request_id,provider:cleanLabel(job.provider),status:job.state,
          ...(job.state==="completed"?{media_id:job.media_id}:{})});
    }
  } catch (error) {
    if (error.httpStatus === 409 && action.kind === "delete_owner_clip")
      return stop("This clip is still attached to a video. Remove its soundtracks before deleting.");
    if ([401,403,404].includes(error.httpStatus))
      return stop("The media service did not authorize or find that item. Use an item in your own account.");
    return stop("I could not verify the media request. Check your Media Studio before retrying; I won't claim a change I cannot confirm.",{status:"unverified"});
  }
  return stop("This media action is not available.");
}
