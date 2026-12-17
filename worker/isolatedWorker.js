// Shared entry wrapper for isolated IFund Workers (image-studio, studio-ai,
// story, agent-question, communications, growth, strategy, managed
// connections, what-if, email-addon billing): uniform GET /health and
// /api/health with the release marker, security headers, x-request-id,
// Allow on 405, additive error codes, Retry-After on 429, and structured
// content-free logs. Handlers keep their own auth/quota/body-cap logic
// unchanged; this layer only shapes transport-level behavior so every
// isolated Worker answers the same way. Nothing here logs prompts,
// captions, tokens or bodies.
import {
  IFUND_WORKER_RELEASE,
  workerJsonHeaders,
  errorCode,
  logWorkerError,
  requestId,
  isHealthPath,
  dailyRetryAfterSeconds,
} from './agents/workerMeta.js';

const STATUS_CODES = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  422: 'unprocessable_entity',
  428: 'precondition_required',
  429: 'rate_limited',
  502: 'upstream_error',
  503: 'service_unavailable',
};

function json(status, payload, extra = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: workerJsonHeaders({ 'content-type': 'application/json; charset=utf-8', ...extra }),
  });
}

function healthResponse(service, health, env, method) {
  if (!['GET', 'HEAD'].includes(method)) {
    return json(405,
      { error: 'Method not allowed.', code: 'method_not_allowed' },
      { allow: 'GET, HEAD' });
  }
  const response = json(200, {
    ok: true,
    service,
    release: IFUND_WORKER_RELEASE,
    ...(health ? health(env) : {}),
  }, { 'cache-control': 'public, max-age=30' });
  return method === 'HEAD'
    ? new Response(null, { status: response.status, headers: response.headers })
    : response;
}

// Add transport headers and, for JSON error bodies that carry no code
// yet, an additive machine-readable code. A 429 without Retry-After gets
// the daily-allowance hint. Success bodies (including generated image
// payloads) are passed through untouched apart from headers, so no large
// body is ever parsed here.
async function decorate(response, id) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(workerJsonHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }
  headers.set('x-request-id', id);
  if (response.status === 429 && !headers.has('retry-after')) {
    headers.set('retry-after', String(dailyRetryAfterSeconds()));
  }
  if (response.status < 400 ||
      !(headers.get('content-type') || '').includes('application/json')) {
    return new Response(response.body, { status: response.status, headers });
  }
  let payload = null;
  try { payload = await response.clone().json(); } catch { payload = null; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      typeof payload.error !== 'string' || payload.code) {
    return new Response(response.body, { status: response.status, headers });
  }
  const code = STATUS_CODES[response.status] || 'error';
  // The rewritten body is longer than the handler's; a copied
  // content-length would truncate it.
  headers.delete('content-length');
  return new Response(JSON.stringify({ ...payload, code }), {
    status: response.status,
    headers,
  });
}

// Only fixed-shape API paths are logged; an arbitrary caller-supplied path
// could carry member text or a token into the logs.
const logPath = (path) =>
  /^[a-z0-9/_-]{1,80}$/i.test(path) ? path : '/other';

async function runWrapped(service, request, env, dispatch) {
  const started = Date.now();
  const id = requestId(request);
  const path = new URL(request.url).pathname;
  let response;
  try {
    response = await dispatch(request, env, path);
  } catch (error) {
    logWorkerError(service, logPath(path), error);
    response = json(503, {
      error: 'Service temporarily unavailable.',
      code: errorCode(error) || 'service_unavailable',
    });
  }
  const decorated = await decorate(response, id);
  if (!isHealthPath(path)) {
    console.log(JSON.stringify({
      event: 'ifund_worker_request',
      service,
      path: logPath(path),
      method: request.method,
      status: decorated.status,
      ms: Date.now() - started,
      request_id: id,
      release: IFUND_WORKER_RELEASE,
    }));
  }
  return decorated;
}

/**
 * routes: { [pathname]: { methods: ['GET'|'POST'...], handler } }
 * health(env): extra boolean-only readiness fields for GET /health.
 */
export function createIsolatedWorker({ service, routes, health }) {
  return {
    fetch(request, env) {
      return runWrapped(service, request, env, async (req, e, path) => {
        if (isHealthPath(path)) return healthResponse(service, health, e, req.method);
        if (!Object.hasOwn(routes, path)) {
          return json(404, { error: 'Not found.', code: 'not_found' });
        }
        if (!routes[path].methods.includes(req.method)) {
          return json(405,
            { error: 'Method not allowed.', code: 'method_not_allowed' },
            { allow: routes[path].methods.join(', ') });
        }
        return routes[path].handler(req, e);
      });
    },
  };
}

/**
 * Wrap an existing route handler (which owns its own path table) with the
 * uniform transport layer. When health(env) is provided the wrapper
 * answers /health + /api/health itself; when it is omitted the handler's
 * own /health is preserved and /api/health is aliased onto it.
 */
export function createWorkerWrapper({ service, handler, health }) {
  return {
    fetch(request, env) {
      return runWrapped(service, request, env, async (req, e, path) => {
        if (isHealthPath(path)) {
          if (health) return healthResponse(service, health, e, req.method);
          if (path === '/api/health') {
            const url = new URL(req.url);
            url.pathname = '/health';
            return handler(new Request(url, req), e);
          }
        }
        return handler(req, e);
      });
    },
  };
}
