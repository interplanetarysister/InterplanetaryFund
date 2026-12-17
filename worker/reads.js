const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

/** Build a sanitized JSON response without leaking upstream secrets. */
export function response(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

/** Convert an upstream authorization-state failure into a fail-closed response. */
export function accountGuardResponse(account) {
  if (account?.accountError) return response(503, { error: 'Administrator verification unavailable.' });
  return null;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Require independent migration-preview enablement and public Supabase configuration. */
export function migrationReady(env) {
  return env?.MIGRATION_API_PREVIEW === 'enabled' &&
    /^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(env?.SUPABASE_URL || '') &&
    typeof env?.SUPABASE_PUBLISHABLE_KEY === 'string' &&
    env.SUPABASE_PUBLISHABLE_KEY.length > 0;
}

function providerHeaders(env, jwt) {
  // Modern sb_publishable_ keys are API identifiers, NOT bearer JWTs.
  // Anonymous reads use only apikey. User-scoped reads forward the verified JWT.
  const headers = {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
    Accept: 'application/json',
  };
  if (jwt) headers.Authorization = 'Bearer ' + jwt;
  return headers;
}

/** Verify the supplied bearer with Supabase Auth; never trust unsigned JWT claims. */
export async function authenticatedUser(request, env, fetcher = fetch) {
  const value = request.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9._~-]+$/.test(value)) return null;
  const jwt = value.slice(7);
  const res = await fetcher(env.SUPABASE_URL + '/auth/v1/user', {
    headers: providerHeaders(env, jwt),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const account = await res.json();
  if (!uuid.test(account?.id || '')) return null;
  const role = typeof account?.app_metadata?.role === 'string' ? account.app_metadata.role : null;
  return { uid: account.id, jwt, role };
}



/** Resolve verified administrator access for admin-only operational endpoints. */
export async function authenticatedAdminUser(request, env, fetcher = fetch) {
  const account = await authenticatedUser(request, env, fetcher);
  if (!account) return null;
  // No redirect option: live 2026-11-30 evidence shows redirect:"manual"
  // on Supabase calls returns a redirect as the response and fails the
  // check, while identical calls without it succeed from this runtime.
  const verified = await fetcher(
    env.SUPABASE_URL + '/rest/v1/rpc/ifund_current_user_is_verified_admin',
    {
      method: 'POST',
      headers: { ...providerHeaders(env, account.jwt), 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!verified.ok) throw new Error('Verified administrator check unavailable.');
  return { ...account, role: (await verified.json()) === true ? 'admin' : null };
}

/** Independent gate for the Website Studio; does not enable migration API routes. */
export function studioReady(env) {
  return env?.IFUND_STUDIO_ENABLED === 'enabled' &&
    /^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(env?.SUPABASE_URL || '') &&
    typeof env?.SUPABASE_PUBLISHABLE_KEY === 'string' &&
    env.SUPABASE_PUBLISHABLE_KEY.length > 0;
}

/** Resolve Studio access through protected app_metadata or the verified-admin RPC. */
export async function authenticatedStudioUser(request, env, fetcher = fetch) {
  const account = await authenticatedUser(request, env, fetcher);
  if (!account) return null;
  if (account.accountError) return { ...account, role: null };
  const verified = await fetcher(
    env.SUPABASE_URL + '/rest/v1/rpc/ifund_current_user_is_verified_super_admin',
    {
      method: 'POST',
      headers: { ...providerHeaders(env, account.jwt), 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!verified.ok) throw new Error('Verified administrator check unavailable.');
  return { ...account, role: (await verified.json()) === true ? 'super_admin' : null };
}

/** Shared read-only PostgREST request, with user JWT for user-scoped RLS. */
async function readOnly(env, relative, jwt, fetcher, principal = null) {
  const upstream = await fetcher(env.SUPABASE_URL + '/rest/v1/' + relative, {
    method: 'GET',
    headers: principal?.exec
      ? executiveServiceHeaders(env)
      : providerHeaders(env, jwt),
  });
  if (!upstream.ok) return response(503, { error: 'Migration data source unavailable.' });
  return response(200, await upstream.json());
}

/**
 * Ported read subset from Base44 getCommunityFeed, getCampaignDraft and
 * campaign discovery. The preview flag defaults disabled. No financial writes.
 */
export async function routeReadRequest(request, env, fetcher = fetch, principal = null) {
  if (request.method !== 'GET') return response(405, { error: 'Method not allowed.' });
  if (!migrationReady(env)) return response(503, { error: 'Independent migration API not enabled.' });

  const path = new URL(request.url).pathname;
  try {
    if (path === '/api/community/feed') {
      // Match the browser's server-filtered social feed. Raw ifund_posts rows
      // leak owner UUIDs and can bypass the archive moderation visibility gate.
      const upstream = await fetcher(env.SUPABASE_URL + '/rest/v1/rpc/ifund_public_social_feed', {
        method: 'POST',
        headers: {
          ...providerHeaders(env, null),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_before: null, p_before_id: null, p_author: null }),
      });
      if (!upstream.ok) return response(503, { error: 'Community feed unavailable.' });
      const data = await upstream.json();
      if (!Array.isArray(data)) return response(503, { error: 'Invalid community feed response.' });
      return response(200, data);
    }
    if (path === '/api/campaigns/public') {
      return await readOnly(
        env, 'ifund_campaigns?select=id,title,summary,category,goal_amount,cover_image_url,support_types,template_style,template_params,created_at&status=eq.active&order=created_at.desc&limit=30',
        null, fetcher,
      );
    }

    if (path === '/api/campaigns/mine') {
      const member = principal || await authenticatedUser(request, env, fetcher);
      if (!member) return response(401, { error: 'Sign in to view your campaigns.' });
      const params = new URLSearchParams({
        select: 'id,title,summary,category,goal_amount,cover_image_url,support_types,template_style,template_params,status,created_at,updated_at',
        owner_id: 'eq.' + member.uid,
        order: 'created_at.desc',
        limit: '50',
      });
      return await readOnly(env, 'ifund_campaigns?' + params.toString(), member.jwt, fetcher, member);
    }
    const publicMatch = /^\/api\/campaigns\/([a-f0-9-]+)$/i.exec(path);
    if (publicMatch) {
      if (!uuid.test(publicMatch[1])) return response(400, { error: 'Invalid campaign ID.' });
      const params = new URLSearchParams({
        select: 'id,title,summary,story,category,goal_amount,cover_image_url,support_types,template_style,template_params,created_at,updated_at',
        id: 'eq.' + publicMatch[1], status: 'eq.active', limit: '1',
      });
      return await readOnly(env, 'ifund_campaigns?' + params.toString(), null, fetcher);
    }
    const match = /^\/api\/campaigns\/([a-f0-9-]+)\/draft$/i.exec(path);
    if (match) {
      if (!uuid.test(match[1])) return response(400, { error: 'Invalid campaign ID.' });
      const member = principal || await authenticatedUser(request, env, fetcher);
      if (!member) return response(401, { error: 'Sign in to view this draft.' });
      const params = new URLSearchParams({
        select: 'id,title,summary,story,category,goal_amount,cover_image_url,support_types,template_style,template_params,status',
        id: 'eq.' + match[1],
        owner_id: 'eq.' + member.uid,
        limit: '1',
      });
      return await readOnly(env, 'ifund_campaigns?' + params.toString(), member.jwt, fetcher, member);
    }
    return response(404, { error: 'Not found.' });
  } catch {
    return response(503, { error: 'Migration data source unavailable.' });
  }
}

/** Server-side Supabase secret/service key, or null. Never client-visible. */
export function executiveServiceKey(env) {
  const key = env?.SUPABASE_SECRET_KEY || env?.SUPABASE_SERVICE_ROLE_KEY;
  return typeof key === 'string' && key.length >= 10 ? key : null;
}

export function executiveReady(env) {
  return /^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(env?.SUPABASE_URL || '') &&
    executiveServiceKey(env) !== null;
}

/** Service-role PostgREST headers. Server-side only; never sent to clients. */
export function executiveServiceHeaders(env, extra = {}) {
  const key = executiveServiceKey(env);
  const headers = {
    apikey: key,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...extra,
  };
  // Modern sb_secret_* keys are opaque API keys, not JWTs; legacy
  // service_role JWTs must also be supplied as the bearer.
  if (key && !key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;
  return headers;
}
