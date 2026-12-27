// AI video generation for the Media Studio. The repo names no external
// video provider and no second credential vault exists; the platform's AI
// provider everywhere else is Cloudflare Workers AI, whose catalog carries
// the Alibaba Wan text-to-video model — so Wan is the wired model family,
// behind a provider-swappable adapter (see createVideoProvider):
//   - 'cloudflare-workers-ai' (default): Wan via the existing AI binding.
//   - 'alibaba-model-studio': Wan direct via the DashScope async API,
//     whose new-account free quotas are the only real free API seconds
//     for video (one-time, ~90 days — provider research 2026-11-28).
//   - 'executive-concierge': no synchronous adapter at all. The Worker
//     builds a generation brief from the member's own campaign context,
//     leaves the durable job in the pickup-ready state
//     'awaiting_concierge', and an external agent (Executive Agent Muse)
//     picks the job up through secret-authenticated endpoints, generates
//     the video off-platform, and returns the finished bytes, which land
//     through the same verified storage path as a provider result.
//     Selected with IFUND_VIDEO_PROVIDER=executive-concierge (owner
//     decision 2026-11-28). No provider credits are spent, so the pilot
//     quota guard never applies to concierge jobs; the shared allowance
//     reserve/complete still does, unchanged.
// The feature stays behind IFUND_VIDEO_AI_ENABLED (default off) because
// every route to a video model is billed per generated second — none is
// covered by the free daily Neuron allocation that covers the text/image
// models — so enabling it is an explicit owner budget/quota decision,
// exactly like the image studio's flag. While disabled or incompletely
// configured every route reports an honest not-configured state instead
// of faking a generation.
//
// Lifecycle (durable job row per request, table ifund_video_generations):
//   POST /api/ai/videos/generate        reserve allowance + create job
// Every generation is anchored to a selected subject (owner media-anchor
// rule, 2026-11-28): one of the member's own campaigns (campaign_id,
// ownership-verified, its story is the context) or a named goal/plan
// (goal_title + goal_category, recorded as the PR #402 fingerprint). A
// request with neither is refused with an honest 422 before any allowance
// is reserved — there is no context-free generation on either route.
//   POST /api/ai/videos/jobs/:id/advance run provider, download, store
//   POST /api/ai/videos/jobs/:id/cancel  cancel a still-queued own job
//   GET  /api/ai/videos/jobs/:id         poll the job state
//   GET  /api/ai/videos/status           public enabled/not-configured flag
// Self-hosted routes (member's own server, provider 'self-hosted', chosen
// per request — see worker/selfHostedVideo.js): the member saves one
// server config (ComfyUI / IFund Connector / Custom API), generation
// queues in 'awaiting_self_hosted' with the same brief the concierge
// gets, Advance dispatches to a public https ComfyUI/Custom server and
// polls it, or the member's Connector polls IFund and returns the bytes.
// Either way the result lands through the same verified storage path,
// with provenance provider='self-hosted' on the job.
//   GET|PUT|DELETE /api/ai/videos/self-hosted/server   own server config
//   POST /api/ai/videos/self-hosted/server/test        real connection test
//   GET  /api/ai/videos/self-hosted/pending            connector pickup
//   POST /api/ai/videos/self-hosted/jobs/:id/complete|fail  connector return
//   POST /api/ai/videos/self-hosted/jobs/:id/callback  signed custom callback
// Concierge-only routes (shared-secret header, never member JWTs):
//   GET  /api/ai/videos/concierge/pending            queued briefs
//   POST /api/ai/videos/concierge/jobs/:id/claim     lease a job to render
//   POST /api/ai/videos/concierge/jobs/:id/release   give a lease back
//   POST /api/ai/videos/concierge/jobs/:id/complete  return finished bytes
//   POST /api/ai/videos/concierge/jobs/:id/fail      report a failed job
// Automated operator (owner direction 2026-12-20): a scheduled operator
// works the queue every ~15 minutes (scripts/concierge-render.mjs, see
// docs/operations/VIDEO_CONCIERGE_RUNBOOK.md) so a member never waits for
// a result that is never coming. Claim takes a 45-minute lease
// (claimed_at) and counts the attempt; complete/fail/release clear the
// lease, an expired lease is claimable again, and a job that exhausts
// CONCIERGE_MAX_ATTEMPTS claims is failed honestly instead of waiting
// forever — its allowance is never completed.
// Two generative modes, both true AI generation (never assembly of member
// footage): 'text' is text-to-video (Wan 3.0); 'image' is image-to-video
// (Wan 2.7 I2V) from a start frame. Unified image + video (owner
// direction 2026-12-20, worker/videoFrames.js): start/end frames and
// storyboard scene stills come from the member's own library (IFund
// image generator/editor stills and uploaded stills alike, owner-verified,
// provenance recorded per frame) or a public image URL with a recorded
// rights confirmation. A library still never gets a public URL: the
// concierge/connector/custom renderer downloads its bytes from an
// authenticated frame endpoint, ComfyUI receives an upload, and a
// platform/BYOK provider fetches a per-job signed frame URL.
// A finished provider generation is never discarded: its result URL is
// recorded on the job (state provider_completed) BEFORE storage is
// attempted, and a storage failure leaves the job in that recoverable
// state so Advance can retry storage without calling — or paying — the
// provider twice (the D8 lesson from image generation). Allowance is
// completed only after the video is verified inside the member's private
// media library, through the same Phase 1 pipeline as an upload
// (storeMemberMediaBytes), so the result is attachable and playable
// exactly like an uploaded video.
import { response } from './reads.js';
import { verifyOwnerAIConsent } from './aiConsent.js';
import { reserveTrialContent, completeTrialContent, completeTrialContentForOwner } from './trialAiContent.js';
import { readJsonBody, BodyError } from './bodyLimit.js';
import { UUID, fail, supabase, member, boundedBytes } from './media/privateDocuments.js';
import { videoDurationSeconds } from './videoDuration.js';
import { storeMemberMediaBytes, memberMediaSignature } from './media/memberMedia.js';
import { findPublicFacingViolations, stripPublicFacingViolations } from '../apps/web/src/lib/campaignCopyQuality.mjs';
import { goalFingerprint } from './agents/goalKnowledge.js';
import {
  SELF_HOSTED_PROVIDER_ID, SELF_HOSTED_DEFAULT_MODEL, SELF_HOSTED_MAX_ACTIVE_JOBS,
  SelfHostedConfigError, validateServerConfig, validatePublicHttpsUrl,
  safeFetch, frameSize, buildComfyUiPayload, buildCustomJobPayload,
  mapCustomJobState, mapComfyHistory, comfyViewUrl, selfHostedEncryptionReady,
  deriveCallbackSecret, verifyCallback, generateConnectorToken, hashConnectorToken,
} from './selfHostedVideo.js';
import {
  validateFrameRef, validateScenes, libraryFrameIds, resolveFrames,
  frameBriefLines, frameForPayload, scenesForPayload, publicFrame,
  publicScenes, frameForSlot, frameLabel, frameSigningReady,
  signFrameAccess, verifyFrameAccess,
} from './videoFrames.js';

export { SELF_HOSTED_PROVIDER_ID };

export const VIDEO_MODEL = 'alibaba/wan-3.0';
export const VIDEO_I2V_MODEL = 'alibaba/wan-2.7-i2v';
export const VIDEO_PROVIDER_ID = 'cloudflare-workers-ai';
export const MODEL_STUDIO_PROVIDER_ID = 'alibaba-model-studio';
export const CONCIERGE_PROVIDER_ID = 'executive-concierge';
export const CONCIERGE_MODEL = 'executive-concierge';
export const MODEL_STUDIO_T2V_MODEL = 'wan2.7-t2v';
export const MODEL_STUDIO_I2V_MODEL = 'wan2.5-i2v-preview';
export const MODEL_STUDIO_DEFAULT_BASE_URL = 'https://dashscope-intl.aliyuncs.com';
export const VIDEO_RESOLUTIONS = Object.freeze(['480P', '720P', '1080P']);
export const VIDEO_I2V_RESOLUTIONS = Object.freeze(['720P', '1080P']);
export const VIDEO_RATIOS = Object.freeze(['adaptive', '16:9', '9:16', '1:1', '4:3', '3:4']);
const CANONICAL_URL = 'https://ssibsfmtodgximseeqsv.supabase.co';
const JOBS = '/rest/v1/ifund_video_generations';
// Every job read carries its subject anchor (campaign or goal/plan) so
// the generation prompt can be built from that subject's context on any
// path, not only at submit time. Concierge reads additionally carry the
// brief. The brief itself is generator-facing material and is never
// exposed through the member job API.
// claimed_at/attempts (migration 20261220040000) ride the member select
// too, so the Studio can say honestly whether the automated concierge is
// preparing this video right now. operator_note is operator-only and is
// never selected into any view.
const JOB_SELECT = 'owner_id,request_id,provider,model,state,prompt,resolution,ratio,duration_seconds,mode,image_url,rights_confirmed,provider_job_id,provider_video_url,media_id,allowance_tracked,error,created_at,updated_at,campaign_id,goal_title,goal_category,start_frame,end_frame,scenes,claimed_at,attempts';
const CONCIERGE_JOB_SELECT = JOB_SELECT + ',brief';
const CAMPAIGNS = '/rest/v1/ifund_campaigns';
const SERVERS = '/rest/v1/ifund_self_hosted_video_servers';
const SERVER_SELECT = 'owner_id,server_type,base_url,api_key_ciphertext,model,workflow_json,connector_token_hash,connector_last_seen_at,last_test_at,last_test_ok,last_test_detail,created_at,updated_at';
const CAMPAIGN_SELECT = 'id,owner_id,title,summary,story,category,goal_amount,cover_image_url,status';
const MAX_BRIEF_CHARS = 4000; // matches the brief column check (migration 20261128010000)
const CONCIERGE_PENDING_LIMIT = 20;
// Automated-operator lease: one claim owns a job for 45 minutes (a render
// plus upload fits well inside it; a crashed operator's job becomes
// claimable again when it lapses). At most 4 claims render a job — the
// claim that would exceed that fails the job honestly instead.
export const CONCIERGE_CLAIM_LEASE_MS = 45 * 60 * 1000;
export const CONCIERGE_MAX_ATTEMPTS = 4;
export const CONCIERGE_EXHAUSTED_MESSAGE =
  'We could not finish this video after several tries, so it was stopped ' +
  'rather than left waiting. This attempt does not count as a completed ' +
  'creation — please try generating again.';
const MAX_VIDEO_BYTES = 41943040; // member-media video cap (memberMedia.js)
const MIN_VIDEO_BYTES = 1024;
const RUNNING_STALE_MS = 10 * 60 * 1000;

export class VideoProviderError extends Error {}

export function videoModel(env) {
  return typeof env?.IFUND_VIDEO_MODEL === 'string' && env.IFUND_VIDEO_MODEL.trim()
    ? env.IFUND_VIDEO_MODEL.trim() : VIDEO_MODEL;
}

export function videoI2vModel(env) {
  return typeof env?.IFUND_VIDEO_I2V_MODEL === 'string' && env.IFUND_VIDEO_I2V_MODEL.trim()
    ? env.IFUND_VIDEO_I2V_MODEL.trim() : VIDEO_I2V_MODEL;
}

// The adapter is provider-swappable: IFUND_VIDEO_PROVIDER selects which
// concrete adapter serves generation. Both adapters target the Alibaba
// Wan family — directly against Alibaba Model Studio (DashScope), or via
// the Workers AI binding. Owner decision (2026-11-28): pilot on the free
// quotas, decide the paid floor later — so Model Studio is the DEFAULT
// adapter, the Workers AI route (metered from the first second) is only
// ever an explicit selection, and no code path falls back between
// providers or spills into paid generation (see the pilot guard below).
export function videoProviderId(env) {
  // Both the full provider id and the short 'concierge' value select the
  // concierge: the owner's direction named the short form, and an
  // unrecognized value silently falling back to the default provider
  // would route member jobs to the wrong service without any error.
  if (env?.IFUND_VIDEO_PROVIDER === CONCIERGE_PROVIDER_ID ||
      env?.IFUND_VIDEO_PROVIDER === 'concierge')
    return CONCIERGE_PROVIDER_ID;
  return env?.IFUND_VIDEO_PROVIDER === VIDEO_PROVIDER_ID
    ? VIDEO_PROVIDER_ID : MODEL_STUDIO_PROVIDER_ID;
}

// Known one-time free quotas on Alibaba Model Studio, in seconds per
// model (provider research, 2026-11-28; ~90-day expiry from account
// activation). During the pilot the Model Studio adapter may only run
// models with a free bucket: a model outside this map is a paid model,
// and selecting one fails closed (not_configured) unless the owner later
// enables paid models explicitly with IFUND_VIDEO_ALLOW_PAID_MODELS.
export const FREE_QUOTA_SECONDS = Object.freeze({
  'wanx2.1-t2v-turbo': 200,
  'wanx2.1-t2v-plus': 200,
  'wan2.5-t2v-preview': 50,
  'wan2.5-i2v-preview': 50,
  'wan2.6-t2v': 50,
  'wan2.7-t2v': 50,
  'wan3.0-video': 30,
  'wan3.0-video-prime': 30,
});

export const PILOT_CAPACITY_MESSAGE =
  'AI video generation has reached the free pilot capacity for now. ' +
  'The pilot runs on a limited free quota, and generation pauses when it ' +
  'is used up rather than switching to paid generation. You can still ' +
  'upload videos you already have for free.';

export class PilotCapacityError extends VideoProviderError {}

export function pilotExpiresAt(env) {
  const started = typeof env?.IFUND_VIDEO_PILOT_STARTED_AT === 'string'
    ? Date.parse(env.IFUND_VIDEO_PILOT_STARTED_AT) : NaN;
  if (!Number.isFinite(started)) return null;
  return new Date(started + 90 * 24 * 60 * 60 * 1000).toISOString();
}

export function providerModel(env, providerId, mode) {
  // The concierge has no provider model: generation happens off-platform
  // and the job records the concierge label as its model.
  if (providerId === CONCIERGE_PROVIDER_ID) return CONCIERGE_MODEL;
  // Self-hosted jobs record the member's own configured model; this is
  // only the default before a server is saved.
  if (providerId === SELF_HOSTED_PROVIDER_ID) return SELF_HOSTED_DEFAULT_MODEL;
  // IFUND_VIDEO_MODEL / IFUND_VIDEO_I2V_MODEL override the model for
  // whichever provider is active; defaults are per provider and mode.
  const override = mode === 'image' ? env?.IFUND_VIDEO_I2V_MODEL : env?.IFUND_VIDEO_MODEL;
  if (typeof override === 'string' && override.trim()) return override.trim();
  if (providerId === MODEL_STUDIO_PROVIDER_ID)
    return mode === 'image' ? MODEL_STUDIO_I2V_MODEL : MODEL_STUDIO_T2V_MODEL;
  return mode === 'image' ? VIDEO_I2V_MODEL : VIDEO_MODEL;
}

function modelStudioKey(env) {
  return typeof env?.ALIBABA_MODEL_STUDIO_API_KEY === 'string'
    ? env.ALIBABA_MODEL_STUDIO_API_KEY.trim() : '';
}

function modelStudioBaseUrl(env) {
  const base = typeof env?.ALIBABA_MODEL_STUDIO_BASE_URL === 'string' &&
    env.ALIBABA_MODEL_STUDIO_BASE_URL.trim()
    ? env.ALIBABA_MODEL_STUDIO_BASE_URL.trim() : MODEL_STUDIO_DEFAULT_BASE_URL;
  return base.replace(/\/$/, '');
}

function conciergeSecret(env) {
  return typeof env?.CONCIERGE_PICKUP_SECRET === 'string'
    ? env.CONCIERGE_PICKUP_SECRET.trim() : '';
}

// The readiness every provider shares: the feature flag, the canonical
// project, both Supabase keys and the private media pipeline. The
// concierge storage path gates on this directly, because completing a
// queued job must stay possible for a job whose provider was selected
// when it was created.
function videoCommonReady(env) {
  return env?.IFUND_VIDEO_AI_ENABLED === 'enabled' &&
    env.SUPABASE_URL === CANONICAL_URL &&
    typeof env.SUPABASE_PUBLISHABLE_KEY === 'string' &&
    env.SUPABASE_PUBLISHABLE_KEY.length >= 10 &&
    typeof env.SUPABASE_SECRET_KEY === 'string' &&
    env.SUPABASE_SECRET_KEY.length >= 10 &&
    env.IFUND_CAMPAIGN_MEDIA_ENABLED === 'enabled' &&
    typeof env.IFUND_CAMPAIGN_MEDIA?.put === 'function' &&
    typeof env.IFUND_CAMPAIGN_MEDIA?.get === 'function' &&
    typeof env.IFUND_CAMPAIGN_MEDIA?.head === 'function' &&
    typeof env.IFUND_CAMPAIGN_MEDIA?.delete === 'function';
}

export function videoAIReady(env) {
  if (!videoCommonReady(env)) return false;
  // The concierge's credential is the pickup secret: without it nobody
  // could ever collect a queued job, so the feature reports itself
  // unconfigured rather than accepting jobs that can never be served.
  if (videoProviderId(env) === CONCIERGE_PROVIDER_ID)
    return conciergeSecret(env).length >= 16;
  // Provider-specific credential: the Model Studio API key, or the
  // Workers AI binding. Without the selected provider's credential the
  // feature reports itself unconfigured rather than faking success.
  if (videoProviderId(env) === MODEL_STUDIO_PROVIDER_ID) {
    if (modelStudioKey(env).length < 10) return false;
    // HARD RULE — no paid spillover: during the pilot, both active
    // models must carry a known free quota. A paid-only model selection
    // fails closed here instead of ever reaching metered generation,
    // unless the owner explicitly enables paid models later.
    if (env?.IFUND_VIDEO_ALLOW_PAID_MODELS !== 'enabled') {
      for (const mode of ['text', 'image'])
        if (!(providerModel(env, MODEL_STUDIO_PROVIDER_ID, mode) in FREE_QUOTA_SECONDS))
          return false;
    }
    return true;
  }
  return typeof env?.AI?.run === 'function';
}

// Self-hosted readiness is independent of the platform provider: the
// member's own machine renders, so no platform credential or pilot quota
// applies. It still needs the shared pipeline (flag, canonical project,
// media store) plus the encryption key that protects saved API keys and
// derives per-job callback secrets. Without it the routes fail closed.
export function selfHostedVideoReady(env) {
  return videoCommonReady(env) && selfHostedEncryptionReady(env);
}

/**
 * Provider adapter contract. An adapter exposes:
 *   submit(input) -> { status:'completed', videoUrl }
 *                  | { status:'pending', providerJobId }
 *   poll(providerJobId) -> the same shapes, or { status:'failed', error }
 * Provider failures throw VideoProviderError with member-safe copy; the
 * allowance is never completed for a failed provider call.
 * createVideoProvider selects the concrete adapter: the job's own
 * provider when one is recorded, otherwise the configured provider.
 */
export function createVideoProvider(env, fetcher = fetch, providerId = videoProviderId(env)) {
  // The concierge provider has no synchronous adapter: its jobs wait in
  // awaiting_concierge for the external agent and return through the
  // pickup/completion endpoints. Advance never calls an adapter for
  // them; returning null keeps any unexpected Advance an honest
  // not-available instead of a wrong provider call.
  if (providerId === CONCIERGE_PROVIDER_ID) return null;
  // Self-hosted dispatch/poll is per-member config, not a platform
  // adapter; Advance handles it separately (advanceSelfHostedJob).
  if (providerId === SELF_HOSTED_PROVIDER_ID) return null;
  if (providerId === MODEL_STUDIO_PROVIDER_ID) {
    const key = modelStudioKey(env);
    if (!key) return null;
    const base = modelStudioBaseUrl(env);
    const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
    return {
      id: MODEL_STUDIO_PROVIDER_ID,
      model: providerModel(env, MODEL_STUDIO_PROVIDER_ID, 'text'),
      i2vModel: providerModel(env, MODEL_STUDIO_PROVIDER_ID, 'image'),
      async submit(input) {
        // Alibaba Model Studio (DashScope) async video synthesis:
        // create a task, then poll it. Contract per Alibaba's Wan
        // text-to-video API reference (verified 2026-11-28).
        const imageMode = typeof input?.image === 'string' && input.image.length > 0;
        const body = {
          model: providerModel(env, MODEL_STUDIO_PROVIDER_ID, imageMode ? 'image' : 'text'),
          input: {
            prompt: input.prompt,
            ...(imageMode ? { img_url: input.image } : {}),
          },
          parameters: {
            resolution: input.resolution,
            ...(input.ratio && input.ratio !== 'adaptive' ? { ratio: input.ratio } : {}),
            duration: input.duration,
            watermark: false,
          },
        };
        let res, data;
        try {
          res = await fetcher(base + '/api/v1/services/aigc/video-generation/video-synthesis', {
            method: 'POST',
            headers: { ...headers, 'X-DashScope-Async': 'enable' },
            body: JSON.stringify(body),
          });
          data = await res.json().catch(() => null);
        } catch {
          throw new VideoProviderError('The video provider could not be reached. No finished video was produced, so this attempt does not count as a completed creation.');
        }
        if (!res.ok) {
          // A quota refusal is the pilot ending, not a generic outage:
          // surface it as the pilot-capacity state (and never retry into
          // a paid path — there is none in this adapter).
          if (isQuotaSignal(data)) throw new PilotCapacityError(PILOT_CAPACITY_MESSAGE);
          throw new VideoProviderError('The video provider could not be reached. No finished video was produced, so this attempt does not count as a completed creation.');
        }
        return normalizeModelStudioTask(data);
      },
      async poll(providerJobId) {
        let data;
        try {
          const res = await fetcher(base + '/api/v1/tasks/' + encodeURIComponent(providerJobId), {
            headers,
          });
          data = await res.json().catch(() => null);
          if (!res.ok) throw new Error('provider http ' + res.status);
        } catch {
          throw new VideoProviderError('The video provider could not be reached to check this generation.');
        }
        return normalizeModelStudioTask(data);
      },
    };
  }
  if (typeof env?.AI?.run !== 'function') return null;
  const model = providerModel(env, VIDEO_PROVIDER_ID, 'text');
  const i2vModel = providerModel(env, VIDEO_PROVIDER_ID, 'image');
  return {
    id: VIDEO_PROVIDER_ID,
    model,
    i2vModel,
    async submit(input) {
      // Image-to-video runs on the provider's I2V model with the image
      // URL as the reference frame; text-to-video uses the text model.
      const imageMode = typeof input?.image === 'string' && input.image.length > 0;
      const payload = imageMode
        ? { image: input.image, prompt: input.prompt, resolution: input.resolution, duration: input.duration }
        : input;
      let result;
      try {
        result = await env.AI.run(imageMode ? i2vModel : model, payload);
      } catch {
        throw new VideoProviderError('The video provider could not be reached. No finished video was produced, so this attempt does not count as a completed creation.');
      }
      return normalizeWorkersAiResult(result);
    },
    async poll() {
      // The Workers AI binding call resolves with the finished result (see
      // the model page's binding example), so this adapter never returns a
      // pending job and has nothing to poll. Async providers return
      // { status:'pending', providerJobId } from submit and answer here.
      throw new VideoProviderError('This video provider has no separate job to poll.');
    },
  };
}

function isQuotaSignal(data) {
  const text = String(data?.code || '') + ' ' + String(data?.message || '') +
    ' ' + String(data?.output?.code || '') + ' ' + String(data?.output?.message || '');
  return /quota|exhaust/i.test(text);
}

export function normalizeModelStudioTask(data) {
  const output = data?.output;
  const status = typeof output?.task_status === 'string' ? output.task_status : '';
  if (status === 'SUCCEEDED' &&
      typeof output?.video_url === 'string' && /^https:\/\/[^\s]+$/i.test(output.video_url))
    return { status: 'completed', videoUrl: output.video_url };
  if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN')
    return {
      status: 'failed',
      error: isQuotaSignal(data) ? PILOT_CAPACITY_MESSAGE
        : 'The video provider could not finish this generation. This attempt does not count as a completed creation.',
    };
  if ((status === 'PENDING' || status === 'RUNNING') && output?.task_id)
    return { status: 'pending', providerJobId: String(output.task_id) };
  throw new VideoProviderError('The video provider did not return a finished video. No finished video was produced, so this attempt does not count as a completed creation.');
}

export function normalizeWorkersAiResult(result) {
  const video = result?.result?.video ?? result?.video;
  if (typeof video === 'string' && /^https:\/\/[^\s]+$/i.test(video))
    return { status: 'completed', videoUrl: video };
  const providerJobId = result?.id ?? result?.task_id ?? result?.result?.id;
  if (providerJobId && !/complete/i.test(String(result?.state || '')))
    return { status: 'pending', providerJobId: String(providerJobId) };
  throw new VideoProviderError('The video provider did not return a finished video. No finished video was produced, so this attempt does not count as a completed creation.');
}

// The I2V model takes its reference image as a URL, so the source must be
// a public https link the member supplies — never a private library
// object (Phase 1 mints no public URL for those) and never a local or
// literal-IP address the provider would fetch server-side.
function validateImageUrl(value) {
  if (typeof value !== 'string' || value.length > 2048)
    throw new BodyError(422, 'Give a public https link to the starting image.');
  let parsed;
  try { parsed = new URL(value); } catch {
    throw new BodyError(422, 'Give a public https link to the starting image.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
      parsed.hostname === 'localhost' || parsed.hostname.endsWith('.local') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname) || parsed.hostname.includes(':'))
    throw new BodyError(422, 'Give a public https link to the starting image.');
  return parsed.toString();
}

export function validateVideoRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['prompt', 'resolution', 'ratio', 'duration', 'request_id', 'image_url', 'rights_confirmed', 'campaign_id', 'goal_title', 'goal_category', 'provider', 'start_frame', 'end_frame', 'scenes'].includes(key)))
    throw new BodyError(422, 'Describe the video you want to generate.');
  // Provider choice is per request: absent means the platform provider;
  // 'self-hosted' means the member's own saved server. Anything else is
  // refused rather than silently routed somewhere the member did not pick.
  if (input.provider !== undefined && input.provider !== null &&
      input.provider !== SELF_HOSTED_PROVIDER_ID)
    throw new BodyError(422, 'Choose the IFund provider or your own server for this video.');
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (prompt.length < 20 || prompt.length > 900 || /[\u0000-\u001f\u007f]/.test(prompt))
    throw new BodyError(422, 'Describe the video in 20 to 900 characters.');
  const imageUrl = input.image_url === undefined || input.image_url === null || input.image_url === ''
    ? null : validateImageUrl(input.image_url);
  // Unified image + video: start/end frames + storyboard scenes. The
  // legacy image_url is the start frame as an external link; giving both
  // is refused rather than guessing which still the member meant.
  const frameHelpers = { validateUrl: validateImageUrl, uuid: UUID };
  let startFrame = validateFrameRef(input.start_frame, 'start frame', frameHelpers);
  const endFrame = validateFrameRef(input.end_frame, 'end frame', frameHelpers);
  const scenes = validateScenes(input.scenes, frameHelpers);
  if (imageUrl && startFrame)
    throw new BodyError(422, 'Choose one start frame: a library still or an image link, not both.');
  if (imageUrl) {
    if (input.rights_confirmed !== true)
      throw new BodyError(422, 'Confirm you have the right to animate that image before generating.');
    startFrame = { source: 'url', url: imageUrl };
  }
  const anyFrame = Boolean(startFrame || endFrame || scenes.some((scene) => scene.frame));
  const mode = anyFrame ? 'image' : 'text';
  const resolution = input.resolution === undefined
    ? (mode === 'image' ? '720P' : '480P') : input.resolution;
  if (!(mode === 'image' ? VIDEO_I2V_RESOLUTIONS : VIDEO_RESOLUTIONS).includes(resolution))
    throw new BodyError(422, mode === 'image'
      ? 'Image-to-video generates at 720P or 1080P.'
      : 'Choose a supported video resolution.');
  const ratio = input.ratio === undefined ? 'adaptive' : input.ratio;
  if (!VIDEO_RATIOS.includes(ratio))
    throw new BodyError(422, 'Choose a supported video format.');
  const duration = input.duration === undefined ? 5 : input.duration;
  if (!Number.isInteger(duration) || duration < 3 || duration > 10)
    throw new BodyError(422, 'Choose a video length between 3 and 10 seconds.');
  if (typeof input.request_id !== 'string' || !UUID.test(input.request_id))
    throw new BodyError(422, 'A valid generation request reference is required.');
  // Optional campaign the video is for. Ownership is verified against
  // the member's own campaigns before any brief is built from it.
  let campaignId = null;
  if (input.campaign_id !== undefined && input.campaign_id !== null && input.campaign_id !== '') {
    if (typeof input.campaign_id !== 'string' || !UUID.test(input.campaign_id))
      throw new BodyError(422, 'Choose one of your campaigns for this video, or name the goal or plan it promotes instead.');
    campaignId = input.campaign_id.toLowerCase();
  }
  // A goal/plan subject is the alternative anchor when the video promotes
  // a goal or plan rather than a fundraising campaign (members also make
  // plans they want help promoting, with no money goal). It carries the
  // PR #402 subject shape: the goal's title plus its category, recorded
  // as a fingerprint so the generation is attributable to that subject.
  let goalTitle = null, goalCategory = null, goalSubject = null;
  if (input.goal_title !== undefined && input.goal_title !== null && input.goal_title !== '') {
    if (typeof input.goal_title !== 'string')
      throw new BodyError(422, 'Name the goal or plan this video promotes, or choose one of your campaigns.');
    const title = input.goal_title.trim();
    if (title.length < 1 || title.length > 120 || /[\u0000-\u001f\u007f]/.test(title))
      throw new BodyError(422, 'Name the goal or plan this video promotes (1 to 120 characters), or choose one of your campaigns.');
    goalTitle = title;
    if (input.goal_category !== undefined && input.goal_category !== null && input.goal_category !== '') {
      if (typeof input.goal_category !== 'string' || input.goal_category.trim().length > 60 ||
          /[\u0000-\u001f\u007f]/.test(input.goal_category))
        throw new BodyError(422, 'The goal or plan category is too long.');
      goalCategory = input.goal_category.trim();
    }
    goalSubject = goalFingerprint(goalTitle, goalCategory || undefined);
    if (!goalSubject)
      throw new BodyError(422, 'Name the goal or plan this video promotes, or choose one of your campaigns.');
  }
  // The media-anchor rule (owner directive, 2026-11-28): every generated
  // video is attached to a selected subject — one of the member's own
  // campaigns, or a named goal/plan — and is prepared from that subject's
  // context (the campaign's story, or the plan's context). A description
  // alone is not a subject, so a request with neither is refused before
  // any allowance is reserved.
  if (!campaignId && !goalSubject)
    throw new BodyError(422, 'Choose what this video is for first: pick one of your campaigns, or name the goal or plan it promotes. Videos are prepared from that subject\u2019s story and context \u2014 a description alone is not enough.');
  const urlFrames = [startFrame, endFrame, ...scenes.map((scene) => scene.frame)]
    .some((frame) => frame?.source === 'url');
  return {
    prompt, resolution, ratio, duration, requestId: input.request_id.toLowerCase(),
    mode, imageUrl: startFrame?.source === 'url' ? startFrame.url : null,
    rightsConfirmed: urlFrames, campaignId,
    goalTitle, goalCategory, goalSubject,
    startFrame, endFrame, scenes,
    provider: input.provider === SELF_HOSTED_PROVIDER_ID ? SELF_HOSTED_PROVIDER_ID : null,
  };
}

// The campaign a brief is built from is read with the service role but
// filtered to the requesting member: a campaign id that is not theirs
// (or does not exist) is a client error, never another member's context.
async function readOwnCampaign(env, fetcher, actor, campaignId) {
  const rows = await supabase(env, fetcher,
    CAMPAIGNS + '?select=' + CAMPAIGN_SELECT + '&id=eq.' + campaignId +
    '&owner_id=eq.' + actor.id + '&limit=1', { admin: true });
  if (!Array.isArray(rows) || rows.length !== 1)
    fail(422, 'Choose one of your own campaigns for this video.');
  return rows[0];
}

/**
 * The video prompt every generation path sends, built from the subject's
 * own context under the content-generation-context rules
 * (workspace/ifund_stitch_exports/content-generation-context.md): read the
 * campaign or goal first (one named subject, real numbers, the organizer's
 * own words and tone), then hook first, one idea and one clear call to
 * action, no invented donors, amounts, quotes, deadlines or outcomes, and
 * the platform's shape (vertical 9:16 for social feeds, sound-off first
 * with captions burned in, a new picture on every new thought). The subject
 * is centred as a story — illustrative scenes only, never a depiction of a
 * real person, donor or event. The provider prompt used to be the raw member
 * direction plus a fixed prefix; the campaign context was read only for
 * concierge briefs, so provider generations ignored the campaign entirely.
 * Both paths now share this builder. The 28–45 second length in the
 * context doc does not apply to one generation: Wan clips are 3–10 seconds,
 * so the length is the job's real duration, and the doc length belongs to
 * a finished video assembled from clips, not to a single generation.
 */
export function buildVideoPrompt({ campaign = null, goal = null, prompt, mode = 'text',
  imageUrl = null, resolution, ratio, duration,
  startFrame = null, endFrame = null, scenes = [], frameDownloadBase = null }) {
  const lines = [
    goal && !campaign
      ? 'Original short promotional video for a personal goal or plan on Interplanetary Fund.'
      : 'Original short promotional video for a personal fundraiser campaign on Interplanetary Fund.',
    'Hard rules: no text, letters, logos or watermarks anywhere in the video; ' +
      'do not depict real people, claimed donations, or fundraising totals; illustrative scenes only.',
    'Format: ' + duration + ' seconds, ' +
      (ratio === 'adaptive' ? 'adaptive aspect' : ratio + ' aspect') + ', ' + resolution + '.',
  ];
  if (goal && !campaign) {
    // The goal/plan subject: the video is prepared from the plan's own
    // context (its name and category), the same way a campaign subject
    // contributes its story below.
    lines.push('Goal or plan this video promotes: ' + goal.title);
    if (goal.category)
      lines.push('Category: ' + String(goal.category).replace(/_/g, ' '));
  }
  if (campaign) {
    lines.push('Campaign: ' + campaign.title);
    if (campaign.category)
      lines.push('Category: ' + String(campaign.category).replace(/_/g, ' '));
    if (campaign.summary)
      lines.push('What this campaign is about: ' + campaign.summary);
    if (campaign.story)
      lines.push("Campaign story, in the organizer's own words, for subject and setting:\n" +
        String(campaign.story).slice(0, 1400));
    if (campaign.goal_amount)
      lines.push('Funding goal, recorded as context for scale only — never plead amounts in the video: $' +
        Number(campaign.goal_amount).toLocaleString('en-US'));
    if (campaign.cover_image_url)
      lines.push('Campaign cover image, as a subject and setting reference: ' + campaign.cover_image_url);
  }
  if (mode === 'image' && imageUrl && !startFrame)
    lines.push('Starting image supplied by the organizer, with rights confirmed: ' + imageUrl);
  // Exact stills the member picked in the image studio / library, with
  // provenance. With a download base (concierge/self-hosted brief) the
  // lines carry media ids and byte-download paths; without one (a
  // platform provider prompt) only the provenance is named — private
  // library ids never leave IFund to a provider.
  if (frameDownloadBase) {
    lines.push(...frameBriefLines({ startFrame, endFrame, scenes }, frameDownloadBase));
  } else {
    if (startFrame)
      lines.push('Animate from the supplied start frame (' +
        String(frameLabel(startFrame)).toLowerCase() + ').');
    if (endFrame)
      lines.push('Finish on the supplied end frame (' +
        String(frameLabel(endFrame)).toLowerCase() + ').');
  }
  lines.push("Organizer's direction for this video: " + prompt);
  lines.push(
    'How to build this video: open on the person or the result in the first 1–2 seconds — ' +
      'hook first, never a greeting, a logo, or background context. One idea and one clear call ' +
      'to action only; the video ends on that single ask. Use only the real facts above — the ' +
      'named campaign or goal, its real goal amount, its real story. Never invent donors, amounts, ' +
      'quotes, deadlines, or outcomes. Keep the organizer’s own words and tone from the direction ' +
      'above; polish the structure, not the personality. ' +
      (ratio === '9:16' || ratio === 'adaptive'
        ? 'Made for vertical social feeds — design for sound-off first with captions burned in, and change the picture on every new thought.'
        : 'Design for sound-off first with captions burned in, and change the picture on every new thought.'),
  );
  return lines.join('\n\n');
}

/**
 * The concierge generation brief: the shared video prompt above, passed
 * through the PR #404 public-facing discretion scan with the raw campaign
 * text and the member's direction as the source: pleading, raw-need echoes
 * and internal objectives are stripped sentence by sentence, so nothing
 * private or pleading reaches the generator. The cleaned brief is
 * re-scanned; any residual violation fails closed instead of shipping.
 */
export function buildConciergeBrief({ campaign = null, goal = null, prompt, mode = 'text',
  imageUrl = null, resolution, ratio, duration,
  startFrame = null, endFrame = null, scenes = [], frameDownloadBase = null }) {
  const source = [campaign?.title, campaign?.summary, campaign?.story, goal?.title, prompt,
    ...scenes.map((scene) => scene.prompt)].filter(Boolean).join('\n');
  const built = buildVideoPrompt({ campaign, goal, prompt, mode, imageUrl, resolution, ratio, duration });
  const cleaned = stripPublicFacingViolations(built, source);
  if (!cleaned || findPublicFacingViolations(cleaned, source).length > 0)
    fail(503, 'A video brief could not be prepared from this campaign wording. ' +
      'Remove direct appeals from the campaign text and the video description, then try again.');
  // The frame/storyboard section is structured material (provenance,
  // media ids, scene order) appended after the discretion scan so it is
  // never sentence-stripped or truncated away by the brief cap: room is
  // reserved for it first. Scene prompts pass the same scan.
  const frameSection = frameBriefLines(
    { startFrame, endFrame, scenes: scenes.map((scene) => ({
      ...scene,
      prompt: stripPublicFacingViolations(scene.prompt, source) || scene.prompt,
    })) }, frameDownloadBase).join('\n\n');
  if (!frameSection) return cleaned.slice(0, MAX_BRIEF_CHARS);
  const room = Math.max(0, MAX_BRIEF_CHARS - frameSection.length - 2);
  return cleaned.slice(0, room) + '\n\n' + frameSection.slice(0, MAX_BRIEF_CHARS);
}

// Honest per-state allowance denials (D7): expected account states are not
// "could not be verified"; that copy is reserved for a genuine check failure.
export function allowanceDenial(receipt) {
  return {
    trial_limit: [429, 'Your 15 free AI creations for this week are used. They refresh on a rolling 7-day cycle. View subscription plans for more AI, or create and upload videos manually for free.'],
    membership_required: [403, 'AI video generation needs a trial or a subscription with AI included. View subscription plans for more AI, or create and upload videos manually for free.'],
    monthly_limit: [429, "You have reached this month's AI creation limit for your plan."],
  }[receipt?.code] || [503, 'Your AI generation allowance could not be verified.'];
}

function publicJob(job, queue = null) {
  if (!job) return null;
  return {
    request_id: job.request_id, state: job.state, provider: job.provider,
    model: job.model, mode: job.mode ?? 'text', resolution: job.resolution, ratio: job.ratio,
    duration_seconds: job.duration_seconds, media_id: job.media_id ?? null,
    // Automated-concierge honesty: claimed_at set means the operator is
    // preparing this video now; queue position/pending ride along when
    // the caller read the queue (member job poll).
    claimed_at: job.claimed_at ?? null,
    attempts: Number.isInteger(job.attempts) ? job.attempts : 0,
    ...(queue ? { queue_position: queue.position, queue_pending: queue.pending } : {}),
    provenance: job.provider === SELF_HOSTED_PROVIDER_ID ? 'Generated on your server' : null,
    campaign_id: job.campaign_id ?? null,
    goal_title: job.goal_title ?? null,
    start_frame: publicFrame(job.start_frame),
    end_frame: publicFrame(job.end_frame),
    scenes: publicScenes(job.scenes),
    error: job.error ?? (job.state === 'saving' && Date.now() - new Date(job.updated_at).getTime() > RUNNING_STALE_MS
      ? 'The library save receipt is still unconfirmed. Check your library and contact support before retrying this job.' : null),
    created_at: job.created_at, updated_at: job.updated_at,
    ...(Number.isFinite(job.progress) ? { progress: job.progress } : {}),
  };
}

// Pilot burn, account-wide: the free quota belongs to the platform's
// Model Studio account, not to a member, so usage sums every finished
// generation recorded for the provider + model. Failed generations do
// not consume quota at the provider, so only finished states count.
export async function pilotUsedSeconds(env, fetcher, model) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=duration_seconds&provider=eq.' + MODEL_STUDIO_PROVIDER_ID +
    '&model=eq.' + encodeURIComponent(model) + '&state=in.(completed,provider_completed)',
    { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Video generation usage could not be verified.');
  return rows.reduce((sum, row) => sum + (Number(row.duration_seconds) || 0), 0);
}

async function readJob(env, fetcher, actor, requestId) {  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + JOB_SELECT + '&owner_id=eq.' + actor.id +
    '&request_id=eq.' + requestId + '&limit=1', { admin: true });
  if (!Array.isArray(rows) || rows.length > 1) fail(503, 'Video generation job could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

// Concierge queue depth: how many jobs are parked awaiting pickup.
// Used by the submit-time cap and by the status endpoint so the Studio
// can show an honest queue position. The pickup list itself is capped
// at the same limit, so the depth query reads one row past it.
export async function conciergeQueueDepth(env, fetcher) {
  return (await conciergeQueueStats(env, fetcher)).pending;
}

// One oldest-first queue read behind the depth cap, the status endpoint
// (pending / claimed / oldest wait) and the member job poll (this job's
// position). Claimed = a lease taken within CONCIERGE_CLAIM_LEASE_MS.
export async function conciergeQueueStats(env, fetcher, now = Date.now()) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=request_id,created_at,claimed_at&provider=eq.' +
    CONCIERGE_PROVIDER_ID +
    '&state=eq.awaiting_concierge&order=created_at.asc&limit=' +
    (CONCIERGE_PENDING_LIMIT + 1),
    { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Video generation queue could not be verified.');
  const oldest = rows.length > 0 ? Date.parse(rows[0].created_at) : NaN;
  return {
    pending: rows.length,
    claimed: rows.filter((row) => {
      const claimed = Date.parse(row.claimed_at || '');
      return Number.isFinite(claimed) && now - claimed < CONCIERGE_CLAIM_LEASE_MS;
    }).length,
    oldest_pending_age_seconds: Number.isFinite(oldest)
      ? Math.max(0, Math.floor((now - oldest) / 1000)) : null,
    rows,
  };
}

// Owner-scoped job list for agent chat context (2026-12-20): the jobs
// table is service-role-only and keyed (owner_id, request_id) — there is
// no id column and no member-JWT read. This helper is the only chat path:
// verified owner id in, that owner's jobs + concierge queue position out.
export async function listOwnerVideoJobs(env, fetcher, ownerId, limit = 10) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + JOB_SELECT + '&owner_id=eq.' + ownerId +
    '&order=created_at.desc&limit=' + Math.min(20, Math.max(1, limit)),
    { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Video jobs could not be verified.');
  const mine = rows.filter((r) => r.owner_id === ownerId);
  let queue = null;
  try { queue = await conciergeQueueStats(env, fetcher); } catch { queue = null; }
  return mine.map((job) => {
    const position = queue && job.state === 'awaiting_concierge'
      ? queue.rows.findIndex((r) => r.request_id === job.request_id) + 1 : 0;
    return { ...publicJob(job, position > 0
      ? { position, pending: queue.pending } : null),
      prompt: typeof job.prompt === 'string' ? job.prompt.slice(0, 160) : null };
  });
}

export const CONCIERGE_QUEUE_FULL_MESSAGE =
  'The video queue is full right now — 20 videos are waiting for the concierge. ' +
  'Try again once the queue clears; this request was not counted against your AI creations.';

async function patchJob(env, fetcher, actor, requestId, fields, filter = '') {
  const rows = await supabase(env, fetcher,
    JOBS + '?owner_id=eq.' + actor.id + '&request_id=eq.' + requestId + filter +
    '&select=' + JOB_SELECT,
    { method: 'PATCH', admin: true, prefer: 'return=representation',
      body: { ...fields, updated_at: new Date().toISOString() } });
  if (!Array.isArray(rows) || rows.length > 1) fail(503, 'Video generation job update could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

// Member cancel for a still-queued job (2026-12-20): owner-checked CAS
// only while unclaimed and queued, so a job the concierge/connector has
// picked up can never be cancelled under it. No 'cancelled' state exists
// in the DB constraint; the job lands in 'failed' with an honest
// cancelled-by-you error and the allowance never completes.
async function cancelJob(request, env, fetcher, requestId) {
  const actor = await member(request, env, fetcher);
  const job = await readJob(env, fetcher, actor, requestId);
  if (!job) return response(404, { error: 'Video generation job not found.' });
  if (!['awaiting_concierge', 'awaiting_self_hosted', 'submitted'].includes(job.state) || job.claimed_at)
    return response(409, { error: 'This video is already being prepared and can no longer be cancelled.', job: publicJob(job) });
  const cancelled = await patchJob(env, fetcher, actor, requestId,
    { state: 'failed', error: 'Cancelled by you before it was prepared. No video was generated.' },
    '&state=in.(awaiting_concierge,awaiting_self_hosted,submitted)&claimed_at=is.null');
  if (!cancelled)
    return response(409, { error: 'This video was just picked up and can no longer be cancelled.' });
  return response(200, { job: publicJob(cancelled) });
}

async function submitJob(request, env, fetcher) {
  if (!videoAIReady(env) && !selfHostedVideoReady(env))
    return response(503, { error: 'AI video generation is not currently available.' });
  const input = validateVideoRequest(await readJsonBody(request, 24000));
  // Readiness follows the member's provider choice: a self-hosted job
  // needs only the shared pipeline + encryption (their machine renders),
  // a platform job needs the platform provider configured.
  if (input.provider === SELF_HOSTED_PROVIDER_ID && !selfHostedVideoReady(env))
    return response(503, { error: 'Generating on your own server is not currently available.' });
  if (input.provider !== SELF_HOSTED_PROVIDER_ID && !videoAIReady(env))
    return response(503, { error: 'AI video generation is not currently available.' });
  const actor = await member(request, env, fetcher);
  const aiConsent = await verifyOwnerAIConsent(env, { uid: actor.id, jwt: actor.jwt }, fetcher);
  if (!aiConsent.allowed) return response(aiConsent.status, {
    error: aiConsent.status === 403
      ? 'Turn on AI Assistance in My Account to use AI video generation.'
      : 'AI permission could not be verified.' });

  const providerIdEarly = input.provider ?? videoProviderId(env);
  // Unified image + video: library frame stills are verified against the
  // member's own library (owner-filtered) and provenance is read from the
  // stored record — before any allowance is reserved, so a frame that is
  // not theirs costs nothing. Provider capability is checked the same
  // way: a synchronous platform/BYOK provider animates one start frame
  // (image-to-video); an end frame or a storyboard needs a renderer that
  // can honor it (the member's own server or the concierge), and saying
  // so beats silently dropping the member's stills.
  const syncProvider = providerIdEarly !== CONCIERGE_PROVIDER_ID &&
    providerIdEarly !== SELF_HOSTED_PROVIDER_ID;
  if (syncProvider && input.endFrame)
    return response(422, { error: 'An end frame needs your own server or the concierge — the IFund video provider animates from a start frame only. Remove the end frame, or choose "My own server".' });
  if (syncProvider && input.scenes.length > 0)
    return response(422, { error: 'A storyboard needs your own server or the concierge to animate and join the scenes — the IFund video provider makes one clip from a start frame. Remove the scenes, or choose "My own server".' });
  if (syncProvider && input.startFrame?.source === 'library' && !frameSigningReady(env))
    return response(422, { error: 'A library start frame cannot be handed to the IFund video provider on this deployment yet. Use a public image link, your own server, or the concierge.' });
  let frames = { startFrame: null, endFrame: null, scenes: [] };
  {
    const ids = libraryFrameIds(input);
    let rows = new Map();
    if (ids.length > 0) {
      const found = await supabase(env, fetcher,
        '/rest/v1/ifund_member_media?select=id,owner_id,content_kind,content_type,file_name,provenance,deletion_requested_at' +
        '&owner_id=eq.' + actor.id + '&id=in.(' + ids.join(',') + ')&limit=20',
        { admin: true });
      if (!Array.isArray(found)) fail(503, 'Your media library could not be verified.');
      rows = new Map(found.filter((row) => row.owner_id === actor.id)
        .map((row) => [row.id, row]));
    }
    frames = resolveFrames(input, rows);
  }

  // Pilot capacity gate (checked before any allowance is reserved): on
  // the Model Studio pilot, a request that would pass the model's known
  // free quota fails closed with the pilot-capacity state. There is no
  // paid fallback behind this gate.
  const providerId = input.provider ?? videoProviderId(env);
  if (providerId === MODEL_STUDIO_PROVIDER_ID && env.IFUND_VIDEO_ALLOW_PAID_MODELS !== 'enabled') {
    const model = providerModel(env, providerId, input.mode);
    const quota = FREE_QUOTA_SECONDS[model];
    if (quota !== undefined) {
      const used = await pilotUsedSeconds(env, fetcher, model);
      if (used + input.duration > quota)
        return response(429, { error: PILOT_CAPACITY_MESSAGE, code: 'pilot_capacity' });
    }
  }

  let receipt;
  // Self-hosted gates, before any allowance is reserved: a saved server
  // must exist (setup is a member action, not a generation failure), a
  // resubmit returns the existing job, and one member may have at most
  // SELF_HOSTED_MAX_ACTIVE_JOBS self-hosted jobs in flight so a single
  // server config cannot flood the Worker/R2 ingest path.
  let selfHostedServer = null;
  if (providerId === SELF_HOSTED_PROVIDER_ID) {
    const queued = await readJob(env, fetcher, actor, input.requestId);
    if (queued) return response(200, { job: publicJob(queued) });
    selfHostedServer = await readSelfHostedServer(env, fetcher, actor.id);
    if (!selfHostedServer)
      return response(422, {
        error: 'Set up your own server first, then generate. Open the setup form above and save your ComfyUI, Connector, or Custom API details.',
        code: 'self_hosted_not_configured',
      });
    if (selfHostedServer.server_type === 'comfyui') {
      if (input.scenes.length)
        return response(422, { error: 'Direct ComfyUI cannot stitch storyboard scenes yet. Use a custom rendering server, custom Connector command, or concierge.' });
      const workflow = JSON.stringify(selfHostedServer.workflow_json || {});
      if (input.endFrame && !workflow.includes('__IFUND_END_IMAGE__'))
        return response(422, { error: 'The saved ComfyUI workflow cannot use an end frame. Supply a workflow with the end-frame placeholder or select a different renderer.' });
      if ((input.startFrame || input.imageUrl) && selfHostedServer.workflow_json && !workflow.includes('__IFUND_START_IMAGE__'))
        return response(422, { error: 'The saved ComfyUI workflow does not use the start-frame placeholder.' });
    }
    if (await selfHostedActiveJobs(env, fetcher, actor.id) >= SELF_HOSTED_MAX_ACTIVE_JOBS)
      return response(429, {
        error: 'Your server already has ' + SELF_HOSTED_MAX_ACTIVE_JOBS +
          ' videos in progress. Wait for one to finish, then generate the next.',
        code: 'self_hosted_busy',
      });
  }
  // Concierge queue cap (max 20 pending): the pickup list only ever
  // shows 20, so a 21st job would wait behind a queue the runner never
  // sees. Refuse before any allowance is reserved. A resubmit of a job
  // that is already queued returns that job instead of counting twice.
  if (providerId === CONCIERGE_PROVIDER_ID) {
    const queued = await readJob(env, fetcher, actor, input.requestId);
    if (queued) return response(200, { job: publicJob(queued) });
    if (await conciergeQueueDepth(env, fetcher) >= CONCIERGE_PENDING_LIMIT)
      return response(429, { error: CONCIERGE_QUEUE_FULL_MESSAGE, code: 'concierge_queue_full' });
  }

  try {
    receipt = await reserveTrialContent(env, actor.jwt, 'video', input.requestId, fetcher);
  } catch {
    // A genuine allowance-check failure (the reserve RPC itself failed) is
    // the only state that may say "could not be verified" (PR #402 / D7).
    return response(503, { error: 'Your AI generation allowance could not be verified.' });
  }
  if (!receipt.allowed) {
    const [status, error] = allowanceDenial(receipt);
    return response(status, { error });
  }

  const existing = await readJob(env, fetcher, actor, input.requestId);
  if (existing) return response(200, { job: publicJob(existing) });

  // A campaign reference is verified against the member's own campaigns
  // before anything is built from it. For the concierge provider the
  // brief is assembled now, server-side, from that campaign's context —
  // the job then waits for pickup instead of calling an external API,
  // and no pilot quota or paid-model gate applies (no provider credits
  // exist to spend); the allowance reservation above is the only gate.
  const campaign = input.campaignId
    ? await readOwnCampaign(env, fetcher, actor, input.campaignId) : null;
  // The concierge and the member's own server both render off-platform
  // from the same discretion-scanned brief.
  const brief = providerId === CONCIERGE_PROVIDER_ID || providerId === SELF_HOSTED_PROVIDER_ID
    ? buildConciergeBrief({
        campaign,
        goal: !campaign && input.goalSubject
          ? { title: input.goalTitle, category: input.goalCategory } : null,
        prompt: input.prompt, mode: input.mode, imageUrl: input.imageUrl,
        resolution: input.resolution, ratio: input.ratio, duration: input.duration,
        ...frames,
        frameDownloadBase: (providerId === CONCIERGE_PROVIDER_ID
          ? '/api/ai/videos/concierge/jobs/' : '/api/ai/videos/self-hosted/jobs/') +
          input.requestId + '/frames',
      })
    : null;

  const now = new Date().toISOString();
  const body = {
    owner_id: actor.id, request_id: input.requestId, provider: providerId,
    model: providerId === SELF_HOSTED_PROVIDER_ID
      ? (selfHostedServer?.model || SELF_HOSTED_DEFAULT_MODEL)
      : providerModel(env, providerId, input.mode),
    state: 'submitted', prompt: input.prompt,
    resolution: input.resolution, ratio: input.ratio,
    duration_seconds: input.duration, mode: input.mode,
    image_url: input.imageUrl, rights_confirmed: input.rightsConfirmed,
    start_frame: frames.startFrame, end_frame: frames.endFrame,
    scenes: frames.scenes,
    allowance_tracked: receipt.tracked === true,
    created_at: now, updated_at: now,
  };
  let select = JOB_SELECT;
  if (input.campaignId) { body.campaign_id = input.campaignId; select = CONCIERGE_JOB_SELECT; }
  if (!input.campaignId && input.goalSubject) {
    // The goal/plan anchor is recorded on the job (migration
    // 20261128020000) so the generation stays attributable to its subject.
    // JOB_SELECT already carries goal_title/goal_category.
    body.goal_title = input.goalTitle;
    body.goal_category = input.goalCategory;
  }
  if (brief !== null) {
    body.state = providerId === SELF_HOSTED_PROVIDER_ID
      ? 'awaiting_self_hosted' : 'awaiting_concierge';
    body.brief = brief;
    if (select === JOB_SELECT) select = CONCIERGE_JOB_SELECT;
  }
  const inserted = await supabase(env, fetcher, JOBS + '?select=' + select, {
    method: 'POST', admin: true, prefer: 'return=representation', body,
  });
  if (!Array.isArray(inserted) || inserted.length !== 1)
    fail(503, 'Video generation job could not be recorded.');
  return response(202, { job: publicJob(inserted[0]) });
}

async function claimJob(env, fetcher, actor, job) {
  if (job.state === 'submitted')
    return patchJob(env, fetcher, actor, job.request_id, { state: 'running' }, '&state=eq.submitted');
  if (job.state === 'running' &&
      Date.now() - new Date(job.updated_at).getTime() > RUNNING_STALE_MS)
    // A previous Advance stopped mid-run (closed tab, network loss). The
    // updated_at equality filter makes the re-claim single-winner.
    return patchJob(env, fetcher, actor, job.request_id, { state: 'running' },
      '&state=eq.running&updated_at=eq.' + encodeURIComponent(job.updated_at));
  return null;
}

// The one byte-verification every finished video passes before storage,
// wherever the bytes came from (a provider download or a concierge
// return): bounded size and a real MP4/WebM signature for the declared
// type. Anything else is never stored and never completes an allowance.
function verifyVideoBytes(bytes, headerType) {
  if (bytes.length < MIN_VIDEO_BYTES || bytes.length > MAX_VIDEO_BYTES)
    fail(503, 'The generated video could not be verified for saving. Retry to finish saving it — the generation will not be repeated.');
  if (!['video/mp4', 'video/webm'].includes(headerType)) fail(415, 'Only declared MP4 or WebM videos can be saved.');
  const type = headerType;
  if (!memberMediaSignature(bytes, type))
    fail(503, 'The generated file is not a valid ' + (type === 'video/webm' ? 'WebM' : 'MP4') + ' video, so it was not saved.');
  return type;
}

async function downloadProviderVideo(fetcher, videoUrl, { safe = false, headers = undefined } = {}) {
  let result;
  try {
    // Self-hosted result URLs come from the member's server, so they are
    // fetched through the SSRF guard (public https, redirect re-checked)
    // even though they were validated when recorded.
    result = safe
      ? await safeFetch(fetcher, videoUrl, { signal: AbortSignal.timeout(120000), headers })
      : await fetcher(videoUrl, { signal: AbortSignal.timeout(120000) });
  } catch {
    fail(503, 'Your video was generated but could not be downloaded for saving. Retry to finish saving it — the generation will not be repeated.');
  }
  if (!result.ok)
    fail(503, 'Your video was generated but could not be downloaded for saving. Retry to finish saving it — the generation will not be repeated.');
  const declared = Number(result.headers?.get?.('content-length') || 0);
  if (declared > MAX_VIDEO_BYTES)
    fail(503, 'The generated video is larger than the 40 MB private library limit, so it cannot be saved.');
  const bytes = await boundedBytes(result, MAX_VIDEO_BYTES);
  const headerType = String(result.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
  const type = verifyVideoBytes(bytes, headerType);
  return { bytes, type };
}

// Store already-verified bytes through the Phase 1 pipeline, complete
// the allowance (only ever after the verified store), and mark the job
// completed. completeAllowance is the caller's own completion call —
// the member-JWT completion on the provider path, the trusted
// service-role completion on the concierge return path — so both paths
// share identical storage and ordering semantics.
async function storeVerifiedVideo(env, fetcher, actor, job, bytes, type,
  completeAllowance, patchFilter = '') {
  if (job.provider === SELF_HOSTED_PROVIDER_ID) {
    const requested = job.scenes?.length ? job.scenes.reduce((n, scene) => n + Number(scene.duration_seconds || 0), 0)
      : Number(job.duration_seconds);
    const duration = videoDurationSeconds(bytes, type);
    if (!Number.isFinite(requested) || requested <= 0 || duration === null ||
        duration < Math.max(1, requested - 2) || duration > requested + 3)
      fail(422, 'The returned video duration could not be verified against this project. Export an MP4 or WebM with readable duration metadata and the requested length.');
  }
  const selfHosted = job.provider === SELF_HOSTED_PROVIDER_ID;
  if (selfHosted) {
    const claimed = await patchJob(env, fetcher, actor, job.request_id, {
      state: 'saving', error: null,
    }, '&state=eq.' + job.state);
    if (!claimed) return await readJob(env, fetcher, actor, job.request_id) ?? job;
  }
  const bucket = env.IFUND_CAMPAIGN_MEDIA;
  let stored;
  try {
    stored = await storeMemberMediaBytes(env, fetcher, bucket, actor, {
    bytes, type, name: 'AI-generated video.' + (type === 'video/webm' ? 'webm' : 'mp4'),
    provenance: job.provider === SELF_HOSTED_PROVIDER_ID ? 'self-hosted-video'
      : job.provider === CONCIERGE_PROVIDER_ID ? 'concierge-video' : 'ifund-video',
    });
  } catch (error) {
    if (selfHosted) {
      // If R2/metadata registration is uncertain, retain the claim: a second
      // save could create duplicate library items. Safe failures can retry.
      const uncertain = /receipt is uncertain|receipt may already exist|cleanup requires recovery/i.test(String(error?.message));
      if (!uncertain) await patchJob(env, fetcher, actor, job.request_id,
        { state: job.state }, '&state=eq.saving');
    }
    throw error;
  }
  let finalizeNote = null;
  try {
    const done = await completeAllowance();
    if (done !== true) finalizeNote = 'The video is saved, but its allowance receipt could not be finalized.';
  } catch {
    finalizeNote = 'The video is saved, but its allowance receipt could not be finalized.';
  }
  const completed = await patchJob(env, fetcher, actor, job.request_id, {
    state: 'completed', media_id: stored.id, error: finalizeNote,
    // Terminal: the automated-concierge lease (if any) ends with the job.
    claimed_at: null,
  }, selfHosted ? '&state=eq.saving' : patchFilter);
  return completed ?? await readJob(env, fetcher, actor, job.request_id) ?? job;
}

async function selfHostedDownloadOptions() {
  // Member-controlled public URLs must never receive an IFund-wide secret.
  // Authenticated local servers should use the polling Connector.
  return { safe: true };
}

async function storeFinishedVideo(env, fetcher, actor, job) {
  const downloadOptions = job.provider === SELF_HOSTED_PROVIDER_ID
    ? await selfHostedDownloadOptions(env, fetcher, actor.id, job) : {};
  const { bytes, type } = await downloadProviderVideo(fetcher, job.provider_video_url, downloadOptions);
  return storeVerifiedVideo(env, fetcher, actor, job, bytes, type,
    () => completeTrialContent(env, actor.jwt, {
      tracked: job.allowance_tracked === true, requestId: job.request_id, kind: 'video',
    }, fetcher));
}

async function advanceJob(request, env, fetcher, requestId) {
  if (!videoAIReady(env) && !selfHostedVideoReady(env))
    return response(503, { error: 'AI video generation is not currently available.' });
  const actor = await member(request, env, fetcher);
  let job = await readJob(env, fetcher, actor, requestId);
  if (!job) return response(404, { error: 'Video generation job not found.' });
  if (job.provider === SELF_HOSTED_PROVIDER_ID && !selfHostedVideoReady(env))
    return response(503, { error: 'Generating on your own server is not currently available.' });
  if (job.provider !== SELF_HOSTED_PROVIDER_ID && !videoAIReady(env))
    return response(503, { error: 'AI video generation is not currently available.' });
  if (job.state === 'completed' || job.state === 'failed')
    return response(200, { job: publicJob(job) });

  // Self-hosted: dispatch to (or poll) the member's own server, or wait
  // for their Connector. A completed outcome falls through to the shared
  // provider_completed storage block below.
  if (job.provider === SELF_HOSTED_PROVIDER_ID &&
      ['awaiting_self_hosted', 'running', 'provider_pending'].includes(job.state)) {
    const advanced = await advanceSelfHostedJob(request, env, fetcher, actor, job);
    if (advanced.response) return advanced.response;
    job = advanced.job;
  }

  if ((job.state === 'submitted' || job.state === 'running') &&
      job.provider !== SELF_HOSTED_PROVIDER_ID) {
    const claimed = await claimJob(env, fetcher, actor, job);
    if (!claimed) {
      const current = await readJob(env, fetcher, actor, requestId);
      return response(200, { job: publicJob(current ?? job) });
    }
    job = claimed;
    const provider = createVideoProvider(env, fetcher, job.provider);
    if (!provider) fail(503, 'AI video generation is not currently available.');
    // The provider prompt is built from the job's own subject — the
    // member's campaign (read here, ownership-verified) or the named
    // goal/plan — under the same content-generation-context rules as the
    // concierge brief, and through the same discretion strip, so pleading
    // or private wording never reaches a provider either.
    const subjectCampaign = job.campaign_id
      ? await readOwnCampaign(env, fetcher, actor, job.campaign_id) : null;
    const subjectGoal = !subjectCampaign && job.goal_title
      ? { title: job.goal_title, category: job.goal_category ?? null } : null;
    const subjectSource = [
      subjectCampaign?.title, subjectCampaign?.summary, subjectCampaign?.story,
      subjectGoal?.title, job.prompt,
    ].filter(Boolean).join('\n');
    const providerPrompt = stripPublicFacingViolations(buildVideoPrompt({
      campaign: subjectCampaign,
      goal: subjectGoal,
      prompt: job.prompt, mode: job.mode, imageUrl: job.image_url,
      resolution: job.resolution, ratio: job.ratio, duration: job.duration_seconds,
      startFrame: job.start_frame ?? null,
    }), subjectSource);
    // Image-to-video start frame: an external link goes as-is; a library
    // still goes as a per-job signed frame URL the provider fetches —
    // the still itself never becomes public.
    let startImage = job.mode === 'image' ? job.image_url : undefined;
    if (job.mode === 'image' && job.start_frame?.source === 'library') {
      if (!frameSigningReady(env))
        fail(503, 'Your library start frame cannot be handed to the video provider on this deployment yet.');
      const sig = await signFrameAccess(env, actor.id, job.request_id, 'start');
      startImage = new URL(request.url).origin +
        '/api/ai/videos/jobs/' + job.request_id + '/frames/start?sig=' + sig;
    }
    if (!providerPrompt || findPublicFacingViolations(providerPrompt, subjectSource).length > 0)
      fail(503, 'A video prompt could not be prepared from this campaign wording. ' +
        'Remove direct appeals from the campaign text and the video description, then try again.');
    let outcome;
    try {
      outcome = await provider.submit({
        prompt: providerPrompt, resolution: job.resolution,
        ratio: job.ratio, duration: job.duration_seconds,
        image: startImage,
      });
    } catch (error) {
      if (error instanceof VideoProviderError) {
        const failed = await patchJob(env, fetcher, actor, requestId,
          { state: 'failed', error: error.message });
        return response(200, { job: publicJob(failed ?? { ...job, state: 'failed', error: error.message }) });
      }
      throw error;
    }
    if (outcome.status === 'pending') {
      const pending = await patchJob(env, fetcher, actor, requestId,
        { state: 'provider_pending', provider_job_id: outcome.providerJobId, error: null });
      return response(200, { job: publicJob(pending ?? { ...job, state: 'provider_pending' }) });
    }
    // Record the finished generation BEFORE storage so a storage failure
    // can never silently discard it (D8).
    job = await patchJob(env, fetcher, actor, requestId, {
      state: 'provider_completed', provider_video_url: outcome.videoUrl, error: null,
    }) ?? { ...job, state: 'provider_completed', provider_video_url: outcome.videoUrl };
  }

  if (job.state === 'provider_pending' && job.provider !== SELF_HOSTED_PROVIDER_ID) {
    const provider = createVideoProvider(env, fetcher, job.provider);
    if (!provider) fail(503, 'AI video generation is not currently available.');
    let outcome;
    try {
      outcome = await provider.poll(job.provider_job_id);
    } catch (error) {
      if (error instanceof VideoProviderError) fail(503, error.message);
      throw error;
    }
    if (outcome.status === 'pending') return response(200, { job: publicJob(job) });
    if (outcome.status === 'failed') {
      const failure = outcome.error || 'The video provider could not finish this generation.';
      const failed = await patchJob(env, fetcher, actor, requestId,
        { state: 'failed', error: failure });
      return response(200, { job: publicJob(failed ?? { ...job, state: 'failed', error: failure }) });
    }
    job = await patchJob(env, fetcher, actor, requestId, {
      state: 'provider_completed', provider_video_url: outcome.videoUrl, error: null,
    }) ?? { ...job, state: 'provider_completed', provider_video_url: outcome.videoUrl };
  }

  if (job.state === 'provider_completed') {
    try {
      const completed = await storeFinishedVideo(env, fetcher, actor, job);
      return response(200, { job: publicJob(completed) });
    } catch (error) {
      // Storage/download failure: the finished generation stays recorded on
      // the job in provider_completed; a later Advance retries ONLY the
      // save. Surface the reason on the job, not as a lost generation.
      const message = error instanceof Error ? String(error.message).slice(0, 240)
        : 'Your video was generated but could not be saved. Retry to finish saving it.';
      const noted = await patchJob(env, fetcher, actor, requestId, { error: message });
      return response(200, { job: publicJob(noted ?? { ...job, error: message }) });
    }
  }
  return response(200, { job: publicJob(job) });
}

// --- Self-hosted server config, dispatch, connector and callback API -----
// Member routes use the member JWT; the API key is encrypted at rest
// Legacy ciphertext is preserved and never returned or transmitted. Connector
// routes authenticate with the per-member connector token (shown once at
// save, stored as a SHA-256 hash). The custom callback authenticates with
// a per-job HMAC secret derived server-side and never stored.

async function readSelfHostedServer(env, fetcher, ownerId) {
  const rows = await supabase(env, fetcher,
    SERVERS + '?select=' + SERVER_SELECT + '&owner_id=eq.' + ownerId + '&limit=1',
    { admin: true });
  if (!Array.isArray(rows) || rows.length > 1)
    fail(503, 'Your server setup could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

async function selfHostedActiveJobs(env, fetcher, ownerId) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=request_id&owner_id=eq.' + ownerId +
    '&provider=eq.' + SELF_HOSTED_PROVIDER_ID +
    '&state=in.(awaiting_self_hosted,running,provider_pending,provider_completed,saving)' +
    '&limit=' + (SELF_HOSTED_MAX_ACTIVE_JOBS + 1), { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Video generation queue could not be verified.');
  return rows.length;
}

function publicServer(row) {
  if (!row) return null;
  return {
    configured: true,
    type: row.server_type,
    base_url: row.base_url ?? null,
    model: row.model,
    workflow_saved: Boolean(row.workflow_json),
    connector_token_saved: Boolean(row.connector_token_hash),
    connector_last_seen_at: row.connector_last_seen_at ?? null,
    last_test_at: row.last_test_at ?? null,
    last_test_ok: row.last_test_ok ?? null,
    last_test_detail: row.last_test_detail ?? null,
    updated_at: row.updated_at ?? null,
  };
}

function selfHostedGate(env) {
  return selfHostedVideoReady(env) ? null
    : response(503, { error: 'Generating on your own server is not currently available.' });
}

async function getSelfHostedServer(request, env, fetcher) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const actor = await member(request, env, fetcher);
  const row = await readSelfHostedServer(env, fetcher, actor.id);
  return response(200, { server: publicServer(row) });
}

async function putSelfHostedServer(request, env, fetcher) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const actor = await member(request, env, fetcher);
  const config = validateServerConfig(await readJsonBody(request, 70000));
  const existing = await readSelfHostedServer(env, fetcher, actor.id);
  // No key prompts on this release. Preserve any encrypted legacy value
  // without exposing or forwarding it; never discard an existing secret.
  const apiKeyCiphertext = existing?.api_key_ciphertext ?? null;
  // Saving a connector setup mints a fresh token (returned once, stored
  // hashed) and revokes the previous one; other types hold no token.
  let connectorToken = null;
  let connectorTokenHash = null;
  if (config.type === 'connector') {
    connectorToken = generateConnectorToken();
    connectorTokenHash = await hashConnectorToken(connectorToken);
  }
  const now = new Date().toISOString();
  const rows = await supabase(env, fetcher,
    SERVERS + '?on_conflict=owner_id&select=' + SERVER_SELECT, {
      method: 'POST', admin: true,
      prefer: 'resolution=merge-duplicates,return=representation',
      body: {
        owner_id: actor.id, server_type: config.type, base_url: config.baseUrl,
        api_key_ciphertext: apiKeyCiphertext, model: config.model,
        workflow_json: config.workflow === undefined
          ? (existing?.workflow_json ?? null) : config.workflow,
        connector_token_hash: connectorTokenHash,
        connector_last_seen_at: null,
        last_test_at: null, last_test_ok: null, last_test_detail: null,
        created_at: existing?.created_at ?? now, updated_at: now,
      },
    });
  if (!Array.isArray(rows) || rows.length !== 1)
    fail(503, 'Your server setup could not be saved.');
  return response(200, {
    server: publicServer(rows[0]),
    ...(connectorToken ? { connector_token: connectorToken } : {}),
  });
}

async function deleteSelfHostedServer(request, env, fetcher) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const actor = await member(request, env, fetcher);
  await supabase(env, fetcher, SERVERS + '?owner_id=eq.' + actor.id,
    { method: 'DELETE', admin: true, prefer: 'return=minimal' });
  return response(200, { server: null });
}

async function selfHostedAuthHeaders() {
  // A member can supply arbitrary public origins. Never forward a shared
  // platform credential to one. Private/authenticated servers use Connector.
  return {};
}

// A real connection test: an actual request to the member's server with
// a short timeout, reporting what actually answered. Never a fake pass.
async function testSelfHostedServer(request, env, fetcher) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const actor = await member(request, env, fetcher);
  const body = await readJsonBody(request, 70000);
  const saved = await readSelfHostedServer(env, fetcher, actor.id);
  const testingSaved = !body || typeof body !== 'object' || body.type === undefined;
  let config;
  if (testingSaved) {
    if (!saved)
      return response(422, { error: 'Save your server setup first, then test the connection.' });
    config = { type: saved.server_type, baseUrl: saved.base_url, apiKey: undefined, model: saved.model };
  } else {
    config = validateServerConfig(body);
  }
  const started = Date.now();
  let test;
  if (config.type === 'connector') {
    const seen = saved?.connector_last_seen_at
      ? Date.now() - new Date(saved.connector_last_seen_at).getTime() : Infinity;
    test = seen <= 120000
      ? { ok: true, reachable: true, latency_ms: null,
          detail: 'Your Connector checked in within the last 2 minutes, so it can pick up jobs.' }
      : { ok: false, reachable: false, latency_ms: null,
          detail: saved?.connector_last_seen_at
            ? 'Your Connector has not checked in recently. Start it on your computer, wait a few seconds, then test again.'
            : 'Your Connector has not checked in yet. Save this setup, start the Connector with the token shown, wait a few seconds, then test again.' };
  } else {
    const headers = await selfHostedAuthHeaders(env);
    const probe = async (path) => {
      const res = await safeFetch(fetcher, config.baseUrl + path,
        { headers, signal: AbortSignal.timeout(8000) });
      const text = await res.text().catch(() => '');
      let data = null;
      try { data = JSON.parse(text); } catch { /* non-JSON is still an answer */ }
      return { status: res.status, ok: res.ok, data };
    };
    try {
      if (config.type === 'comfyui') {
        const stats = await probe('/system_stats');
        const latency = Date.now() - started;
        if (!stats.ok) {
          test = { ok: false, reachable: true, latency_ms: latency,
            detail: 'Your server answered (HTTP ' + stats.status + ') but ComfyUI did not report its status. Check the address and API key.' };
        } else {
          let models = null, modelNote = '';
          try {
            const list = await probe('/models/diffusion_models');
            if (Array.isArray(list.data)) {
              models = list.data.filter((name) => typeof name === 'string').slice(0, 50);
              modelNote = models.some((name) => /wan2\.2_ti2v_5b/i.test(name))
                ? ' The Wan2.2-TI2V-5B model file is present.'
                : ' The Wan2.2-TI2V-5B model file was not listed — download it before generating, or save your own workflow.';
            }
          } catch { /* model list is best-effort detail */ }
          test = { ok: true, reachable: true, latency_ms: latency,
            detail: 'ComfyUI answered in ' + latency + ' ms.' + modelNote,
            ...(models ? { models } : {}) };
        }
      } else {
        let health = await probe('/health');
        if (health.status === 404) health = await probe('/');
        const latency = Date.now() - started;
        test = health.ok
          ? { ok: true, reachable: true, latency_ms: latency,
              detail: 'Your server answered in ' + latency + ' ms.' }
          : { ok: false, reachable: true, latency_ms: latency,
              detail: 'Your server answered (HTTP ' + health.status + ') but did not confirm it is ready. Check the address, API key, and that it serves GET /health.' };
      }
    } catch (error) {
      test = { ok: false, reachable: false, latency_ms: Date.now() - started,
        detail: error instanceof SelfHostedConfigError ? error.message
          : 'IFund could not reach your server. Check it is running, the address is public https, and any firewall or tunnel allows IFund in.' };
    }
  }
  let server = saved;
  if (testingSaved && saved) {
    const rows = await supabase(env, fetcher,
      SERVERS + '?owner_id=eq.' + actor.id + '&select=' + SERVER_SELECT, {
        method: 'PATCH', admin: true, prefer: 'return=representation',
        body: {
          last_test_at: new Date().toISOString(), last_test_ok: test.ok,
          last_test_detail: test.detail.slice(0, 300),
          updated_at: new Date().toISOString(),
        },
      }).catch(() => null);
    if (Array.isArray(rows) && rows.length === 1) server = rows[0];
  }
  return response(200, { test, server: publicServer(server) });
}

async function readJobWithBrief(env, fetcher, ownerId, requestId) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + CONCIERGE_JOB_SELECT + '&owner_id=eq.' + ownerId +
    '&request_id=eq.' + requestId + '&limit=1', { admin: true });
  if (!Array.isArray(rows) || rows.length > 1)
    fail(503, 'Video generation job could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

const selfHostedSeed = (requestId) =>
  parseInt(requestId.replace(/-/g, '').slice(0, 8), 16) % 2147483647;

// Bytes for one resolved frame still, wherever it lives: a library still
// is read from the owner's private R2 object (owner re-verified against
// the job), an external link is fetched through the SSRF guard. Bounded
// to the library image cap either way.
async function frameBytes(env, fetcher, job, frame) {
  if (!frame) return null;
  if (frame.source === 'url') {
    const res = await safeFetch(fetcher, frame.url,
      { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('frame image download failed');
    const bytes = await boundedBytes(res, 5 * 1024 * 1024);
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg','image/png','image/webp','image/gif'].includes(type) || !memberMediaSignature(bytes,type)) throw new Error('frame image type could not be verified');
    return { bytes, type };
  }
  const rows = await supabase(env, fetcher,
    '/rest/v1/ifund_member_media?select=id,owner_id,content_kind,content_type,file_name,file_size,object_path,object_etag,deletion_requested_at' +
    '&owner_id=eq.' + job.owner_id + '&id=eq.' + frame.media_id + '&limit=1',
    { admin: true });
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row || row.owner_id !== job.owner_id || row.content_kind !== 'image' ||
      row.deletion_requested_at)
    throw new Error('frame still is no longer in the member library');
  const object = await env.IFUND_CAMPAIGN_MEDIA.get(row.object_path);
  const ext = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[row.content_type];
  if (!ext || row.object_path !== 'private/member-media/' + job.owner_id + '/' + frame.media_id + '.' + ext ||
      !object || object.size !== row.file_size || object.etag !== row.object_etag || typeof object.arrayBuffer !== 'function')
    throw new Error('frame still could not be read from the library');
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (!bytes.length || bytes.length !== row.file_size || bytes.length > 5242880 || !memberMediaSignature(bytes,row.content_type))
    throw new Error('frame still could not be verified');
  return { bytes, type: row.content_type };
}

// Dispatch or poll one self-hosted job. Returns { job } (possibly in
// provider_completed, for the shared storage block) or { response }.
// An unreachable server is an honest, retryable job error — the job
// stays queued instead of failing or faking a result.
async function advanceSelfHostedJob(request, env, fetcher, actor, job) {
  const server = await readSelfHostedServer(env, fetcher, actor.id);
  if (!server) {
    const noted = await patchJob(env, fetcher, actor, job.request_id, {
      error: 'Your server setup was removed, so this video cannot render. Save your server setup again, then retry.',
    });
    return { job: noted ?? job };
  }
  if (server.server_type === 'connector')
    return { job }; // the Connector polls IFund; nothing to dispatch

  const baseUrl = validatePublicHttpsUrl(server.base_url);
  const headers = {
    'Content-Type': 'application/json',
    ...(await selfHostedAuthHeaders(env)),
  };

  if (job.state === 'provider_pending') {
    let outcome;
    try {
      if (server.server_type === 'comfyui') {
        const res = await safeFetch(fetcher,
          baseUrl + '/history/' + encodeURIComponent(job.provider_job_id),
          { headers, signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error('history http ' + res.status);
        const mapped = mapComfyHistory(await res.json().catch(() => null), job.provider_job_id);
        outcome = mapped.status === 'completed'
          ? { status: 'completed', videoUrl: comfyViewUrl(baseUrl, mapped.file) }
          : mapped;
      } else {
        const res = await safeFetch(fetcher,
          baseUrl + '/jobs/' + encodeURIComponent(job.provider_job_id),
          { headers, signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error('jobs http ' + res.status);
        outcome = mapCustomJobState(await res.json().catch(() => null));
        if (outcome.status === 'unknown')
          outcome = { status: 'pending', progress: null,
            note: 'Your server answered but did not report a job state IFund recognizes (queued, rendering, done, or failed).' };
      }
    } catch {
      const noted = await patchJob(env, fetcher, actor, job.request_id, {
        error: 'IFund could not reach your server to check this video. It may still be rendering — keep this tab open or check again in a moment.',
      });
      return { job: noted ?? job };
    }
    if (outcome.status === 'pending') {
      const current = outcome.note
        ? await patchJob(env, fetcher, actor, job.request_id, { error: outcome.note })
        : job;
      return { job: { ...(current ?? job), progress: outcome.progress ?? null } };
    }
    if (outcome.status === 'failed') {
      const failed = await patchJob(env, fetcher, actor, job.request_id,
        { state: 'failed', error: outcome.error }, '&state=eq.provider_pending');
      return { job: failed ?? await readJob(env, fetcher, actor, job.request_id) ?? job };
    }
    const done = await patchJob(env, fetcher, actor, job.request_id, {
      state: 'provider_completed', provider_video_url: outcome.videoUrl, error: null,
    }, '&state=eq.provider_pending');
    return { job: done ?? await readJob(env, fetcher, actor, job.request_id) ?? job };
  }

  // awaiting_self_hosted (or a stale running claim): claim, then dispatch.
  if (job.state === 'running' &&
      Date.now() - new Date(job.updated_at).getTime() <= RUNNING_STALE_MS)
    return { job };
  const claimed = await patchJob(env, fetcher, actor, job.request_id,
    { state: 'running', error: null },
    job.state === 'running'
      ? '&state=eq.running&updated_at=eq.' + encodeURIComponent(job.updated_at)
      : '&state=eq.awaiting_self_hosted');
  if (!claimed) {
    const current = await readJob(env, fetcher, actor, job.request_id);
    return { job: current ?? job };
  }
  job = claimed;
  try {
    const withBrief = await readJobWithBrief(env, fetcher, actor.id, job.request_id);
    const prompt = withBrief?.brief || job.prompt;
    const { width, height } = frameSize(job.resolution, job.ratio);
    const seed = selfHostedSeed(job.request_id);
    let providerJobId;
    if (server.server_type === 'comfyui') {
      if (job.scenes?.length) throw new SelfHostedConfigError('Direct ComfyUI cannot stitch storyboard scenes. Use a custom rendering server or concierge.');
      // Image-to-video: hand ComfyUI the member's exact start still (and
      // end still, for a member workflow that wires it) through its own
      // upload endpoint — library bytes from private R2, external links
      // fetched SSRF-safely. The pinned Wan workflow animates from the
      // start still; storyboard scenes ride the brief.
      const uploadFrame = async (frame, slot) => {
        if (!frame) return null;
        const { bytes, type } = await frameBytes(env, fetcher, job, frame);
        const form = new FormData();
        form.append('image', new Blob([bytes], { type }),
          'ifund-' + slot + '-' + job.request_id + '.' + ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[type]));
        form.append('overwrite', 'true');
        const upload = await safeFetch(fetcher, baseUrl + '/upload/image', {
          method: 'POST',
          headers: await selfHostedAuthHeaders(env),
          body: form, signal: AbortSignal.timeout(30000),
        });
        const uploaded = await upload.json().catch(() => null);
        if (!upload.ok || typeof uploaded?.name !== 'string')
          throw new Error(slot + ' frame upload failed');
        return uploaded.subfolder ? uploaded.subfolder + '/' + uploaded.name : uploaded.name;
      };
      const startFrame = job.start_frame ??
        (job.mode === 'image' && job.image_url
          ? { source: 'url', url: job.image_url, provenance: 'external-url' } : null);
      const imageName = await uploadFrame(startFrame, 'start');
      const endImageName = await uploadFrame(job.end_frame ?? null, 'end');
      const res = await safeFetch(fetcher, baseUrl + '/prompt', {
        method: 'POST', headers, signal: AbortSignal.timeout(30000),
        body: JSON.stringify(buildComfyUiPayload({
          jobId: job.request_id, prompt, width, height,
          durationSeconds: job.duration_seconds, seed, imageName, endImageName,
          workflow: server.workflow_json,
        })),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.prompt_id !== 'string')
        throw new Error('comfyui prompt rejected');
      providerJobId = data.prompt_id;
    } else {
      const callbackUrl = new URL(request.url).origin +
        '/api/ai/videos/self-hosted/jobs/' + job.request_id + '/callback';
      const callbackSecret = await deriveCallbackSecret(env, actor.id, job.request_id);
      const res = await safeFetch(fetcher, baseUrl + '/jobs', {
        method: 'POST', headers, signal: AbortSignal.timeout(30000),
        body: JSON.stringify(buildCustomJobPayload({
          jobId: job.request_id, prompt, width, height,
          durationSeconds: job.duration_seconds, seed,
          imageUrl: job.mode === 'image' ? job.image_url : null,
          model: server.model, callbackUrl, callbackSecret,
          startFrame: frameForPayload(job.start_frame,
            '/api/ai/videos/self-hosted/jobs/' + job.request_id + '/frames/start'),
          endFrame: frameForPayload(job.end_frame,
            '/api/ai/videos/self-hosted/jobs/' + job.request_id + '/frames/end'),
          scenes: scenesForPayload(job.scenes, (index) =>
            '/api/ai/videos/self-hosted/jobs/' + job.request_id + '/frames/scene-' + (index + 1)),
        })),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.accepted !== true || typeof data?.server_job_id !== 'string' || !data.server_job_id.trim())
        throw new Error('custom server rejected the job');
      providerJobId = String(data?.server_job_id || data?.job_id || data?.id || job.request_id);
    }
    const pending = await patchJob(env, fetcher, actor, job.request_id, {
      state: 'provider_pending', provider_job_id: providerJobId, error: null,
    }, '&state=eq.running');
    return { job: pending ?? await readJob(env, fetcher, actor, job.request_id) ?? job };
  } catch (error) {
    const message = error instanceof SelfHostedConfigError ? error.message
      : 'IFund could not send this video to your server. Check your server is running and reachable at its public https address, then retry — this attempt does not count as a completed creation.';
    const requeued = await patchJob(env, fetcher, actor, job.request_id, {
      state: 'awaiting_self_hosted', error: message,
    }, '&state=eq.running');
    return { job: requeued ?? await readJob(env, fetcher, actor, job.request_id) ?? job };
  }
}

// --- Connector pickup API ---------------------------------------------------
// Authenticated by the per-member connector token, never a member JWT:
// the caller is the script on the member's own machine.

async function connectorServer(request, env, fetcher) {
  const token = request.headers.get('x-ifund-connector-token') || '';
  if (token.length < 20 || token.length > 200) return null;
  const hash = await hashConnectorToken(token);
  const rows = await supabase(env, fetcher,
    SERVERS + '?select=' + SERVER_SELECT + '&connector_token_hash=eq.' + hash + '&limit=1',
    { admin: true });
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const server = rows[0];
  await supabase(env, fetcher, SERVERS + '?owner_id=eq.' + server.owner_id, {
    method: 'PATCH', admin: true, prefer: 'return=minimal',
    body: { connector_last_seen_at: new Date().toISOString() },
  }).catch(() => null);
  return server;
}

function connectorPendingView(job) {
  const { width, height } = frameSize(job.resolution, job.ratio);
  const base = '/api/ai/videos/self-hosted/jobs/' + job.request_id + '/frames';
  return {
    request_id: job.request_id, brief: job.brief ?? null, prompt: job.prompt,
    mode: job.mode ?? 'text', image_url: job.image_url ?? null,
    start_frame: frameForPayload(job.start_frame, base + '/start'),
    end_frame: frameForPayload(job.end_frame, base + '/end'),
    scenes: scenesForPayload(job.scenes, (index) => base + '/scene-' + (index + 1)),
    resolution: job.resolution, ratio: job.ratio,
    duration_seconds: job.duration_seconds, model: job.model,
    width, height, fps: 24, seed: selfHostedSeed(job.request_id),
    created_at: job.created_at,
  };
}

async function connectorPending(request, env, fetcher) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const server = await connectorServer(request, env, fetcher);
  if (!server) return response(401, { error: 'Connector token is not authorized.' });
  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + CONCIERGE_JOB_SELECT + '&owner_id=eq.' + server.owner_id +
    '&provider=eq.' + SELF_HOSTED_PROVIDER_ID + '&state=eq.awaiting_self_hosted' +
    '&order=created_at.asc&limit=5', { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Connector queue could not be verified.');
  return response(200, { jobs: rows.map(connectorPendingView) });
}

async function readConnectorJob(env, fetcher, server, requestId) {
  const job = await readJobWithBrief(env, fetcher, server.owner_id, requestId);
  return job && job.provider === SELF_HOSTED_PROVIDER_ID ? job : null;
}

async function connectorComplete(request, env, fetcher, requestId) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const server = await connectorServer(request, env, fetcher);
  if (!server) return response(401, { error: 'Connector token is not authorized.' });
  const job = await readConnectorJob(env, fetcher, server, requestId);
  if (!job) return response(404, { error: 'Self-hosted job not found.' });
  if (job.state === 'completed') return response(200, { job: conciergeJobView(job) });
  if (job.state !== 'awaiting_self_hosted')
    return response(409, {
      error: 'This self-hosted job is ' + job.state + ' and cannot accept a returned video.',
      job: conciergeJobView(job),
    });
  const { bytes, type } = await readConciergeVideoBody(request);
  let completed;
  try {
    completed = await storeVerifiedVideo(env, fetcher, { id: job.owner_id }, job, bytes, type,
      () => completeTrialContentForOwner(env, job.owner_id, {
        tracked: job.allowance_tracked === true, requestId: job.request_id, kind: 'video',
      }, fetcher),
      '&state=eq.awaiting_self_hosted');
  } catch (error) {
    const message = error instanceof Error ? String(error.message).slice(0, 240)
      : 'Your video was generated but could not be saved.';
    await patchConciergeJob(env, fetcher, job, { error: message }).catch(() => null);
    throw error;
  }
  if (!completed) {
    const current = await readConnectorJob(env, fetcher, server, requestId);
    return response(200, { job: conciergeJobView(current ?? job) });
  }
  return response(200, { job: conciergeJobView({ ...job, ...completed }) });
}

async function connectorFail(request, env, fetcher, requestId) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const server = await connectorServer(request, env, fetcher);
  if (!server) return response(401, { error: 'Connector token is not authorized.' });
  const job = await readConnectorJob(env, fetcher, server, requestId);
  if (!job) return response(404, { error: 'Self-hosted job not found.' });
  if (job.state === 'completed' || job.state === 'failed')
    return response(200, { job: conciergeJobView(job) });
  if (job.state !== 'awaiting_self_hosted')
    return response(409, {
      error: 'This self-hosted job is ' + job.state + ' and cannot be failed.',
      job: conciergeJobView(job),
    });
  const body = await readJsonBody(request, 2000);
  const reason = typeof body?.reason === 'string'
    ? body.reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240) : '';
  const error = reason ||
    'Your server could not finish this video. This attempt does not count as a completed creation.';
  const failed = await patchConciergeJob(env, fetcher, job,
    { state: 'failed', error }, '&state=eq.awaiting_self_hosted');
  return response(200, { job: conciergeJobView(failed ?? { ...job, state: 'failed', error }) });
}

// Signed callback from a Custom API server. The signature is
// HMAC-SHA256 over the exact body with the per-job secret IFund sent in
// the dispatch payload; state guards make it single-use in effect.
async function selfHostedCallback(request, env, fetcher, requestId) {
  const gate = selfHostedGate(env);
  if (gate) return gate;
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 10000) return response(413, { error: 'Callback body too large.' });
  const raw = await boundedBytes(request,10000).then(bytes => new TextDecoder('utf-8',{fatal:true}).decode(bytes)).catch(() => '');
  if (!raw || raw.length > 10000) return response(400, { error: 'Callback body could not be read.' });
  const job = await readConciergeJob(env, fetcher, requestId);
  if (!job || job.provider !== SELF_HOSTED_PROVIDER_ID)
    return response(404, { error: 'Self-hosted job not found.' });
  const secret = await deriveCallbackSecret(env, job.owner_id, job.request_id);
  if (!await verifyCallback(secret, raw, request.headers.get('x-ifund-signature') || ''))
    return response(401, { error: 'Callback signature is not authorized.' });
  let body;
  try { body = JSON.parse(raw); } catch {
    return response(400, { error: 'Callback body is not valid JSON.' });
  }
  if (job.state === 'completed') return response(200, { job: conciergeJobView(job) });
  if (!['running','provider_pending'].includes(job.state))
    return response(409, {
      error: 'This self-hosted job is ' + job.state + ' and cannot accept a callback.',
      job: conciergeJobView(job),
    });
  const outcome = mapCustomJobState(body);
  if (outcome.status === 'failed' && body?.state !== 'failed' && body?.state !== 'error')
    return response(422, { error: outcome.error });
  if (outcome.status === 'failed') {
    const failed = await patchConciergeJob(env, fetcher, job,
      { state: 'failed', error: outcome.error },
      '&state=in.(running,provider_pending)');
    return response(200, { job: conciergeJobView(failed ?? await readConciergeJob(env, fetcher, requestId) ?? job) });
  }
  if (outcome.status !== 'completed')
    return response(200, { job: conciergeJobView(job) }); // progress ping
  const recorded = await patchConciergeJob(env, fetcher, job, {
    state: 'provider_completed', provider_video_url: outcome.videoUrl, error: null,
  }, '&state=in.(running,provider_pending)');
  if (!recorded) {
    const latest = await readConciergeJob(env, fetcher, requestId);
    return response(200, { job: conciergeJobView(latest ?? job) });
  }
  const current = recorded;
  // Save now so the video lands even if the member closed the tab; a
  // download/storage failure leaves provider_completed for Advance.
  try {
    const options = await selfHostedDownloadOptions(env, fetcher, job.owner_id, current);
    const { bytes, type } = await downloadProviderVideo(fetcher, current.provider_video_url, options);
    const completed = await storeVerifiedVideo(env, fetcher, { id: job.owner_id }, current, bytes, type,
      () => completeTrialContentForOwner(env, job.owner_id, {
        tracked: job.allowance_tracked === true, requestId: job.request_id, kind: 'video',
      }, fetcher),
      '&state=eq.provider_completed');
    return response(200, { job: conciergeJobView(completed ?? current) });
  } catch (error) {
    const message = error instanceof Error ? String(error.message).slice(0, 240)
      : 'Your video was generated but could not be saved yet.';
    await patchConciergeJob(env, fetcher, current, { error: message }).catch(() => null);
    return response(200, { job: conciergeJobView({ ...current, error: message }) });
  }
}

// --- Concierge pickup API -------------------------------------------------
// Authenticated by the CONCIERGE_PICKUP_SECRET Worker secret in the
// x-concierge-secret header — never by a member JWT, because the caller
// is the external concierge agent, not the member. An unset secret fails
// closed (503); a missing or wrong one is a 401. The secret is compared
// in constant time over its full length.

function conciergeAuth(request, env) {
  const secret = conciergeSecret(env);
  if (secret.length < 16) return 'unconfigured';
  const presented = request.headers.get('x-concierge-secret') || '';
  if (presented.length !== secret.length) return 'denied';
  let diff = 0;
  for (let i = 0; i < secret.length; i++)
    diff |= presented.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0 ? 'ok' : 'denied';
}

function conciergeGate(request, env) {
  const auth = conciergeAuth(request, env);
  if (auth === 'unconfigured')
    return response(503, { error: 'Concierge pickup is not configured.' });
  if (auth !== 'ok')
    return response(401, { error: 'Concierge pickup is not authorized.' });
  return null;
}

async function readConciergeJob(env, fetcher, requestId) {
  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + CONCIERGE_JOB_SELECT + '&request_id=eq.' + requestId +
    '&limit=2', { admin: true });
  if (!Array.isArray(rows) || rows.length > 1)
    fail(503, 'Video generation job could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

async function patchConciergeJob(env, fetcher, job, fields, filter = '') {
  const rows = await supabase(env, fetcher,
    JOBS + '?owner_id=eq.' + job.owner_id + '&request_id=eq.' + job.request_id +
    filter + '&select=' + CONCIERGE_JOB_SELECT,
    { method: 'PATCH', admin: true, prefer: 'return=representation',
      body: { ...fields, updated_at: new Date().toISOString() } });
  if (!Array.isArray(rows) || rows.length > 1)
    fail(503, 'Video generation job update could not be verified.');
  return rows.length === 1 ? rows[0] : null;
}

function conciergeJobView(job) {
  return {
    request_id: job.request_id, state: job.state,
    campaign_id: job.campaign_id ?? null, media_id: job.media_id ?? null,
    error: job.error ?? null, created_at: job.created_at, updated_at: job.updated_at,
    claimed_at: job.claimed_at ?? null,
    attempts: Number.isInteger(job.attempts) ? job.attempts : 0,
  };
}

function conciergePendingView(job, now = Date.now()) {
  const base = '/api/ai/videos/concierge/jobs/' + job.request_id + '/frames';
  const created = Date.parse(job.created_at || '');
  const claimed = Date.parse(job.claimed_at || '');
  return {
    request_id: job.request_id, campaign_id: job.campaign_id ?? null,
    brief: job.brief ?? null, prompt: job.prompt, mode: job.mode ?? 'text',
    image_url: job.image_url ?? null, resolution: job.resolution,
    start_frame: frameForPayload(job.start_frame, base + '/start'),
    end_frame: frameForPayload(job.end_frame, base + '/end'),
    scenes: scenesForPayload(job.scenes, (index) => base + '/scene-' + (index + 1)),
    ratio: job.ratio, duration_seconds: job.duration_seconds,
    created_at: job.created_at,
    // Automated-operator lease state, so a runner can pick the oldest
    // unclaimed job and never double-render one another runner holds.
    claimed_at: job.claimed_at ?? null,
    claim_expires_at: Number.isFinite(claimed)
      ? new Date(claimed + CONCIERGE_CLAIM_LEASE_MS).toISOString() : null,
    attempts: Number.isInteger(job.attempts) ? job.attempts : 0,
    age_seconds: Number.isFinite(created)
      ? Math.max(0, Math.floor((now - created) / 1000)) : null,
  };
}

// Serve one library frame still's bytes to the renderer that owns the
// job. Auth is per route and never a member JWT: the concierge shared
// secret, the member's connector token or per-job frame secret (custom
// API), or the per-job signed URL a platform/BYOK provider fetches.
// External-link frames have no bytes here — the renderer fetches the
// link named in the brief/payload itself.
async function serveJobFrame(request, env, fetcher, requestId, slot, authKind) {
  let job;
  if (authKind === 'concierge') {
    const gate = conciergeGate(request, env);
    if (gate) return gate;
    job = await readConciergeJob(env, fetcher, requestId);
    if (!job || job.provider !== CONCIERGE_PROVIDER_ID || job.state !== 'awaiting_concierge')
      return response(404, { error: 'Video generation job not found.' });
  } else if (authKind === 'self-hosted') {
    const gate = selfHostedGate(env);
    if (gate) return gate;
    const server = await connectorServer(request, env, fetcher);
    if (server) {
      job = await readConnectorJob(env, fetcher, server, requestId);
      if (!job || job.state !== 'awaiting_self_hosted')
        return response(404, { error: 'Video generation job not found.' });
    } else {
      const presented = request.headers.get('x-ifund-frame-secret') || '';
      if (!presented) return response(401, { error: 'Frame download is not authorized.' });
      job = await readConciergeJob(env, fetcher, requestId);
      if (!job || job.provider !== SELF_HOSTED_PROVIDER_ID ||
          !['running','provider_pending'].includes(job.state))
        return response(404, { error: 'Video generation job not found.' });
      const expected = await deriveCallbackSecret(env, job.owner_id, job.request_id);
      let diff = presented.length === expected.length ? 0 : 1;
      for (let i = 0; i < expected.length; i += 1)
        diff |= expected.charCodeAt(i) ^ (presented.charCodeAt(i) || 0);
      if (diff !== 0) return response(401, { error: 'Frame download is not authorized.' });
    }
  } else {
    job = await readConciergeJob(env, fetcher, requestId);
    const sig = new URL(request.url).searchParams.get('sig') || '';
    if (!job || !['submitted', 'running', 'provider_pending'].includes(job.state) ||
        !await verifyFrameAccess(env, job.owner_id, job.request_id, slot, sig))
      return response(401, { error: 'Frame download is not authorized.' });
  }
  const frame = frameForSlot(job, slot);
  if (!frame) return response(404, { error: 'That frame is not part of this video.' });
  if (frame.source !== 'library')
    return response(404, { error: 'That frame is an external image link — fetch the link in the brief.' });
  const { bytes, type } = await frameBytes(env, fetcher, job, frame);
  return new Response(bytes, { status: 200, headers: {
    'content-type': type, 'content-length': String(bytes.length),
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'x-ifund-frame-provenance': frame.provenance || 'legacy-unknown',
  } });
}

async function conciergePending(request, env, fetcher) {
  const gate = conciergeGate(request, env);
  if (gate) return gate;
  const rows = await supabase(env, fetcher,
    JOBS + '?select=' + CONCIERGE_JOB_SELECT +
    '&provider=eq.' + CONCIERGE_PROVIDER_ID + '&state=eq.awaiting_concierge' +
    '&order=created_at.asc&limit=' + CONCIERGE_PENDING_LIMIT, { admin: true });
  if (!Array.isArray(rows)) fail(503, 'Concierge queue could not be verified.');
  // Not rows.map(conciergePendingView): map would pass the index as `now`.
  return response(200, { jobs: rows.map((job) => conciergePendingView(job)) });
}

// Claim/release bodies are optional JSON ({force, note}); a bare POST
// with no JSON body means the defaults.
async function readOptionalJsonBody(request) {
  const mime = request.headers.get('content-type') || '';
  if (!/^application\/json(?:\s*;|\s*$)/i.test(mime)) return {};
  if (request.headers.get('content-length') === '0') return {};
  const body = await readJsonBody(request, 2000);
  return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
}

function operatorNote(body) {
  return typeof body?.note === 'string'
    ? body.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) : '';
}

// Lease one queued job to the automated operator. Only awaiting_concierge
// jobs claim; a live lease (claimed within 45 minutes) refuses with 409
// unless force is set (an operator who knows the previous runner is
// gone). Each successful claim counts one attempt; the claim that would
// exceed CONCIERGE_MAX_ATTEMPTS fails the job honestly instead — the
// member is told, the allowance is never completed, and the job never
// waits forever. The conditional PATCH (state + lease + attempts) makes
// concurrent claims single-winner.
async function conciergeClaim(request, env, fetcher, requestId) {
  const gate = conciergeGate(request, env);
  if (gate) return gate;
  const body = await readOptionalJsonBody(request);
  const force = body.force === true;
  const job = await readConciergeJob(env, fetcher, requestId);
  if (!job || job.provider !== CONCIERGE_PROVIDER_ID)
    return response(404, { error: 'Concierge job not found.' });
  if (job.state !== 'awaiting_concierge')
    return response(409, {
      error: 'This concierge job is ' + job.state + ' and cannot be claimed.',
      job: conciergeJobView(job),
    });
  const now = Date.now();
  const claimed = Date.parse(job.claimed_at || '');
  if (!force && Number.isFinite(claimed) && now - claimed < CONCIERGE_CLAIM_LEASE_MS)
    return response(409, {
      error: 'This concierge job is already claimed by the automated operator.',
      claimed_at: job.claimed_at,
      claim_expires_at: new Date(claimed + CONCIERGE_CLAIM_LEASE_MS).toISOString(),
      job: conciergePendingView(job, now),
    });
  const attempts = Number.isInteger(job.attempts) ? job.attempts : 0;
  if (attempts + 1 > CONCIERGE_MAX_ATTEMPTS) {
    const failed = await patchConciergeJob(env, fetcher, job, {
      state: 'failed', claimed_at: null, error: CONCIERGE_EXHAUSTED_MESSAGE,
      operator_note: operatorNote(body) ||
        'Attempts exhausted (' + attempts + ' claims) without a finished video.',
    }, '&state=eq.awaiting_concierge');
    const current = failed ?? await readConciergeJob(env, fetcher, requestId) ?? job;
    return response(200, { job: conciergeJobView(current), exhausted: true });
  }
  const cutoff = new Date(now - CONCIERGE_CLAIM_LEASE_MS).toISOString();
  const leaseFilter = force ? ''
    : '&or=(claimed_at.is.null,claimed_at.lt.' + encodeURIComponent(cutoff) + ')';
  const note = operatorNote(body);
  const claimedJob = await patchConciergeJob(env, fetcher, job, {
    claimed_at: new Date(now).toISOString(), attempts: attempts + 1,
    ...(note ? { operator_note: note } : {}),
  }, '&state=eq.awaiting_concierge&attempts=eq.' + attempts + leaseFilter);
  if (!claimedJob) {
    // Another runner won the conditional update — report its lease.
    const current = await readConciergeJob(env, fetcher, requestId);
    return response(409, {
      error: 'This concierge job is already claimed by the automated operator.',
      claimed_at: current?.claimed_at ?? null,
      job: current ? conciergePendingView(current) : conciergePendingView(job),
    });
  }
  return response(200, { job: conciergePendingView(claimedJob) });
}

// Give a lease back without failing the job: the render attempt did not
// finish, so the next operator run retries promptly instead of waiting
// out the lease. The attempt already counted at claim time.
async function conciergeRelease(request, env, fetcher, requestId) {
  const gate = conciergeGate(request, env);
  if (gate) return gate;
  const body = await readOptionalJsonBody(request);
  const job = await readConciergeJob(env, fetcher, requestId);
  if (!job || job.provider !== CONCIERGE_PROVIDER_ID)
    return response(404, { error: 'Concierge job not found.' });
  if (job.state !== 'awaiting_concierge')
    return response(409, {
      error: 'This concierge job is ' + job.state + ' and cannot be released.',
      job: conciergeJobView(job),
    });
  const note = operatorNote(body);
  const released = await patchConciergeJob(env, fetcher, job, {
    claimed_at: null,
    ...(note ? { operator_note: note } : {}),
  }, '&state=eq.awaiting_concierge');
  return response(200, {
    job: conciergePendingView(released ?? { ...job, claimed_at: null }),
  });
}

async function readConciergeVideoBody(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_VIDEO_BYTES)
    fail(413, 'The generated video is larger than the 40 MB private library limit, so it cannot be saved.');
  let bytes;
  try {
    bytes = await boundedBytes(request,MAX_VIDEO_BYTES);
  } catch (error) {
    if (error?.status === 413) fail(413, 'The generated video is larger than the 40 MB private library limit, so it cannot be saved.');
    fail(400, 'The generated video bytes could not be read.');
  }
  if (!bytes.length) fail(400, 'The generated video bytes could not be read.');
  const headerType = String(request.headers.get('content-type') || '')
    .split(';')[0].trim().toLowerCase();
  return { bytes, type: verifyVideoBytes(bytes, headerType) };
}

async function conciergeComplete(request, env, fetcher, requestId) {
  const gate = conciergeGate(request, env);
  if (gate) return gate;
  if (!videoCommonReady(env))
    return response(503, { error: 'AI video generation is not currently available.' });
  const job = await readConciergeJob(env, fetcher, requestId);
  if (!job || job.provider !== CONCIERGE_PROVIDER_ID)
    return response(404, { error: 'Concierge job not found.' });
  // Idempotent return: a repeated completion for a finished job reports
  // the recorded result — nothing is stored or completed a second time.
  if (job.state === 'completed')
    return response(200, { job: conciergeJobView(job) });
  if (job.state !== 'awaiting_concierge')
    return response(409, {
      error: 'This concierge job is ' + job.state + ' and cannot accept a returned video.',
      job: conciergeJobView(job),
    });
  const { bytes, type } = await readConciergeVideoBody(request);
  const actor = { id: job.owner_id };
  let completed;
  try {
    completed = await storeVerifiedVideo(env, fetcher, actor, job, bytes, type,
      () => completeTrialContentForOwner(env, job.owner_id, {
        tracked: job.allowance_tracked === true, requestId: job.request_id, kind: 'video',
      }, fetcher),
      '&state=eq.awaiting_concierge');
  } catch (error) {
    // Storage failed: the job stays pickup-ready so the agent can return
    // the video again; the reason is recorded on the job, and no
    // allowance was completed.
    const message = error instanceof Error ? String(error.message).slice(0, 240)
      : 'Your video was generated but could not be saved.';
    await patchConciergeJob(env, fetcher, job, { error: message }).catch(() => null);
    throw error;
  }
  if (!completed) {
    // The completion transition is state-guarded; if it matched no row
    // the job changed under us — report the recorded state, not a guess.
    const current = await readConciergeJob(env, fetcher, requestId);
    return response(200, { job: conciergeJobView(current ?? job) });
  }
  return response(200, { job: conciergeJobView({ ...job, ...completed }) });
}

async function conciergeFail(request, env, fetcher, requestId) {
  const gate = conciergeGate(request, env);
  if (gate) return gate;
  const job = await readConciergeJob(env, fetcher, requestId);
  if (!job || job.provider !== CONCIERGE_PROVIDER_ID)
    return response(404, { error: 'Concierge job not found.' });
  if (job.state === 'completed' || job.state === 'failed')
    return response(200, { job: conciergeJobView(job) });
  if (job.state !== 'awaiting_concierge')
    return response(409, {
      error: 'This concierge job is ' + job.state + ' and cannot be failed.',
      job: conciergeJobView(job),
    });
  const body = await readJsonBody(request, 2000);
  const reason = typeof body?.reason === 'string'
    ? body.reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240) : '';
  const error = reason ||
    'The concierge could not finish this generation. This attempt does not count as a completed creation.';
  // Existing failure semantics: the allowance is never completed for a
  // failed generation; the reservation lapses under the usual rules.
  // Terminal: the operator lease clears with the job; an operator note
  // (never member-visible) may ride along for the runbook trail.
  const note = operatorNote(body);
  const failed = await patchConciergeJob(env, fetcher, job,
    { state: 'failed', error, claimed_at: null,
      ...(note ? { operator_note: note } : {}) },
    '&state=eq.awaiting_concierge');
  return response(200, {
    job: conciergeJobView(failed ?? { ...job, state: 'failed', error }),
  });
}

export async function routeVideoGeneration(request, env, fetcher = fetch) {
  const path = new URL(request.url).pathname;
  try {
    if (path === '/api/ai/videos/status') {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      const providerId = videoProviderId(env);
      const body = {
        videoGeneration: videoAIReady(env) ? 'enabled' : 'not_configured',
        provider: providerId,
        model: providerModel(env, providerId, 'text'),
        imageModel: providerModel(env, providerId, 'image'),
        // The member's own server is a per-user choice alongside the
        // platform provider; it can be available even when the platform
        // provider is not configured.
        self_hosted_available: selfHostedVideoReady(env),
        self_hosted_model: SELF_HOSTED_DEFAULT_MODEL,
      };
      // Pilot visibility: while the Model Studio pilot runs, the status
      // reports the free-quota burn per active model so the remaining
      // capacity is visible before it runs out.
      // Concierge queue visibility: while the concierge is the active
      // provider, the status reports how many videos are waiting for
      // pickup, so the Studio can show an honest queue position instead
      // of a silent wait.
      if (body.videoGeneration === 'enabled' && providerId === CONCIERGE_PROVIDER_ID) {
        const stats = await conciergeQueueStats(env, fetcher);
        body.concierge_queue = {
          pending: stats.pending,
          limit: CONCIERGE_PENDING_LIMIT,
          // Automated-operator visibility: how many queued videos are
          // being prepared right now, and how long the oldest has waited.
          claimed: stats.claimed,
          oldest_pending_age_seconds: stats.oldest_pending_age_seconds,
        };
      }
      if (body.videoGeneration === 'enabled' && providerId === MODEL_STUDIO_PROVIDER_ID &&
          env.IFUND_VIDEO_ALLOW_PAID_MODELS !== 'enabled') {
        const models = [...new Set([body.model, body.imageModel])];
        body.pilot = [];
        for (const model of models) {
          const quota = FREE_QUOTA_SECONDS[model];
          if (quota === undefined) continue;
          const used = await pilotUsedSeconds(env, fetcher, model);
          body.pilot.push({
            model, quota_seconds: quota, used_seconds: used,
            remaining_seconds: Math.max(0, quota - used),
          });
        }
        body.pilot_expires_at = pilotExpiresAt(env);
      }
      return response(200, body);
    }
    if (path === '/api/ai/videos/generate') {
      if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
      return await submitJob(request, env, fetcher);
    }
    if (path === '/api/ai/videos/self-hosted/server') {
      if (request.method === 'GET') return await getSelfHostedServer(request, env, fetcher);
      if (request.method === 'PUT') return await putSelfHostedServer(request, env, fetcher);
      if (request.method === 'DELETE') return await deleteSelfHostedServer(request, env, fetcher);
      return response(405, { error: 'Method not allowed.' });
    }
    if (path === '/api/ai/videos/self-hosted/server/test') {
      if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
      return await testSelfHostedServer(request, env, fetcher);
    }
    if (path === '/api/ai/videos/self-hosted/pending') {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      return await connectorPending(request, env, fetcher);
    }
    const selfHostedFrameMatch = /^\/api\/ai\/videos\/self-hosted\/jobs\/([0-9a-f-]{36})\/frames\/(start|end|scene-\d{1,2})$/i.exec(path);
    if (selfHostedFrameMatch && UUID.test(selfHostedFrameMatch[1])) {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      return await serveJobFrame(request, env, fetcher,
        selfHostedFrameMatch[1].toLowerCase(), selfHostedFrameMatch[2].toLowerCase(), 'self-hosted');
    }
    const selfHostedMatch = /^\/api\/ai\/videos\/self-hosted\/jobs\/([0-9a-f-]{36})\/(complete|fail|callback)$/i.exec(path);
    if (selfHostedMatch && UUID.test(selfHostedMatch[1])) {
      if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
      const requestId = selfHostedMatch[1].toLowerCase();
      if (selfHostedMatch[2] === 'complete') return await connectorComplete(request, env, fetcher, requestId);
      if (selfHostedMatch[2] === 'fail') return await connectorFail(request, env, fetcher, requestId);
      return await selfHostedCallback(request, env, fetcher, requestId);
    }
    if (path === '/api/ai/videos/concierge/pending') {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      return await conciergePending(request, env, fetcher);
    }
    const conciergeFrameMatch = /^\/api\/ai\/videos\/concierge\/jobs\/([0-9a-f-]{36})\/frames\/(start|end|scene-\d{1,2})$/i.exec(path);
    if (conciergeFrameMatch && UUID.test(conciergeFrameMatch[1])) {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      return await serveJobFrame(request, env, fetcher,
        conciergeFrameMatch[1].toLowerCase(), conciergeFrameMatch[2].toLowerCase(), 'concierge');
    }
    const conciergeMatch = /^\/api\/ai\/videos\/concierge\/jobs\/([0-9a-f-]{36})\/(claim|release|complete|fail)$/i.exec(path);
    if (conciergeMatch && UUID.test(conciergeMatch[1])) {
      if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
      const requestId = conciergeMatch[1].toLowerCase();
      if (conciergeMatch[2] === 'claim')
        return await conciergeClaim(request, env, fetcher, requestId);
      if (conciergeMatch[2] === 'release')
        return await conciergeRelease(request, env, fetcher, requestId);
      return conciergeMatch[2] === 'complete'
        ? await conciergeComplete(request, env, fetcher, requestId)
        : await conciergeFail(request, env, fetcher, requestId);
    }
    const jobFrameMatch = /^\/api\/ai\/videos\/jobs\/([0-9a-f-]{36})\/frames\/(start|end|scene-\d{1,2})$/i.exec(path);
    if (jobFrameMatch && UUID.test(jobFrameMatch[1])) {
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      return await serveJobFrame(request, env, fetcher,
        jobFrameMatch[1].toLowerCase(), jobFrameMatch[2].toLowerCase(), 'signed');
    }
    const jobMatch = /^\/api\/ai\/videos\/jobs\/([0-9a-f-]{36})(\/(advance|cancel))?$/i.exec(path);
    if (jobMatch && UUID.test(jobMatch[1])) {
      const requestId = jobMatch[1].toLowerCase();
      if (jobMatch[2]) {
        if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
        return jobMatch[3] === 'cancel'
          ? await cancelJob(request, env, fetcher, requestId)
          : await advanceJob(request, env, fetcher, requestId);
      }
      if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
      if (!videoAIReady(env) && !selfHostedVideoReady(env))
        return response(503, { error: 'AI video generation is not currently available.' });
      const actor = await member(request, env, fetcher);
      const job = await readJob(env, fetcher, actor, requestId);
      if (!job) return response(404, { error: 'Video generation job not found.' });
      // A queued concierge job reports its place in line, so the wait is
      // honest and visible instead of silent. A queue-read failure omits
      // the position rather than failing the member's poll.
      let queue = null;
      if (job.state === 'awaiting_concierge') {
        try {
          const stats = await conciergeQueueStats(env, fetcher);
          const index = stats.rows.findIndex((row) => row.request_id === requestId);
          if (index >= 0) queue = { position: index + 1, pending: stats.pending };
        } catch { queue = null; }
      }
      return response(200, { job: publicJob(job, queue) });
    }
    return response(404, { error: 'Not found.' });
  } catch (error) {
    if (error instanceof BodyError) return response(error.status, { error: error.message });
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 503
      ? error.status : 503;
    return response(status, {
      error: status === 503 && !error?.status
        ? 'Video generation service is temporarily unavailable.'
        : String(error.message).slice(0, 240),
    });
  }
}
