// Eclipse Studio — Gemini provider (web client).
//
// Pure helpers plus a thin API client for the member Gemini routes.
// The member's own Google AI Studio key is sent once to the server over
// an authenticated request and is never kept in browser storage, never
// echoed back (only a masked hint returns), and never used from the
// client directly. All generation runs server-side.
//
// Server contract (member JWT Bearer auth):
//   GET    /api/eclipse/gemini/status
//     -> { enabled, platformConfigured, byok: { connected, hint },
//          textModels: [], imageModels: [], firebaseConfigured,
//          firebaseAppCheckConfigured }
//   POST   /api/eclipse/gemini/key       { apiKey } -> { connected, hint }
//   DELETE /api/eclipse/gemini/key       -> { connected: false }
//   POST   /api/eclipse/gemini/generate  { kind, model?, prompt }
//     -> { kind, model, source, text? | mime_type + image_base64, quotaNote }
//   Errors: { error, code } — including 429 gemini_quota and
//   503 gemini_not_configured / gemini_disabled.

export const GEMINI_STATUS_PATH = "/api/eclipse/gemini/status";
export const GEMINI_KEY_PATH = "/api/eclipse/gemini/key";
export const GEMINI_GENERATE_PATH = "/api/eclipse/gemini/generate";

export const GEMINI_KEY_PAGE_URL = "https://aistudio.google.com/apikey";
export const GEMINI_KEY_PAGE_LABEL = "aistudio.google.com/apikey";

// Honesty copy — single source so the card and tests cannot drift.
export const QUOTA_HONESTY_TEXT =
  "Free-tier quota permitting, $0 to IFund. Free-tier content may be reviewed by Google — do not send sensitive or personal information. Video is not included in Gemini free tier.";
export const IMAGE_NEXT_SLICE_TEXT =
  "Gemini helps with prompts here. Image generation runs free on Cloudflare Workers AI (FLUX) in the studio generator — Gemini image models are not free through the API (free-tier limit 0).";
export const QUOTA_LIMIT_TEXT =
  "Gemini free quota reached for now. Wait for the quota window to reset, or connect your own free key to use your own quota.";
export const BYOK_STORAGE_TEXT =
  "Your key is sent to IFund's server once and stored there for your account only. It is never kept in this browser and only a masked hint is shown back to you.";

const MAX_PROMPT_CHARS = 8000;
const MIN_KEY_CHARS = 20;
const MAX_KEY_CHARS = 200;

/**
 * One-line, honest status for a status payload (or null while unknown).
 * Never claims generation works when the feature is off or unconfigured.
 */
export function statusLabel(status) {
  if (!status || typeof status !== "object") return "Checking Gemini status…";
  if (status.enabled !== true)
    return "Gemini is not switched on for Eclipse Studio yet.";
  if (status.byok?.connected === true)
    return "Connected with your own free key.";
  if (status.platformConfigured === true)
    return "Available on IFund's free quota. Connect your own key to use your own quota.";
  return "Gemini is switched on, but no key is configured yet. Connect your own free key to use it.";
}

/** Quota honesty line, tailored only by whose quota would be spent. */
export function quotaHonestyText(status) {
  if (status?.byok?.connected === true)
    return "Generation spends your own Google free quota. " + QUOTA_HONESTY_TEXT;
  if (status?.platformConfigured === true)
    return "Generation spends IFund's shared free quota until you connect your own key. " + QUOTA_HONESTY_TEXT;
  return QUOTA_HONESTY_TEXT;
}

/** App Check line from the boolean status field only — no secret material. */
export function appCheckLabel(status) {
  if (!status || typeof status !== "object") return "";
  return status.firebaseAppCheckConfigured === true
    ? "Firebase App Check is configured on the server."
    : "Firebase App Check is not configured yet.";
}

/**
 * Validate a pasted key before sending. Returns { ok, value } or
 * { ok: false, error }. Deliberately loose about format: Google key
 * shapes change, so only emptiness, whitespace, and size are checked.
 * The value is returned trimmed and must be cleared by the caller
 * immediately after submit.
 */
export function validateKeyInput(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return { ok: false, error: "Paste your free Gemini key first." };
  if (/\s/.test(value))
    return { ok: false, error: "That looks like more than one key. Paste only the key itself, with no spaces." };
  if (value.length < MIN_KEY_CHARS)
    return { ok: false, error: "That key looks too short. Copy the full key from Google AI Studio." };
  if (value.length > MAX_KEY_CHARS)
    return { ok: false, error: "That key looks too long. Copy only the key from Google AI Studio." };
  return { ok: true, value };
}

/** Payload for POST /key. Throws on invalid input so callers cannot send junk. */
export function buildKeyPayload(raw) {
  const checked = validateKeyInput(raw);
  if (!checked.ok) throw new Error(checked.error);
  return { apiKey: checked.value };
}

/**
 * Payload for POST /generate. kind is "text" or "image"; model is
 * optional and omitted (not sent empty) when not chosen, so the server
 * picks its configured default.
 */
export function buildGeneratePayload({ kind, model, prompt } = {}) {
  if (kind !== "text" && kind !== "image" && kind !== "tts")
    throw new Error("Choose text, image or voice generation.");
  const text = typeof prompt === "string" ? prompt.trim() : "";
  if (!text) throw new Error("Write what you want Gemini to help with first.");
  if (text.length > MAX_PROMPT_CHARS)
    throw new Error(`Keep the prompt under ${MAX_PROMPT_CHARS} characters.`);
  const payload = { kind, prompt: text };
  const chosen = typeof model === "string" ? model.trim() : "";
  if (chosen) payload.model = chosen;
  return payload;
}

/** True when an error from the client below is the free-quota limit. */
export function isQuotaError(error) {
  return error?.code === "gemini_quota" || error?.status === 429;
}

/** Member-facing message for a client error, quota handled distinctly. */
export function geminiErrorText(error) {
  if (isQuotaError(error)) return QUOTA_LIMIT_TEXT;
  if (error?.code === "gemini_disabled")
    return "Gemini is not switched on for Eclipse Studio yet.";
  if (error?.code === "gemini_not_configured")
    return "No Gemini key is configured yet. Connect your own free key to use Gemini.";
  return error?.message || "Gemini could not be reached. Try again.";
}

async function resolveToken(getToken) {
  const token = typeof getToken === "function" ? await getToken() : getToken;
  if (!token || typeof token !== "string")
    throw new Error("Sign in again, then return here to use Gemini.");
  return token;
}

async function geminiJson(path, { getToken, fetcher = fetch, ...options } = {}) {
  const token = await resolveToken(getToken);
  const result = await fetcher(path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) {
    const error = new Error(payload.error || "Gemini could not be reached. Try again.");
    error.code = payload.code || "";
    error.status = result.status;
    throw error;
  }
  return payload;
}

/** getToken: () => Promise<string> (Supabase session access token) or a token string. */
export function fetchGeminiStatus({ getToken, fetcher } = {}) {
  return geminiJson(GEMINI_STATUS_PATH, { getToken, fetcher, method: "GET" });
}

export function connectGeminiKey(rawKey, { getToken, fetcher } = {}) {
  return geminiJson(GEMINI_KEY_PATH, {
    getToken,
    fetcher,
    method: "POST",
    body: JSON.stringify(buildKeyPayload(rawKey)),
  });
}

export function disconnectGeminiKey({ getToken, fetcher } = {}) {
  return geminiJson(GEMINI_KEY_PATH, { getToken, fetcher, method: "DELETE" });
}

export function generateWithGemini(input, { getToken, fetcher } = {}) {
  return geminiJson(GEMINI_GENERATE_PATH, {
    getToken,
    fetcher,
    method: "POST",
    body: JSON.stringify(buildGeneratePayload(input)),
  });
}
