// Pages/Worker-side access to the ifund-coordination Durable Objects.
// Pages Functions cannot define Durable Object classes; they bind to the
// namespaces exported by the ifund-coordination Worker (IFUND_RATE_LIMITER,
// IFUND_ACTIVITY_ROOM). Every helper fails open / degrades when the binding
// is absent or the free-plan daily limit is exhausted: coordination state is
// ephemeral, Supabase remains canonical, and a DO outage must never break
// campaign, donation, or agent flows.
import { response } from './reads.js';

const stub = (namespace, name) => namespace.get(namespace.idFromName(name));

/** Burst rate limit. Returns {allowed:true} when unconfigured/unavailable. */
export async function checkBurstLimit(env, key, { limit = 60, windowMs = 60000 } = {}) {
  const ns = env?.IFUND_RATE_LIMITER;
  if (!ns || typeof ns.idFromName !== 'function') return { allowed: true, configured: false };
  try {
    const r = await stub(ns, String(key).slice(0, 200)).fetch('https://do/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ limit, windowMs }),
      signal: AbortSignal.timeout(3000),
    });
    const data = await r.json().catch(() => null);
    if (!data || typeof data.allowed !== 'boolean') return { allowed: true, configured: true, degraded: true };
    return { ...data, configured: true };
  } catch {
    return { allowed: true, configured: true, degraded: true };
  }
}

/** Publish a real execution-activity event to a room; never throws. */
export async function publishActivity(env, room, event) {
  const ns = env?.IFUND_ACTIVITY_ROOM;
  if (!ns || typeof ns.idFromName !== 'function') return { published: false, configured: false };
  try {
    const r = await stub(ns, String(room).slice(0, 200)).fetch('https://do/publish', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(3000),
    });
    const data = await r.json().catch(() => null);
    return { published: r.ok && data?.published === true, configured: true, subscribers: data?.subscribers ?? 0 };
  } catch {
    return { published: false, configured: true, degraded: true };
  }
}

/** GET /api/coordination/status — honest binding/DO liveness, no user data. */
export async function routeCoordinationStatus(request, env = {}) {
  if (new URL(request.url).pathname !== '/api/coordination/status') return response(404, { error: 'Not found.' });
  if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
  const rateLimiter = Boolean(env.IFUND_RATE_LIMITER);
  const activityRoom = Boolean(env.IFUND_ACTIVITY_ROOM);
  let probe = null;
  if (rateLimiter) {
    try {
      const r = await stub(env.IFUND_RATE_LIMITER, 'status-probe').fetch('https://do/peek', {
        signal: AbortSignal.timeout(3000),
      });
      probe = r.ok ? 'ok' : 'error';
    } catch { probe = 'unavailable'; }
  }
  return response(200, {
    service: 'ifund-coordination',
    durableObjects: { rateLimiter, activityRoom, probe },
    storage: 'sqlite',
    canonicalStore: 'supabase',
    note: 'Ephemeral coordination only; no ledger, payment, or donor data.',
  });
}
