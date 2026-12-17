// Local LLM provider: an uploaded model served through an OpenAI-compatible
// endpoint (for example Ollama on http://localhost:11434/v1) as an
// alternative to Cloudflare Workers AI.
//
// Rules (owner decision 2026-12-13: no agent may depend on self-hosted
// hardware; hosted infrastructure is the always-available path):
// - Hosted Cloudflare Workers AI is the always-available path. The local
//   endpoint is used only when IFUND_LLM_ENDPOINT is set to a valid local
//   URL (see isLocalLlmConfigured). When the variable is unset, hosted
//   Workers AI serves, unchanged.
// - A configured-but-unreachable/failing/timing-out local endpoint FALLS
//   BACK to hosted Workers AI (runTextModel). 503 only when neither the
//   local endpoint nor hosted Workers AI is available. Only the fact of a
//   fallback (route/model class) is logged — never prompt/completion text
//   and never the endpoint URL, which could carry credentials.
// - The endpoint must be local (localhost / 127.0.0.1 / ::1) unless
//   IFUND_LLM_ALLOW_REMOTE is "true". The value is owner-controlled, but a
//   Worker must never be pointed at an arbitrary host by accident.
// - Prompt and completion text are never logged: they can contain private
//   campaign material.
// - Only text chat completions are routed here. Image, audio, and video
//   models stay on Workers AI (see provider-design.md in the
//   codex-cloud-hosting/ifund-backend package).

import { bounded } from "../agents/workerMeta.js";

export const LOCAL_LLM_DEFAULT_MODEL = "ifund-local";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const MODEL_NAME = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_RESPONSE_CHARS = 64000;
const MAX_TOKENS = 8192;

/** True when IFUND_LLM_ENDPOINT names a usable local OpenAI-compatible base. */
export function isLocalLlmConfigured(env = {}) {
  return localLlmEndpoint(env) !== null;
}

/** Normalized endpoint base URL (no trailing slash), or null when unset/invalid. */
export function localLlmEndpoint(env = {}) {
  const raw = typeof env.IFUND_LLM_ENDPOINT === "string" ? env.IFUND_LLM_ENDPOINT.trim() : "";
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const remoteAllowed = env.IFUND_LLM_ALLOW_REMOTE === "true";
  if (!remoteAllowed && !LOCAL_HOSTS.has(url.hostname.toLowerCase())) return null;
  // OpenAI-compatible servers serve chat completions under /v1. Accept a bare
  // host (append /v1) or an explicit /v1 base; any other path is used as-is.
  let path = url.pathname.replace(/\/+$/, "");
  if (path === "") path = "/v1";
  return `${url.protocol}//${url.host}${path}`;
}

/** Model name for the local endpoint. Invalid names fall back to the default. */
export function localLlmModel(env = {}) {
  const raw = typeof env.IFUND_LLM_MODEL === "string" ? env.IFUND_LLM_MODEL.trim() : "";
  if (raw && MODEL_NAME.test(raw)) return raw;
  return LOCAL_LLM_DEFAULT_MODEL;
}

/** True when any text LLM is available: Workers AI or the local endpoint. */
export function isTextLlmAvailable(env = {}) {
  return typeof env.AI?.run === "function" || isLocalLlmConfigured(env);
}

/** Workforce-runtime implementation object for the local endpoint, or null. */
export function localStoryImplementation(env = {}) {
  if (!isLocalLlmConfigured(env)) return null;
  return Object.freeze({
    provider: "local",
    adapter: "openai_compatible",
    model: localLlmModel(env),
  });
}

function cleanMessages(input) {
  const messages = input?.messages;
  if (!Array.isArray(messages) || messages.length === 0)
    throw new Error("Local LLM request needs at least one message.");
  const roles = new Set(["system", "user", "assistant"]);
  return messages.map((message) => {
    if (
      !message ||
      typeof message !== "object" ||
      !roles.has(message.role) ||
      typeof message.content !== "string" ||
      message.content.length === 0
    )
      throw new Error("Local LLM request has an unsupported message.");
    return { role: message.role, content: message.content };
  });
}

function cleanNumber(value, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < min || value > max) return undefined;
  return value;
}

/**
 * Call the local model with a Workers-AI-shaped text input and return a
 * Workers-AI-shaped text result ({ response: string }), so callers do not
 * change. `input` uses the same fields the Workers AI text models accept:
 * messages, max_tokens, temperature, top_p, response_format. Unknown fields
 * are dropped, never forwarded.
 */
export async function runLocalTextModel(
  env = {},
  model,
  input,
  { fetcher = fetch, timeoutMs = 65000 } = {},
) {
  const endpoint = localLlmEndpoint(env);
  if (!endpoint) throw new Error("Local LLM endpoint is not configured.");
  const resolvedModel =
    typeof model === "string" && MODEL_NAME.test(model.trim())
      ? model.trim()
      : localLlmModel(env);
  const body = {
    model: resolvedModel,
    messages: cleanMessages(input),
    stream: false,
  };
  const maxTokens = cleanNumber(input?.max_tokens, 1, MAX_TOKENS);
  if (maxTokens !== undefined) body.max_tokens = Math.floor(maxTokens);
  const temperature = cleanNumber(input?.temperature, 0, 2);
  if (temperature !== undefined) body.temperature = temperature;
  const topP = cleanNumber(input?.top_p, 0, 1);
  if (topP !== undefined) body.top_p = topP;
  if (
    input?.response_format &&
    typeof input.response_format === "object" &&
    (input.response_format.type === "json_object" ||
      input.response_format.type === "json_schema")
  )
    // Local path only: OpenAI-compatible local servers honour json_object
    // but not an arbitrary JSON schema, so the schema is downgraded here.
    // The hosted path keeps the caller's full schema, and callers keep
    // validating the parsed shape either way.
    body.response_format = { type: "json_object" };

  let result;
  // Race the fetch against an explicit timer: AbortSignal.timeout alone
  // only helps when the fetcher honours the signal, and a hung local
  // server must never hang the request forever.
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          Object.assign(new Error("Local LLM request timed out."), {
            name: "TimeoutError",
          }),
        ),
      timeoutMs,
    );
  });
  try {
    result = await Promise.race([
      fetcher(`${endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      }),
      timeout,
    ]);
  } catch (error) {
    throw new Error(
      `Local LLM request failed: ${error?.name === "TimeoutError" ? "timed out" : "unreachable"}.`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!result.ok)
    throw new Error(`Local LLM request failed (HTTP ${result.status}).`);
  let data;
  try {
    data = await result.json();
  } catch {
    throw new Error("Local LLM returned an unreadable response.");
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.length === 0)
    throw new Error("Local LLM returned no text.");
  if (content.length > MAX_RESPONSE_CHARS)
    throw new Error("Local LLM response exceeded the 64,000-character bound.");
  return { response: content };
}

const SAFE_LOG_TOKEN = /^[A-Za-z0-9@._:/-]{1,96}$/;

/**
 * Run a text model with hosted fallback (owner decision 2026-12-13).
 * - Endpoint unset: hosted Workers AI serves with the caller's model and
 *   full input (including any JSON-schema response_format), unchanged.
 * - Endpoint configured: the local model is tried first; on any failure
 *   (unreachable, timeout, HTTP error, unusable response) hosted Workers
 *   AI serves instead, so no agent depends on self-hosted hardware.
 * - Neither available: throws, and the caller reports its existing 503.
 * Only the fallback fact (route/model class) is logged.
 */
export async function runTextModel(
  env = {},
  workersAiModel,
  input,
  { fetcher = fetch, timeoutMs, route = "text" } = {},
) {
  if (isLocalLlmConfigured(env)) {
    try {
      return await runLocalTextModel(env, localLlmModel(env), input, {
        fetcher,
        ...(timeoutMs ? { timeoutMs } : {}),
      });
    } catch (error) {
      if (typeof env.AI?.run !== "function") throw error;
      const safeRoute = SAFE_LOG_TOKEN.test(route) ? route : "text";
      const safeModel = SAFE_LOG_TOKEN.test(workersAiModel || "")
        ? workersAiModel
        : "hosted";
      console.warn(
        `[llm-provider] local endpoint unavailable; hosted Workers AI fallback route=${safeRoute} model=${safeModel}`,
      );
      return bounded(env.AI.run(workersAiModel, input), timeoutMs || 180000);
    }
  }
  if (typeof env.AI?.run !== "function")
    throw new Error("Text inference is unavailable.");
  // Hosted inference is bounded too (generous: long story drafts), so a
  // hung provider call fails as a coded 503 instead of hanging the request.
  return bounded(env.AI.run(workersAiModel, input), timeoutMs || 180000);
}
