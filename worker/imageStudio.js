import { issueImageReceipt } from "./mediaProvenance.js";
import { authenticatedUser, response } from './reads.js';
import { isVerifiedAdmin } from './adminAccess.js';
import { verifyOwnerAIConsent } from './aiConsent.js';
import { reserveTrialContent, completeTrialContent, releaseTrialContent } from './trialAiContent.js';
import { readJsonBody, BodyError } from './bodyLimit.js';
import { verifyImageLettering, MAX_IMAGE_GENERATIONS } from './imageTextCheck.js';
import { bounded } from './agents/workerMeta.js';

// Free generation agent (owner direction 2026-12-20): Cloudflare Workers AI
// is the only recurring $0, no-card image API with clean commercial rights
// (Apache 2.0 models, no watermark, fail-closed daily free allocation).
// FLUX.2 klein 4B is primary (newer, ~95 images/day of the shared pool vs
// ~57 for schnell); FLUX.1 schnell is the same-provider fallback for model
// errors. Gemini image models are NOT free via API (free-tier limit 0,
// verified 2026-12-20) and the keyless alternative's free output is
// watermarked with unclear commercial licence, so neither is a route here.
export const IMAGE_PROVIDER = 'cloudflare-workers-ai';
export const IMAGE_PROVIDER_LABEL = 'Cloudflare Workers AI (free)';
export const IMAGE_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
export const IMAGE_MODEL_LABEL = 'FLUX.2 klein 4B';
export const FALLBACK_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const FALLBACK_IMAGE_MODEL_LABEL = 'FLUX.1 schnell';
export const IMAGE_STYLES = Object.freeze({
  interstellar: 'atmospheric nebula light, deep-space details and luminous gradients',
  futuristic: 'clean optimistic science-fiction editorial illustration',
  cyberpunk: 'cinematic neon lighting and sharp graphic textures',
  comic: 'colorful graphic-novel ink contours and expressive illustration',
});
const CANONICAL_URL = 'https://ssibsfmtodgximseeqsv.supabase.co';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
// Appended when a render comes back with lettering: the retry must remove
// every trace of text-like marks, not merely try the same prompt again.
const CORRECTIVE_NO_LETTERING =
  ' IMPORTANT: the previous attempt contained letters or word-like marks. ' +
  'This attempt must contain absolutely no letters, words, numbers, signs, ' +
  'labels, typography or letter-like shapes anywhere; every surface that ' +
  'could hold text must be blank and smooth.';

export function imageAIReady(env) {
  return env?.IFUND_IMAGE_AI_ENABLED === 'enabled' &&
    typeof env?.AI?.run === 'function' &&
    env.SUPABASE_URL === CANONICAL_URL &&
    typeof env.SUPABASE_PUBLISHABLE_KEY === 'string' &&
    env.SUPABASE_PUBLISHABLE_KEY.length >= 10;
}

export async function consumeImageQuota(env, account, fetcher = fetch) {
  // Verified admin/super_admin accounts are unlimited: they skip the
  // shared daily image budget and the 10-second pacing in
  // ifund_ai_image_consume_free_quota entirely (no usage row is written).
  // Trial-pool exemption is handled separately by reserveTrialContent.
  // Everyone else keeps the exact metered path below.
  if (await isVerifiedAdmin(env, account?.jwt, fetcher)) return null;
  const quota = await fetcher(env.SUPABASE_URL + '/rest/v1/rpc/ifund_ai_image_consume_free_quota', {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + account.jwt,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(10000),
  });
  if (!quota.ok) return { status: 503, error: 'The verified artwork quota could not be checked.', code: 'quota_unavailable' };
  const allowed = await quota.json();
  if (allowed !== true)
    return { status: 429, code: 'image_quota_limited', retryAfter: 60, error: 'Image access requires an active verified trial or subscription, and shared provider capacity may be temporarily exhausted. Try again later or check your membership.' };
  return null;
}

export function validateImageRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['title', 'description', 'style'].includes(key)))
    throw new BodyError(422, 'Describe the fundraiser before generating an image.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (title.length < 4 || title.length > 150 ||
      description.length < 20 || description.length > 900 ||
      !Object.hasOwn(IMAGE_STYLES, input.style) ||
      /[\u0000-\u001f\u007f]/.test(title + description))
    throw new BodyError(422, 'Provide a valid campaign title, description and illustration style.');
  // The campaign title is validated but deliberately NOT handed to the
  // model: the image model renders prompt words as signage, and the title
  // is the shortest, most sign-like text in the request — the test
  // fixtures' "HEPL A FAMLY" is the title "Help a family recover"
  // rendered back misspelled. The description alone carries the subject,
  // and it is framed as visual subject matter the model must never render
  // as text. Text-bearing objects are excluded from the composition
  // entirely (a "blank sign" still invites garbled pseudo-letters).
  const prompt = [
    'Original non-photorealistic editorial artwork for a personal fundraiser.',
    'Illustration only: NO TEXT. Do not depict typography, letters, words, writing, signs, labels, numbers, logos, watermarks, or fake captions anywhere in the image. Do not include signs, billboards, books, newspapers, screens, posters, labels, name tags, or clothing with writing anywhere in the scene; compose from landscape, sky, objects and shapes that carry no writing, and leave any surface that could hold words blank and smooth, with no letter-like marks on it. No invented names, no portraits of real people, no claimed donations. The application applies optional user-approved wording separately after generation.',
    'Visual style: ' + IMAGE_STYLES[input.style] + '.',
    'What the fundraiser is about — use this only as visual subject matter, never render any of these words as text in the image: ' + description + '.',
  ].join(' ');
  if (prompt.length > 2048) throw new BodyError(422, 'Shorten your image description.');
  return { style: input.style, prompt };
}

export function detectImageMime(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith('/9j/')) return 'image/jpeg';
  if (value.startsWith('iVBORw0KGgo')) return 'image/png';
  return null;
}

export function validImageBase64(value) {
  if (typeof value !== 'string' || value.length < 64 || value.length > 7_000_000 ||
      value.length % 4 !== 0 || !detectImageMime(value) ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(value)) return false;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length * 3 / 4 - padding) <= MAX_IMAGE_BYTES;
}

export function isImageQuotaError(cause) {
  const text = String(cause?.message || cause || '');
  return cause?.status === 429 || /\b429\b|3036|daily.*allocation|neurons|quota/i.test(text);
}

async function runKlein(env, prompt, timeoutMs) {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('width', '1024');
  form.append('height', '1024');
  const formResponse = new Response(form);
  const generated = await bounded(env.AI.run(IMAGE_MODEL, {
    multipart: { body: formResponse.body, contentType: formResponse.headers.get('content-type') },
  }), timeoutMs);
  return generated?.image;
}

async function runSchnell(env, prompt, timeoutMs) {
  const generated = await bounded(env.AI.run(FALLBACK_IMAGE_MODEL, { prompt, steps: 4 }), timeoutMs);
  return generated?.image;
}

/** One render: klein primary, schnell fallback on model/format failure.
 *  Quota exhaustion is shared-pool, so it never retries the fallback. */
export async function renderFreeArtwork(env, prompt, timeoutMs = 120000) {
  try {
    const image = await runKlein(env, prompt, timeoutMs);
    if (validImageBase64(image))
      return { image, mimeType: detectImageMime(image), model: IMAGE_MODEL, modelLabel: IMAGE_MODEL_LABEL, fallbackUsed: false };
    throw new Error('klein returned an unverifiable image');
  } catch (cause) {
    if (isImageQuotaError(cause)) throw cause;
    const image = await runSchnell(env, prompt, timeoutMs);
    if (!validImageBase64(image)) throw new Error('fallback returned an unverifiable image');
    return { image, mimeType: detectImageMime(image), model: FALLBACK_IMAGE_MODEL, modelLabel: FALLBACK_IMAGE_MODEL_LABEL, fallbackUsed: true };
  }
}

export async function routeImageStudio(request, env, fetcher = fetch, principal = null, options = {}) {
  // Bounded caller budget (agent cover path): fewer corrective renders and
  // a shorter per-render cap so the whole call fits the chat request.
  // Defaults preserve the member Media Studio behavior exactly.
  const maxGenerations = Number.isInteger(options.maxGenerations)
    ? Math.min(Math.max(options.maxGenerations, 1), MAX_IMAGE_GENERATIONS)
    : MAX_IMAGE_GENERATIONS;
  const generationTimeoutMs = Number.isFinite(options.generationTimeoutMs)
    ? Math.min(Math.max(options.generationTimeoutMs, 1000), 120000)
    : 120000;
  const pathname = new URL(request.url).pathname;
  // Eclipse default image route (corrected plan 2026-12-20): inside-IFund
  // and standalone Eclipse share this authenticated server route; the
  // standalone app holds no provider keys and sends the member JWT.
  if (pathname === '/api/eclipse/image/status') {
    if (request.method !== 'GET')
      return response(405, { error: 'Method not allowed.', code: 'method_not_allowed' }, { allow: 'GET' });
    return response(200, {
      enabled: imageAIReady(env), provider: IMAGE_PROVIDER,
      provider_label: IMAGE_PROVIDER_LABEL, model: IMAGE_MODEL,
      model_label: IMAGE_MODEL_LABEL, fallback_model: FALLBACK_IMAGE_MODEL,
      fallback_model_label: FALLBACK_IMAGE_MODEL_LABEL, free_route: true,
      auth: 'member_jwt', generate_path: '/api/eclipse/image/generate',
      gemini_image: 'byok_only',
      note: 'Free image generation on Cloudflare Workers AI. Gemini helps with prompts; Gemini image models are not free through the API and are BYOK-only.',
    });
  }
  if (pathname !== '/api/ai/images/generate' && pathname !== '/api/eclipse/image/generate')
    return response(404, { error: 'Not found.' });
  if (request.method !== 'POST')
    return response(405, { error: 'Method not allowed.', code: 'method_not_allowed' }, { allow: 'POST' });
  // Separate default-disabled feature gate. No inference or quota writes
  // without an independently approved Pages AI binding and canonical project.
  if (!imageAIReady(env))
    return response(503, { error: 'AI image generation is not currently available.', code: 'not_configured' });
  let trialReceipt = null;
  let trialJwt = null;
  try {
    const input = await readJsonBody(request, 3000);
    const { style, prompt } = validateImageRequest(input);
    const account = principal || await authenticatedUser(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in with a verified account to generate artwork.' });
    trialJwt = account.jwt;
    // Executive-agent principal (media:generate): issuance by the
    // super_admin is the consent record, and the credential's own rate
    // limit + audit log replace the member trial/quota metering. The
    // lettering verification below still applies unchanged.
    if (!account.exec) {
    const aiConsent = await verifyOwnerAIConsent(env, account, fetcher);
    if (!aiConsent.allowed) return response(aiConsent.status, {error: aiConsent.status === 403 ? "Turn on AI Assistance in My Account to use AI artwork." : "AI permission could not be verified."});

    // Atomic database check verifies the caller's allowance — the shared
    // weekly free pool for non-subscribers or a real paid entitlement —
    // and enforces fair-use pacing plus the shared Workers AI hard budget.
    // No browser role, referral credit or trial expiry is trusted.
    trialReceipt = await reserveTrialContent(env,account.jwt,"image",crypto.randomUUID(),fetcher);
    if (!trialReceipt.allowed) return response(
      trialReceipt.code==="trial_limit"||trialReceipt.code==="monthly_limit"?429:trialReceipt.code==="membership_required"?403:503,
      {code:trialReceipt.code,error:trialReceipt.code==="trial_limit"
        ?"Your 15 free AI creations for this week are used. They refresh on a rolling 7-day cycle. Subscribe to keep creating, or use manual campaign tools for free."
        :trialReceipt.code==="monthly_limit"
        ?"You have reached this month's AI creation limit for your plan. Manual uploads and editing remain available."
        :"Your AI generation allowance is unavailable. Manual uploads and editing remain available."},
      trialReceipt.code==="trial_limit"||trialReceipt.code==="monthly_limit"?{"retry-after":"3600"}:{});
    const quotaError = await consumeImageQuota(env, account, fetcher);
    if (quotaError) return response(quotaError.status,
      { error: quotaError.error, ...(quotaError.code ? { code: quotaError.code } : {}) },
      quotaError.retryAfter ? { 'retry-after': String(quotaError.retryAfter) } : {});
    }

    // Cloudflare returns a JPEG base64 image. The inference call is not proof
    // of a saved campaign cover. Saving is a separate authenticated action.
    // The image model routinely bakes lettering into scenes despite the
    // no-text prompt, often misspelled, so every render is read back with
    // the Workers AI vision model before it can be presented: a render with
    // lettering is regenerated with corrective direction (bounded), and a
    // render whose lettering cannot be verified is never finalized against
    // the member's creation allowance.
    let letteringFailure = false;
    let lastRenderedText = '';
    for (let attempt = 0; attempt < maxGenerations; attempt++) {
      const attemptPrompt = attempt === 0 ? prompt : prompt + CORRECTIVE_NO_LETTERING;
      let rendered;
      try {
        rendered = await renderFreeArtwork(env, attemptPrompt, generationTimeoutMs);
      } catch (cause) {
        if (isImageQuotaError(cause))
          return response(429, { code: 'free_image_capacity_used', error: 'IFund\'s free daily image capacity is used up. It resets at midnight UTC and never charges you. Try again tomorrow, or upload your own image.' }, { 'retry-after': '3600' });
        return response(502, { error: 'The generated artwork could not be verified.' });
      }
      const image = rendered.image;
      const lettering = await verifyImageLettering(env, image, '');
      if (lettering.state === 'unavailable')
        return response(503, { error: 'The generated artwork could not be verified. Please try later.' });
      if (lettering.state === 'problems') {
        letteringFailure = true;
        // Keep the last transcription so the refusal names what the model
        // actually painted — the member can see it was their own wording
        // (or garbled fragments of it) and adjust the description.
        lastRenderedText = typeof lettering.renderedText === 'string' ? lettering.renderedText : '';
        continue;
      }
      if (!(await completeTrialContent(env,trialJwt,trialReceipt,fetcher)))
        return response(503,{error:"Your generated artwork could not be finalized. No campaign was changed."});
      trialReceipt = null;
      const provenanceReceipt = account.exec ? null : await issueImageReceipt(env, account.uid, Uint8Array.from(atob(image), char => char.charCodeAt(0)));
      return response(200, {
        mime_type: rendered.mimeType, image_base64: image, style, generated: true,
        provider: IMAGE_PROVIDER, provider_label: IMAGE_PROVIDER_LABEL,
        model: rendered.model, model_label: rendered.modelLabel,
        fallback_used: rendered.fallbackUsed, free_route: true,
        lettering_check: 'passed',
        ...(provenanceReceipt ? { provenance_receipt: provenanceReceipt } : {}),
      });
    }
    return response(502, { error: letteringFailure
      ? 'The artwork generator kept adding misspelled lettering, so no image was accepted and your creation was not finalized. Please try again.' +
        (lastRenderedText ? ' Detected lettering: "' + lastRenderedText.slice(0, 120) + '".' : '')
      : 'The generated artwork could not be verified.' });
  } catch (cause) {
    if (cause instanceof BodyError)
      return response(cause.status, { error: cause.message });
    return response(503, { error: 'Artwork generation could not be completed. Please try later.' });
  } finally {
    if (trialReceipt) await releaseTrialContent(env,trialJwt,trialReceipt,fetcher);
  }
}
