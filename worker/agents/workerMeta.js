// Shared release marker, response headers and error shaping for the
// isolated IFund agent Workers (ifund-story-agent, ifund-agent-question)
// and the Pages routes that share their code. Bump the release marker on
// every Worker update so /health and the x-ifund-worker-release header
// prove which bundle is actually serving, without exposing any secret,
// prompt, completion or member data.
export const IFUND_WORKER_RELEASE = "2026.12.16-1";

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
