// Self-hosted video generation (member's own server) — pure validation,
// payload, state-mapping and callback-signing helpers for
// worker/videoGeneration.js. No storage or routing lives here.
//
// A member connects one of:
//   - 'comfyui'   IFund calls the member's public https ComfyUI directly
//                 (POST /prompt, GET /history/:id, GET /view).
//   - 'custom'    IFund calls the member's public https API directly
//                 (POST /jobs, GET /jobs/:id, optional signed callback).
//   - 'connector' The IFund Connector script on the member's machine polls
//                 IFund for jobs, so nothing inbound is exposed and no
//                 public URL or port forwarding is needed.
//
// Security contract: every URL IFund itself fetches must be public https.
// Private, loopback, link-local, CGNAT, documentation and other reserved
// ranges, cloud-metadata hostnames, credential-bearing URLs and redirects
// to any of those are refused before any fetch. Hostnames are not resolved
// here (Workers cannot pin DNS); the literal/hostname checks plus
// redirect re-validation are the guard, and the platform fetch cannot
// reach private address space. Result URLs a server reports are held to
// the same rule before IFund downloads them.

export const SELF_HOSTED_PROVIDER_ID = 'self-hosted';
export const SELF_HOSTED_SERVER_TYPES = Object.freeze(['comfyui', 'connector', 'custom']);
// Desktop/server bundle model (verified 2026-12-20): Wan2.2-TI2V-5B does
// text-to-video and image-to-video, Apache 2.0 including commercial use,
// fits 8GB VRAM with ComfyUI offloading (12GB realistic), no native audio.
export const SELF_HOSTED_DEFAULT_MODEL = 'Wan2.2-TI2V-5B';
export const COMFYUI_MODEL_FILES = Object.freeze({
  unet: 'wan2.2_ti2v_5B_fp16.safetensors',
  clip: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vae: 'wan2.2_vae.safetensors',
});
export const SELF_HOSTED_MAX_ACTIVE_JOBS = 2;

export class SelfHostedConfigError extends Error {
  constructor(message) { super(message); this.status = 422; }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost', 'metadata', 'metadata.google.internal', 'instance-data',
  'instance-data-compute', 'metadata.azure.internal',
]);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet'];

function ipv4Parts(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.some((part) => part > 255) ? 'invalid' : parts;
}

export function isBlockedIpv4(parts) {
  const [a, b, c] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 240 ||
    (a === 100 && b >= 64 && b <= 127) ||          // CGNAT 100.64/10
    (a === 169 && b === 254) ||                    // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||           // private 172.16/12
    (a === 192 && b === 0 && c === 0) ||           // 192.0.0/24
    (a === 192 && b === 0 && c === 2) ||           // TEST-NET-1
    (a === 192 && b === 88 && c === 99) ||         // 6to4 relay (deprecated)
    (a === 192 && b === 168) ||                    // private 192.168/16
    (a === 198 && (b === 18 || b === 19)) ||       // benchmarking 198.18/15
    (a === 198 && b === 51 && c === 100) ||        // TEST-NET-2
    (a === 203 && b === 0 && c === 113);           // TEST-NET-3
}

export function isBlockedIpv6(hostname) {
  // WHATWG URL keeps IPv6 literals bracketed in .hostname? No — it strips
  // the brackets, e.g. "::1" or "::ffff:7f00:1" (mapped forms normalize
  // to hex groups). Handle both spellings.
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  if (host === '::' || host === '::1') return true;
  const first = host.split(':')[0];
  const firstValue = first === '' ? 0 : parseInt(first, 16);
  if (Number.isNaN(firstValue)) return true;
  if ((firstValue & 0xffc0) === 0xfe80) return true;  // fe80::/10 link-local
  if ((firstValue & 0xfe00) === 0xfc00) return true;  // fc00::/7 unique-local
  if ((firstValue & 0xff00) === 0xff00) return true;  // ff00::/8 multicast
  if (host.startsWith('2001:db8:') || host === '2001:db8::') return true; // documentation
  if (host.startsWith('64:ff9b:')) return true;       // NAT64 translation
  // IPv4-mapped / compatible forms: ::ffff:a.b.c.d or ::ffff:xxxx:xxxx
  const mapped = /^::ffff:(.+)$/.exec(host);
  if (mapped) {
    const dotted = ipv4Parts(mapped[1]);
    if (Array.isArray(dotted)) return isBlockedIpv4(dotted);
    const groups = mapped[1].split(':');
    if (groups.length === 2) {
      const hi = parseInt(groups[0], 16), lo = parseInt(groups[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo))
        return isBlockedIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
    }
    return true;
  }
  return false;
}

export function isBlockedHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  const v4 = ipv4Parts(host);
  if (v4 === 'invalid') return true;
  if (Array.isArray(v4)) return isBlockedIpv4(v4);
  if (host.includes(':')) return isBlockedIpv6(host);
  // A bare single-label hostname is not a public server address.
  if (!host.includes('.')) return true;
  return false;
}

/**
 * Validate a URL IFund will fetch server-side. Public https only, no
 * credentials, no fragment. Returns the normalized URL string with any
 * trailing slash removed from the path root form callers join against.
 */
export function validatePublicHttpsUrl(value, label = 'server address') {
  if (typeof value !== 'string' || value.length > 2048)
    throw new SelfHostedConfigError('Enter your ' + label + ' as a public https:// address.');
  let parsed;
  try { parsed = new URL(value.trim()); } catch {
    throw new SelfHostedConfigError('Enter your ' + label + ' as a public https:// address.');
  }
  if (parsed.protocol !== 'https:')
    throw new SelfHostedConfigError(
      'Your ' + label + ' must start with https:// so IFund can reach it safely. ' +
      'For a computer at home with no public https address, use the IFund Connector instead — it needs no port forwarding.');
  if (parsed.username || parsed.password)
    throw new SelfHostedConfigError('Do not put a username or password in the ' + label + '. Use the API key field instead.');
  if (parsed.hash)
    throw new SelfHostedConfigError('Remove the # part from your ' + label + '.');
  if (isBlockedHostname(parsed.hostname))
    throw new SelfHostedConfigError(
      'That ' + label + ' points at a private or local network, so IFund cannot call it directly. ' +
      'Use a public https address, or the IFund Connector for a computer at home.');
  return parsed.toString().replace(/\/$/, '');
}

/** A result URL reported by a member server, held to the same SSRF rule. */
export function validateResultUrl(value) {
  try {
    return validatePublicHttpsUrl(value, 'result address');
  } catch {
    return null;
  }
}

/**
 * Fetch with SSRF re-validation on every redirect hop. Redirects are
 * followed manually (max 3) only to public https targets; anything else
 * is an error the caller surfaces honestly. `fetcher` is injectable for
 * tests, matching the rest of the Worker.
 */
export async function safeFetch(fetcher, url, options = {}, maxRedirects = 3) {
  let current = validatePublicHttpsUrl(url, 'server address');
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetcher(current, { ...options, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers?.get?.('location');
    if (!location || hop === maxRedirects)
      throw new SelfHostedConfigError('Your server redirected the request somewhere IFund cannot follow safely.');
    // A redirect may drop the Authorization header cross-origin; never
    // forward the member's API key to a different host.
    const next = validatePublicHttpsUrl(new URL(location, current).toString(), 'server address');
    if (new URL(next).origin !== new URL(current).origin && options.headers) {
      const headers = { ...options.headers };
      for (const name of Object.keys(headers))
        if (name.toLowerCase() === 'authorization') delete headers[name];
      options = { ...options, headers };
    }
    if (response.status === 303 && options.method && options.method !== 'GET')
      options = { ...options, method: 'GET', body: undefined };
    current = next;
  }
  throw new SelfHostedConfigError('Your server redirected the request too many times.');
}

const cleanText = (value, max) => typeof value === 'string'
  ? value.trim().slice(0, max) : '';

/**
 * Validate a member's server setup. Returns the normalized config; the
 * API key is returned separately so callers encrypt it immediately and
 * never echo it back. `apiKey: undefined` means "keep the saved key";
 * `clearApiKey: true` removes it.
 */
export function validateServerConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !['type', 'base_url', 'api_key', 'clear_api_key', 'model', 'workflow'].includes(key)))
    throw new SelfHostedConfigError('Choose a server type and enter its address.');
  const type = input.type;
  if (!SELF_HOSTED_SERVER_TYPES.includes(type))
    throw new SelfHostedConfigError('Choose ComfyUI, IFund Connector, or Custom API.');
  let baseUrl = null;
  const rawUrl = typeof input.base_url === 'string' ? input.base_url.trim() : '';
  if (type === 'connector') {
    // The connector polls IFund; IFund never calls this address. It is
    // kept only as a label of where the connector renders (often a local
    // ComfyUI), so a local address is fine here and is never fetched.
    if (rawUrl) {
      let parsed;
      try { parsed = new URL(rawUrl); } catch {
        throw new SelfHostedConfigError('That connector address does not look like a web address.');
      }
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
        throw new SelfHostedConfigError('That connector address does not look like a web address.');
      baseUrl = parsed.toString().replace(/\/$/, '');
    }
  } else {
    if (!rawUrl)
      throw new SelfHostedConfigError('Enter your server address as a public https:// address.');
    baseUrl = validatePublicHttpsUrl(rawUrl);
  }
  let apiKey;
  if (input.clear_api_key === true) apiKey = null;
  else if (input.api_key !== undefined && input.api_key !== null && input.api_key !== '') {
    if (typeof input.api_key !== 'string' || input.api_key.length > 512 ||
        /[\u0000-\u001f\u007f]/.test(input.api_key))
      throw new SelfHostedConfigError('That API key does not look right. Paste it again, or leave it blank.');
    apiKey = input.api_key.trim();
  }
  const model = cleanText(input.model, 120) || SELF_HOSTED_DEFAULT_MODEL;
  if (/[\u0000-\u001f\u007f]/.test(model))
    throw new SelfHostedConfigError('That model name does not look right.');
  // undefined keeps the saved workflow; null/'' clears it.
  let workflow = input.workflow === undefined ? undefined : null;
  if (input.workflow !== undefined && input.workflow !== null && input.workflow !== '') {
    let parsedWorkflow = input.workflow;
    if (typeof parsedWorkflow === 'string') {
      if (parsedWorkflow.length > 60000)
        throw new SelfHostedConfigError('That ComfyUI workflow is too large.');
      try { parsedWorkflow = JSON.parse(parsedWorkflow); } catch {
        throw new SelfHostedConfigError('That ComfyUI workflow is not valid JSON.');
      }
    }
    if (!parsedWorkflow || typeof parsedWorkflow !== 'object' || Array.isArray(parsedWorkflow) ||
        JSON.stringify(parsedWorkflow).length > 60000)
      throw new SelfHostedConfigError('That ComfyUI workflow is not valid JSON.');
    workflow = parsedWorkflow;
  }
  return { type, baseUrl, apiKey, model, workflow };
}

// Frame size for a resolution + ratio pair, kept to multiples of 16 as
// video models expect. 480P/720P/1080P name the short side for portrait
// and square, the long-side class for wide — matching how members pick.
export function frameSize(resolution, ratio) {
  const short = { '480P': 480, '720P': 720, '1080P': 1080 }[resolution] || 480;
  const round16 = (value) => Math.max(256, Math.round(value / 16) * 16);
  switch (ratio) {
    case '9:16': return { width: round16(short), height: round16(short * 16 / 9) };
    case '1:1': return { width: round16(short), height: round16(short) };
    case '4:3': return { width: round16(short * 4 / 3), height: round16(short) };
    case '3:4': return { width: round16(short), height: round16(short * 4 / 3) };
    case '16:9':
    default: return { width: round16(short * 16 / 9), height: round16(short) };
  }
}

export const SELF_HOSTED_FPS = 24; // Wan2.2-TI2V-5B native frame rate.
export const SELF_HOSTED_NEGATIVE_PROMPT =
  'blurry, distorted, watermark, text, letters, logo, low quality, deformed hands';

/**
 * The pinned ComfyUI workflow for the bundle model (Wan2.2-TI2V-5B via
 * ComfyUI's native Wan nodes, per the official ComfyUI Wan 2.2 tutorial).
 * A member-supplied workflow replaces it wholesale; the placeholders
 * __IFUND_PROMPT__, __IFUND_NEGATIVE_PROMPT__, __IFUND_WIDTH__,
 * __IFUND_HEIGHT__, __IFUND_LENGTH__, __IFUND_FPS__ and __IFUND_SEED__
 * are substituted wherever they appear as string values (numeric
 * placeholders become numbers when the whole value is the placeholder).
 */
export function buildComfyUiWorkflow({ prompt, negativePrompt = SELF_HOSTED_NEGATIVE_PROMPT,
  width, height, durationSeconds, seed = 0, imageName = null, endImageName = null,
  workflow = null }) {
  const length = Math.max(9, Math.round(durationSeconds * SELF_HOSTED_FPS) + 1);
  if (workflow) {
    const values = {
      __IFUND_PROMPT__: prompt, __IFUND_NEGATIVE_PROMPT__: negativePrompt,
      __IFUND_WIDTH__: width, __IFUND_HEIGHT__: height,
      __IFUND_LENGTH__: length, __IFUND_FPS__: SELF_HOSTED_FPS, __IFUND_SEED__: seed,
      // Unified image+video: a member workflow may wire the uploaded
      // start/end stills itself (the pinned Wan2.2-TI2V-5B workflow
      // below takes a start image only; the end still is uploaded to
      // ComfyUI either way and named here).
      __IFUND_START_IMAGE__: imageName || '',
      __IFUND_END_IMAGE__: endImageName || '',
    };
    const substitute = (node) => {
      if (typeof node === 'string') {
        if (node in values) return values[node];
        return node.replace(/__IFUND_[A-Z_]+__/g, (token) =>
          token in values ? String(values[token]) : token);
      }
      if (Array.isArray(node)) return node.map(substitute);
      if (node && typeof node === 'object')
        return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, substitute(v)]));
      return node;
    };
    return substitute(structuredClone(workflow));
  }
  const latentInputs = {
    width, height, length, batch_size: 1,
    vae: ['3', 0],
    ...(imageName ? { start_image: ['10', 0] } : {}),
  };
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: COMFYUI_MODEL_FILES.unet, weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: COMFYUI_MODEL_FILES.clip, type: 'wan' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: COMFYUI_MODEL_FILES.vae } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: negativePrompt, clip: ['2', 0] } },
    '6': { class_type: 'Wan22ImageToVideoLatent', inputs: latentInputs },
    '7': { class_type: 'KSampler', inputs: {
      seed, steps: 20, cfg: 5.0, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1.0,
      model: ['1', 0], positive: ['4', 0], negative: ['5', 0], latent_image: ['6', 0],
    } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 0] } },
    '9': { class_type: 'SaveVideo', inputs: {
      video: ['11', 0], filename_prefix: 'ifund-self-hosted', format: 'mp4', codec: 'h264',
    } },
    '11': { class_type: 'CreateVideo', inputs: { images: ['8', 0], fps: SELF_HOSTED_FPS } },
    ...(imageName ? { '10': { class_type: 'LoadImage', inputs: { image: imageName } } } : {}),
  };
}

export function buildComfyUiPayload(input) {
  return {
    prompt: buildComfyUiWorkflow(input),
    client_id: 'ifund-self-hosted-' + input.jobId,
  };
}

/** The Custom API / Connector job contract (POST /jobs body). */
export function buildCustomJobPayload({ jobId, prompt, negativePrompt = SELF_HOSTED_NEGATIVE_PROMPT,
  width, height, durationSeconds, seed = 0, imageUrl = null, model = SELF_HOSTED_DEFAULT_MODEL,
  callbackUrl = null, callbackSecret = null,
  startFrame = null, endFrame = null, scenes = [] }) {
  const urls = [imageUrl, startFrame?.url, endFrame?.url,
    ...scenes.map((scene) => scene.frame?.url)]
    .filter((url, index, all) => url && all.indexOf(url) === index);
  return {
    job_id: jobId,
    prompt,
    negative_prompt: negativePrompt,
    width, height,
    duration_seconds: durationSeconds,
    fps: SELF_HOSTED_FPS,
    seed,
    model,
    source_image_urls: urls,
    // Unified image+video: exact start/end stills and the storyboard,
    // each with honest provenance. A library still has no public URL —
    // fetch its bytes from download_path with the header
    // x-ifund-frame-secret set to callback_secret.
    start_frame: startFrame,
    end_frame: endFrame,
    scenes,
    ...(callbackUrl ? { callback_url: callbackUrl, callback_secret: callbackSecret } : {}),
  };
}

/** Map a Custom API job report to IFund's provider outcome shape. */
export function mapCustomJobState(data) {
  const state = typeof data?.state === 'string' ? data.state.toLowerCase() : '';
  if (state === 'done' || state === 'completed' || state === 'succeeded') {
    const resultUrl = validateResultUrl(data.result_url);
    if (!resultUrl)
      return { status: 'failed', error: 'Your server reported the video done but did not give a public https result address IFund can download.' };
    return { status: 'completed', videoUrl: resultUrl };
  }
  if (state === 'failed' || state === 'error' || state === 'canceled' || state === 'cancelled')
    return { status: 'failed', error: cleanText(data.error, 240) ||
      'Your server could not finish this video. This attempt does not count as a completed creation.' };
  if (state === 'queued' || state === 'rendering' || state === 'running' || state === 'pending')
    return { status: 'pending', progress: Number.isFinite(data.progress) ? data.progress : null };
  return { status: 'unknown' };
}

/**
 * Read a ComfyUI /history/:prompt_id body. Returns pending while the
 * prompt is absent or unfinished, failed on a reported execution error,
 * and completed with the output file reference IFund turns into a /view
 * download on the same server.
 */
export function mapComfyHistory(data, promptId) {
  const entry = data && typeof data === 'object' ? data[promptId] : null;
  if (!entry) return { status: 'pending', progress: null };
  const status = entry.status || {};
  if (status.status_str === 'error' || status.completed === false && Array.isArray(status.messages) &&
      status.messages.some((message) => Array.isArray(message) && message[0] === 'execution_error'))
    return { status: 'failed', error: 'Your ComfyUI server reported an error while rendering this video. Check its console, then try again.' };
  const outputs = entry.outputs && typeof entry.outputs === 'object' ? Object.values(entry.outputs) : [];
  for (const output of outputs) {
    const files = [...(output?.videos || []), ...(output?.gifs || []), ...(output?.images || [])];
    for (const file of files) {
      const filename = typeof file?.filename === 'string' ? file.filename : '';
      if (!/\.(mp4|webm)$/i.test(filename)) continue;
      return {
        status: 'completed',
        file: {
          filename,
          subfolder: typeof file.subfolder === 'string' ? file.subfolder : '',
          type: typeof file.type === 'string' ? file.type : 'output',
        },
      };
    }
  }
  if (status.completed === true)
    return { status: 'failed', error: 'Your ComfyUI server finished but produced no MP4 or WebM file IFund can save. Check the workflow output node, then try again.' };
  return { status: 'pending', progress: null };
}

export function comfyViewUrl(baseUrl, file) {
  const params = new URLSearchParams({
    filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output',
  });
  return baseUrl.replace(/\/$/, '') + '/view?' + params.toString();
}

// --- Callback signing -----------------------------------------------------
// Per-job secret derived from the platform encryption key material, so it
// is never stored: the Worker can re-derive it to verify a callback, and
// the member's server only ever sees its own job's secret. The signature
// is HMAC-SHA256 over the exact request body, hex encoded.

const encoder = new TextEncoder();

function base64ToBytes(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function selfHostedEncryptionReady(env) {
  try {
    return typeof env?.OAUTH_ENCRYPTION_KEY === 'string' &&
      base64ToBytes(env.OAUTH_ENCRYPTION_KEY).length === 32;
  } catch { return false; }
}

async function hmacKey(material) {
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

const toHex = (buffer) => [...new Uint8Array(buffer)]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('');

export async function deriveCallbackSecret(env, ownerId, requestId) {
  const key = await hmacKey(base64ToBytes(env.OAUTH_ENCRYPTION_KEY));
  const signature = await crypto.subtle.sign('HMAC', key,
    encoder.encode('ifund-self-hosted-callback:' + ownerId + ':' + requestId));
  return toHex(signature);
}

export async function signCallback(secret, body) {
  const key = await hmacKey(encoder.encode(secret));
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(body)));
}

export async function verifyCallback(secret, body, signature) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = await signCallback(secret, body);
  let diff = 0;
  const presented = signature.toLowerCase();
  for (let i = 0; i < expected.length; i += 1)
    diff |= expected.charCodeAt(i) ^ presented.charCodeAt(i);
  return diff === 0;
}

/** Connector tokens: shown once, stored only as a SHA-256 hash. */
export function generateConnectorToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return 'ifund_connector_' + [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hashConnectorToken(token) {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(String(token || ''))));
}
