// Shared entry wrapper for isolated IFund Workers reached only through
// Pages service bindings (ifund-image-studio, ifund-studio-ai): uniform
// GET /health with the release marker, security headers, x-request-id,
// Allow on 405, additive error codes, and structured content-free logs.
// Handlers keep their own auth/quota/body-cap logic unchanged; this layer
// only shapes transport-level behavior so every isolated Worker answers
// the same way. Nothing here logs prompts, captions, tokens or bodies.
import {
  IFUND_WORKER_RELEASE,
  workerJsonHeaders,
  errorCode,
  logWorkerError,
  requestId,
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

// Add transport headers and, for JSON error bodies that carry no code
// yet, an additive machine-readable code. Success bodies (including
// generated image payloads) are passed through untouched apart from
// headers, so no large body is ever parsed here.
async function decorate(response, id) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(workerJsonHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }
  headers.set('x-request-id', id);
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

/**
 * routes: { [pathname]: { methods: ['GET'|'POST'...], handler } }
 * health(env): extra boolean-only readiness fields for GET /health.
 */
export function createIsolatedWorker({ service, routes, health }) {
  return {
    async fetch(request, env) {
      const started = Date.now();
      const id = requestId(request);
      const path = new URL(request.url).pathname;
      let response;
      try {
        if (path === '/health') {
          if (!['GET', 'HEAD'].includes(request.method)) {
            response = json(405,
              { error: 'Method not allowed.', code: 'method_not_allowed' },
              { allow: 'GET, HEAD' });
          } else {
            response = json(200, {
              ok: true,
              service,
              release: IFUND_WORKER_RELEASE,
              ...(health ? health(env) : {}),
            }, { 'cache-control': 'public, max-age=30' });
            if (request.method === 'HEAD') {
              response = new Response(null, {
                status: response.status, headers: response.headers,
              });
            }
          }
        } else if (!Object.hasOwn(routes, path)) {
          response = json(404, { error: 'Not found.', code: 'not_found' });
        } else if (!routes[path].methods.includes(request.method)) {
          response = json(405,
            { error: 'Method not allowed.', code: 'method_not_allowed' },
            { allow: routes[path].methods.join(', ') });
        } else {
          response = await routes[path].handler(request, env);
        }
      } catch (error) {
        // Only known route paths are logged; an arbitrary caller-supplied
        // path could carry member text or a token into the logs.
        logWorkerError(service, Object.hasOwn(routes, path) ? path : '/not-found', error);
        response = json(503, {
          error: 'Service temporarily unavailable.',
          code: errorCode(error) || 'service_unavailable',
        });
      }
      const decorated = await decorate(response, id);
      if (path !== '/health') {
        console.log(JSON.stringify({
          event: 'ifund_worker_request',
          service,
          path: Object.hasOwn(routes, path) ? path : '/not-found',
          method: request.method,
          status: decorated.status,
          ms: Date.now() - started,
          request_id: id,
          release: IFUND_WORKER_RELEASE,
        }));
      }
      return decorated;
    },
  };
}
