// Shared release marker, response headers and error shaping for the
// isolated IFund Workers (ifund-story-agent, ifund-agent-question,
// ifund-image-studio, ifund-studio-ai)
// and the Pages routes that share their code. Bump the release marker on
// every Worker update so /health and the x-ifund-worker-release header
// prove which bundle is actually serving, without exposing any secret,
// prompt, completion or member data.
export const IFUND_WORKER_RELEASE = "2026.12.20-agent-gen-repair";

export const workerJsonHeaders = (extra = {}) => ({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-ifund-worker-release": IFUND_WORKER_RELEASE,
  ...extra,
});

// Machine-readable error codes are short snake_case tokens set by our own
// fail() calls. Anything else (upstream codes, free text) is dropped so an
// error body can never echo provider or member data back to the caller.
export const errorCode = (error) =>
  typeof error?.code === "string" && /^[a-z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : undefined;

export const errorStatus = (error, fallback = 503) =>
  Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : fallback;

// Structured, content-free error log for Workers observability: service,
// path, status, code and release only. Never log questions, prompts,
// completions, tokens or campaign text.
export function logWorkerError(service, path, error) {
  const status = errorStatus(error);
  if (status < 500) return;
  console.log(JSON.stringify({
    event: "ifund_worker_error",
    service,
    path,
    status,
    ...(errorCode(error) ? { code: errorCode(error) } : {}),
    release: IFUND_WORKER_RELEASE,
  }));
}

// Retry-After (whole seconds) for a queued job whose retry_after is an
// ISO timestamp, clamped to a sane window. Returns null when the value
// is missing, unparseable or already past.
export function retryAfterSeconds(value, now = Date.now()) {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(at)) return null;
  const seconds = Math.ceil((at - now) / 1000);
  if (seconds < 1) return null;
  return Math.min(seconds, 86400);
}

// Bound an upstream promise (Workers AI env.AI.run has no AbortSignal):
// the caller stops waiting after ms and fails with a coded 503 instead of
// hanging until the platform kills the request. The underlying provider
// call itself is not cancelled, so caps stay generous for inference.
export function bounded(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(
      new Error("Upstream service timed out."),
      { status: 503, code: "upstream_timeout" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Uniform health paths for every isolated Worker: /health (service
// binding / workers.dev probes) and /api/health (same-origin API shape).
// The legacy interplanetary-fund2 zone routes were retired 2026-12-17;
// on the apex, /api/health and /health are served by the Pages Functions
// delegating to worker/index.js (see docs/operations/TRACK_A_WORKERS_2026-12-17.md).
export const isHealthPath = (path) => path === "/health" || path === "/api/health";

// Retry-After hint for daily-allowance 429s whose quota RPC returns no
// explicit retry_after: seconds until the next UTC midnight, clamped.
// This is an upper-bound hint, never a promise of restored allowance.
export function dailyRetryAfterSeconds(now = Date.now()) {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.min(86400, Math.max(60, Math.ceil((midnight - now) / 1000)));
}

// Accept a caller-supplied x-request-id only when it is a short safe
// token; anything else is replaced so logs/headers can never carry
// member text, credentials or control characters.
export function requestId(request) {
  const supplied = request.headers.get("x-request-id") || "";
  return /^[A-Za-z0-9._-]{8,64}$/.test(supplied)
    ? supplied
    : crypto.randomUUID();
}
