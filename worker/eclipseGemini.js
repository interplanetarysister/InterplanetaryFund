// Eclipse Studio Gemini provider (owner go-ahead 2026-12-20).
//
// GET    /api/eclipse/gemini/status    honest readiness, hint-only BYOK state
// POST   /api/eclipse/gemini/key       verify + store member BYOK (encrypted)
// DELETE /api/eclipse/gemini/key       remove member BYOK
// POST   /api/eclipse/gemini/generate  text or image generation
//
// Free tier only: no Veo, no paid fallback, no retry loop. A 429 from
// Google is reported as quota exhaustion, never silently retried or
// rerouted to another key. Member BYOK is preferred over the shared
// platform key (env GEMINI_API_KEY, pasted by the owner in Cloudflare;
// the owner's vault key cannot transfer here). Key values are never
// returned, logged, or included in errors — status exposes last-4 only.
//
// FIREBASE_APPCHECK_SECRET (also accepted as Firebase_appcheck_secret,
// the mixed-case name saved in Cloudflare prod 2026-12-20) is server-side
// only: status reports a
// boolean, the value is never returned or logged, and no client-side
// use is implemented here.
import { memberApi, reply } from "./agents/memberApi.js";
import { readJsonBody, BodyError } from "./bodyLimit.js";
import { checkBurstLimit } from "./coordination.js";
import { verifyOwnerAIConsent } from "./aiConsent.js";
import { encryptOAuthValue, decryptOAuthValue, supabaseRequest } from "./oauth.js";

// OFFICIAL free-only plan (owner delegation 2026-12-20): pinned models
// only, no rolling alias in production. Primary gemini-3.5-flash-lite
// (live-proven free reply 2026-12-20); gemini-4-hydrogen is the
// quality/failover attempt with a short timeout (503 high-demand
// observed 2026-12-20 — never the sole route). Free-tier content may
// be human-reviewed by Google: non-sensitive content only.
export const GEMINI_TEXT_MODELS = Object.freeze([
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
]);
export const GEMINI_TTS_MODELS = Object.freeze([
  "gemini-3.1-flash-tts-preview",
]);
export const GEMINI_IMAGE_MODELS = Object.freeze([
  "gemini-2.5-flash-image",
]);

const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";
const DEFAULT_TEXT_MODEL = "gemini-3.5-flash-lite";
const FAILOVER_TEXT_MODEL = "gemini-4-hydrogen";
const DEFAULT_TTS_MODEL = "gemini-3.1-flash-tts-preview";
const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
const MAX_TEXT_PROMPT = 4000;
const MAX_IMAGE_PROMPT = 1500;
const MAX_TTS_PROMPT = 1000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_RESPONSE_CHARS = 8 * 1024 * 1024;
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function geminiEnabled(env) {
  return env?.IFUND_GEMINI_ENABLED === "enabled";
}

// Owner saved the platform key in Cloudflare prod as Gemini_api_key
// (mixed case, 2026-12-20); accept both names, canonical first.
export function platformGeminiKey(env) {
  const key = env?.GEMINI_API_KEY || env?.Gemini_api_key;
  return typeof key === "string" && key.length >= 20 ? key : null;
}

export class GeminiProviderError extends Error {
  constructor(status, code, message, providerStatus = null) {
    super(message);
    this.name = "GeminiProviderError";
    this.status = status;
    this.code = code;
    this.providerStatus = providerStatus;
  }
}

function quotaError(providerStatus = 429) {
  return new GeminiProviderError(
    429,
    "gemini_quota",
    "Gemini free-tier quota is exhausted for this key right now. Wait for the quota window to reset or connect your own Gemini API key.",
    providerStatus,
  );
}
function keyRejectedError(providerStatus) {
  return new GeminiProviderError(
    422,
    "gemini_key_rejected",
    "Google rejected this Gemini API key. Check the key in Google AI Studio and try again.",
    providerStatus,
  );
}
function unavailableError(message, providerStatus = null, status = 503) {
  return new GeminiProviderError(status, "gemini_unavailable", message, providerStatus);
}

export function validateGeminiGenerate(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some((key) => !["kind", "model", "prompt"].includes(key)))
    throw new BodyError(422, "Choose text or image and enter a prompt.");
  const kind = input.kind;
  if (kind !== "text" && kind !== "image" && kind !== "tts")
    throw new BodyError(422, "Choose text, image or voice generation.");
  const allowlist = kind === "text" ? GEMINI_TEXT_MODELS
    : kind === "tts" ? GEMINI_TTS_MODELS : GEMINI_IMAGE_MODELS;
  const model = input.model === undefined || input.model === null || input.model === ""
    ? (kind === "text" ? DEFAULT_TEXT_MODEL
      : kind === "tts" ? DEFAULT_TTS_MODEL : DEFAULT_IMAGE_MODEL)
    : input.model;
  if (typeof model !== "string" || !allowlist.includes(model))
    throw new BodyError(422, "That Gemini model is not available for " + kind + " generation in Eclipse Studio.");
  const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
  const limit = kind === "text" ? MAX_TEXT_PROMPT : kind === "tts" ? MAX_TTS_PROMPT : MAX_IMAGE_PROMPT;
  if (!prompt || prompt.length > limit ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(prompt))
    throw new BodyError(422, "Enter a prompt up to " + limit + " characters.");
  return { kind, model, prompt };
}

function validateGeminiKeyShape(apiKey) {
  if (typeof apiKey !== "string" ||
      !/^[^\s\u0000-\u001f\u007f]{20,200}$/.test(apiKey))
    throw new BodyError(422, "Paste a valid Gemini API key (20-200 characters, no spaces).");
  return apiKey;
}

async function geminiFetch(fetcher, path, apiKey, options = {}, timeoutMs = 30000) {
  let res;
  try {
    res = await fetcher(GEMINI_ORIGIN + path, {
      ...options,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "x-goog-api-key": apiKey,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    });
  } catch {
    throw unavailableError("Gemini could not be reached. Try again in a moment.");
  }
  if (res.status === 429) throw quotaError(429);
  if (res.status === 400 || res.status === 401 || res.status === 403)
    throw keyRejectedError(res.status);
  if (!res.ok)
    throw unavailableError("Gemini is temporarily unavailable. Try again in a moment.", res.status);
  return res;
}

async function readGeminiJson(res) {
  let raw;
  try {
    raw = await res.text();
  } catch {
    throw unavailableError("Gemini returned an unreadable response.", null, 502);
  }
  if (typeof raw !== "string" || raw.length > MAX_RESPONSE_CHARS)
    throw unavailableError("Gemini returned an oversized response.", null, 502);
  try {
    return JSON.parse(raw);
  } catch {
    throw unavailableError("Gemini returned an invalid response.", null, 502);
  }
}

export async function verifyGeminiKey(apiKey, fetcher = fetch) {
  validateGeminiKeyShape(apiKey);
  try {
    await geminiFetch(fetcher, "/v1beta/models?pageSize=1", apiKey, { method: "GET" }, 15000);
    return true;
  } catch (error) {
    if (error instanceof GeminiProviderError && error.code === "gemini_key_rejected")
      return false;
    throw error;
  }
}

export async function callGeminiGenerate({ apiKey, model, kind, prompt, fetcher = fetch, timeoutMs = 60000 } = {}) {
  const validated = validateGeminiGenerate({ kind, model, prompt });
  validateGeminiKeyShape(apiKey);
  const body = {
    contents: [{ parts: [{ text: validated.prompt }] }],
    ...(validated.kind === "image"
      ? { generationConfig: { responseModalities: ["IMAGE"] } }
      : validated.kind === "tts"
        ? { generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
          } }
        : {}),
  };
  const res = await geminiFetch(
    fetcher,
    "/v1beta/models/" + validated.model + ":generateContent",
    apiKey,
    { method: "POST", body: JSON.stringify(body) },
    timeoutMs,
  );
  const data = await readGeminiJson(res);
  const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : null;
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];

  if (validated.kind === "text") {
    const text = parts
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("")
      .trim();
    if (!text) {
      if (data?.promptFeedback?.blockReason)
        throw new GeminiProviderError(422, "gemini_prompt_blocked",
          "Gemini blocked this prompt. Reword it and try again.");
      throw unavailableError("Gemini returned no text. Try again.", null, 502);
    }
    return { text };
  }

  if (validated.kind === "tts") {
    const audioPart = parts.find((part) => part?.inlineData || part?.inline_data);
    const audioInline = audioPart?.inlineData || audioPart?.inline_data;
    const audioMime = audioInline?.mimeType || audioInline?.mime_type;
    const audioBase64 = audioInline?.data;
    if (typeof audioMime !== "string" || !audioMime.startsWith("audio/") ||
        typeof audioBase64 !== "string" || audioBase64.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(audioBase64))
      throw unavailableError("Gemini returned no usable voice audio. Try again.", null, 502);
    const audioPadding = audioBase64.endsWith("==") ? 2 : audioBase64.endsWith("=") ? 1 : 0;
    if ((audioBase64.length * 3) / 4 - audioPadding > MAX_IMAGE_BYTES)
      throw unavailableError("Gemini returned voice audio that is too large to use.", null, 502);
    return { mimeType: audioMime, audioBase64 };
  }

  const imagePart = parts.find((part) => part?.inlineData || part?.inline_data);
  const inline = imagePart?.inlineData || imagePart?.inline_data;
  const mimeType = inline?.mimeType || inline?.mime_type;
  const imageBase64 = inline?.data;
  if (!IMAGE_MIME_TYPES.has(mimeType) ||
      typeof imageBase64 !== "string" ||
      imageBase64.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64))
    throw unavailableError("Gemini returned no usable image. Try again.", null, 502);
  const padding = imageBase64.endsWith("==") ? 2 : imageBase64.endsWith("=") ? 1 : 0;
  if ((imageBase64.length * 3) / 4 - padding > MAX_IMAGE_BYTES)
    throw unavailableError("Gemini returned an image that is too large to use.", null, 502);
  return { mimeType, imageBase64 };
}

// Default member-key store: service-role PostgREST against the
// service-role-only table. Injectable via route options for tests;
// production defaults are always these real implementations.
async function defaultLoadMemberKey(env, uid, fetcher) {
  const params = new URLSearchParams({
    select: "key_ciphertext,key_hint,status",
    owner_id: "eq." + uid,
    provider: "eq.gemini",
  });
  const res = await supabaseRequest(env, "ifund_member_api_keys?" + params, {}, fetcher);
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length > 1)
    throw new Error("Member key store returned an invalid response.");
  return rows[0] || null;
}

async function defaultStoreMemberKey(env, uid, record, fetcher) {
  await supabaseRequest(env, "ifund_member_api_keys?on_conflict=owner_id,provider", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      owner_id: uid,
      provider: "gemini",
      key_ciphertext: record.key_ciphertext,
      key_hint: record.key_hint,
      status: "active",
      updated_at: new Date().toISOString(),
    }),
  }, fetcher);
}

async function defaultDeleteMemberKey(env, uid, fetcher) {
  const params = new URLSearchParams({ owner_id: "eq." + uid, provider: "eq.gemini" });
  await supabaseRequest(env, "ifund_member_api_keys?" + params, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  }, fetcher);
}

export async function routeEclipseGemini(request, env = {}, fetcher = fetch, options = {}) {
  const pathname = new URL(request.url).pathname;
  const auth = options.auth || memberApi;
  const loadMemberKey = options.loadMemberKey || defaultLoadMemberKey;
  const storeMemberKey = options.storeMemberKey || defaultStoreMemberKey;
  const deleteMemberKey = options.deleteMemberKey || defaultDeleteMemberKey;
  const verifyConsent = options.verifyConsent || verifyOwnerAIConsent;
  try {
    const known = [
      "/api/eclipse/gemini/status",
      "/api/eclipse/gemini/key",
      "/api/eclipse/gemini/generate",
    ];
    if (!known.includes(pathname)) return reply(404, { error: "Not found." });
    const allowedMethods = pathname.endsWith("/key") ? ["POST", "DELETE"] : pathname.endsWith("/status") ? ["GET"] : ["POST"];
    if (!allowedMethods.includes(request.method))
      return reply(405, { error: "Method not allowed.", code: "method_not_allowed" },
        { allow: allowedMethods.join(", ") });

    // Auth before the feature-flag check: unauthenticated is always 401,
    // never a hint about whether the provider is enabled.
    const api = await auth(request, env, fetcher);
    const uid = api?.user?.id || api?.uid;
    if (!uid) return reply(401, { error: "Sign in to use Eclipse Studio." });

    if (pathname === "/api/eclipse/gemini/status") {
      let byok = { connected: false, hint: null };
      let byokAvailable = true;
      try {
        const row = await loadMemberKey(env, uid, fetcher);
        if (row) byok = { connected: true, hint: typeof row.key_hint === "string" ? row.key_hint.slice(-4) : null };
      } catch {
        // Pre-migration or store outage: report honestly, never guess.
        byokAvailable = false;
      }
      return reply(200, {
        enabled: geminiEnabled(env),
        platformConfigured: !!platformGeminiKey(env),
        byok,
        byokAvailable,
        textModels: [...GEMINI_TEXT_MODELS],
        defaultTextModel: DEFAULT_TEXT_MODEL,
        failoverTextModel: FAILOVER_TEXT_MODEL,
        textNote: "Free-tier quota permitting; exact limits are per Google project. Free-tier content may be reviewed by Google — do not send sensitive or personal information.",
        ttsModels: [...GEMINI_TTS_MODELS],
        ttsNote: "Optional Gemini voiceover, free-tier quota permitting (live-proven 2026-12-20). This preview model shuts down Jan 30, 2027; migration to the 3.8 TTS model is planned. Device narration and record/import always work.",
        imageModels: [...GEMINI_IMAGE_MODELS],
        imageRoute: "byok_only",
        defaultImageRoute: "/api/eclipse/image/generate",
        imageNote: "Gemini image models are not free through the API (free-tier limit 0). Default image generation is the free Cloudflare Workers AI route; Gemini image is BYOK-only and may require your own billing.", 
        firebaseConfigured: !!(env.VITE_FIREBASE_PROJECT_ID || env.FIREBASE_PROJECT_ID),
        firebaseAppCheckConfigured: !!(env.FIREBASE_APPCHECK_SECRET || env.Firebase_appcheck_secret),
      });
    }

    if (pathname === "/api/eclipse/gemini/key" && request.method === "DELETE") {
      await deleteMemberKey(env, uid, fetcher);
      return reply(200, { connected: false });
    }

    if (pathname === "/api/eclipse/gemini/key") {
      const input = await readJsonBody(request, 1024);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some((key) => key !== "apiKey"))
        throw new BodyError(422, "Paste your Gemini API key.");
      const apiKey = validateGeminiKeyShape(input.apiKey);
      // Verify with Google before storing anything: an invalid key is
      // rejected and nothing is persisted.
      const valid = await verifyGeminiKey(apiKey, fetcher);
      if (!valid)
        return reply(422, {
          error: "Google rejected this Gemini API key. Check the key in Google AI Studio and try again.",
          code: "gemini_key_rejected",
        });
      const hint = apiKey.slice(-4);
      const key_ciphertext = await encryptOAuthValue({ apiKey }, env);
      await storeMemberKey(env, uid, { key_ciphertext, key_hint: hint }, fetcher);
      return reply(200, { connected: true, hint });
    }

    // POST /api/eclipse/gemini/generate
    if (!geminiEnabled(env))
      return reply(503, {
        error: "Gemini generation is not enabled in Eclipse Studio yet.",
        code: "gemini_disabled",
      });
    const input = await readJsonBody(request, 16384);
    const { kind, model, prompt } = validateGeminiGenerate(input);

    const consent = await verifyConsent(env, { uid, jwt: api.jwt }, fetcher);
    if (!consent.allowed)
      return reply(consent.status === 403 ? 403 : 503, {
        error: consent.status === 403
          ? "Turn on AI Assistance in My Account to use Gemini in Eclipse Studio."
          : "AI permission could not be verified.",
        code: consent.status === 403 ? "ai_consent_required" : "ai_consent_unavailable",
      });

    const burst = await checkBurstLimit(env, "eclipse-gemini:" + uid, { limit: 20, windowMs: 60000 });
    if (!burst.allowed)
      return reply(429, {
        error: "Too many Gemini generations. Wait a moment and try again.",
        code: "gemini_rate_limited",
        resetAt: burst.resetAt ?? null,
      });

    // BYOK first, platform key second, honest 503 when neither exists.
    // A stored-but-unreadable member key fails closed rather than
    // silently spending the shared platform quota.
    let apiKey = null;
    let source = null;
    let row;
    try {
      row = await loadMemberKey(env, uid, fetcher);
    } catch {
      return reply(503, {
        error: "Your saved Gemini key could not be checked. Try again in a moment.",
        code: "gemini_key_store_unavailable",
      });
    }
    if (row) {
      try {
        const decrypted = await decryptOAuthValue(row.key_ciphertext, env);
        apiKey = validateGeminiKeyShape(decrypted?.apiKey);
        source = "member_key";
      } catch {
        return reply(503, {
          error: "Your saved Gemini key could not be read. Disconnect it and connect it again.",
          code: "gemini_key_unreadable",
        });
      }
    } else if (platformGeminiKey(env)) {
      apiKey = platformGeminiKey(env);
      source = "platform";
    }
    if (!apiKey)
      return reply(503, {
        error: "Gemini is not configured yet. Connect your own Gemini API key to generate.",
        code: "gemini_not_configured",
      });
    // Corrected routing 2026-12-20: platform key never pays for Gemini
    // images (free-tier image limit is 0). BYOK only, labelled.
    if (kind === "image" && source !== "member_key")
      return reply(403, {
        error: "Gemini image generation is BYOK-only because it is not free through the API. Use the free Eclipse image route, or connect your own Gemini key (your billing may apply).",
        code: "gemini_image_byok_only",
        defaultImageRoute: "/api/eclipse/image/generate",
      });

    let result;
    let usedModel = model;
    let failoverFrom = null;
    try {
      result = await callGeminiGenerate({
        apiKey, model, kind, prompt, fetcher,
        timeoutMs: model === FAILOVER_TEXT_MODEL ? 15000 : 60000,
      });
    } catch (error) {
      // Text failover (official plan): one attempt on the other pinned
      // model, same key, on quota/unavailable only. Key-rejected and
      // prompt-blocked never fail over.
      const canFailover = kind === "text" &&
        (error?.code === "gemini_quota" || error?.code === "gemini_unavailable");
      if (!canFailover) throw error;
      const other = model === DEFAULT_TEXT_MODEL ? FAILOVER_TEXT_MODEL : DEFAULT_TEXT_MODEL;
      result = await callGeminiGenerate({
        apiKey, model: other, kind, prompt, fetcher,
        timeoutMs: other === FAILOVER_TEXT_MODEL ? 15000 : 60000,
      });
      failoverFrom = model;
      usedModel = other;
    }
    const quotaNote = kind === "tts"
      ? "Optional Gemini voiceover on free-tier quota (preview model; shuts down Jan 30, 2027). Device narration and record/import always work."
      : kind === "image"
      ? "Generated with your own Gemini API key (BYOK). Gemini image models are not free through the API; your Google billing/quota applies."
      : source === "member_key"
        ? "Generated with your own Gemini API key, using its free-tier quota."
        : "Generated with the shared IFund Gemini free-tier quota; limits may apply. Connect your own key for your own quota.";
    if (kind === "text")
      return reply(200, { kind, model: usedModel, ...(failoverFrom ? { failoverFrom } : {}), source, text: result.text, quotaNote });
    if (kind === "tts")
      return reply(200, {
        kind, model: usedModel, source,
        mime_type: result.mimeType,
        audio_base64: result.audioBase64,
        quotaNote,
      });
    return reply(200, {
      kind, model: usedModel, source,
      mime_type: result.mimeType,
      image_base64: result.imageBase64,
      quotaNote,
    });
  } catch (error) {
    if (error instanceof BodyError)
      return reply(error.status, { error: error.message, code: error.code ?? undefined });
    if (Number.isInteger(error?.status))
      return reply(error.status, { error: error.message, code: error.code ?? undefined });
    return reply(503, { error: "Gemini in Eclipse Studio is temporarily unavailable." });
  }
}
