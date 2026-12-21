// Scoped executive-agent credentials (2026-12-15).
//
// Purpose: a disclosed AI executive agent (first holder: Hera, handle
// `hera`) acts on IFund through a server-issued, least-privilege bearer
// credential instead of a shared mailbox password or a human session.
// The credential is bound to the agent's own member account
// (subject_user_id); every handler that accepts it forces ownership to
// that account and applies the same field allowlists as the member path.
//
// Security contract:
// - Plaintext tokens exist exactly once: in the super_admin issuance
//   response. Only a SHA-256 hash + a short lookup prefix are stored.
//   Tokens are never logged, never written to files, never echoed in
//   errors or audit rows.
// - Scopes are an allowlist, enforced here AND by a database CHECK
//   constraint. Owner directive 2026-12-15: every executive agent holds
//   the IFund `admin` role (never super_admin) via the `admin:access`
//   scope, with no credential expiration. There is still deliberately
//   no payout, payment, or financial scope, and issuance of anything
//   outside the allowlist is rejected before any row is written. Admin
//   access does not enable payout execution.
// - Authorization is fail-closed and atomic in the database
//   (ifund_exec_credential_authorize): hash match, expiry, revocation,
//   scope, and the per-credential rate limit are checked under a row
//   lock, and an audit row is written for every attempt, allowed or not.
// - An executive token presented to any route outside the route->scope
//   map below is rejected with 403 before dispatch, so admin, payout,
//   payment, OAuth, and account endpoints are unreachable with it.
// - Existing member JWT auth is untouched: requests without an
//   executive token follow the exact previous paths.

import { readJsonBody, BodyError } from './bodyLimit.js';
import { authenticatedStudioUser, authenticatedUser, response, executiveServiceHeaders, executiveReady } from './reads.js';

export { executiveServiceHeaders, executiveReady } from './reads.js';

export const EXECUTIVE_SCOPES = Object.freeze([
  'campaign:draft',
  'campaign:create',
  'campaign:update',
  'story:generate',
  'media:generate',
  'social:draft',
  'social:post',
  'profile:avatar',
  'agent:chat',
  'agent:executor',
  'admin:access',
]);
const SCOPE_SET = new Set(EXECUTIVE_SCOPES);

// User-issued agent social-post credentials (owner directive 2026-12-18):
// a user authorizes the platform agents (ZENITH + specialists) to post on
// the IFund feed on their behalf, authored as the user. Restricted scope
// set only — never admin/payout/payment/campaign/profile/chat/media.
// media:generate is excluded because credential principals bypass member
// AI quota metering. Enforced again by DB CHECK constraint.
export const USER_AGENT_SCOPES = Object.freeze([
  'social:post', 'social:draft', 'agent:executor',
]);
const USER_AGENT_SCOPE_SET = new Set(USER_AGENT_SCOPES);
export const PLATFORM_AGENTS = Object.freeze([
  'nexus', 'story', 'echo', 'polaris', 'orbit',
  'forge', 'pulse', 'link', 'reach', 'discover',
]);

// Token shape: ifund_exec_<12-char prefix>_<43-char base64url secret>.
// The prefix is a non-secret lookup key; the secret is 32 random bytes.
export const EXECUTIVE_TOKEN_PATTERN =
  /^ifund_exec_([A-Za-z0-9]{12})_([A-Za-z0-9_-]{43})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[A-Za-z0-9_-]{3,32}$/;

export function bearerToken(request) {
  const value = request.headers.get('authorization') || '';
  return value.startsWith('Bearer ') ? value.slice(7) : null;
}

/** True when the request presents an executive-agent credential. */
export function hasExecutiveToken(request) {
  const token = bearerToken(request);
  return typeof token === 'string' && token.startsWith('ifund_exec_');
}

export function parseExecutiveToken(token) {
  const match = EXECUTIVE_TOKEN_PATTERN.exec(token || '');
  return match ? { prefix: match[1] } : null;
}

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export async function hashExecutiveToken(token) {
  const digest = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Mint a fresh token. The plaintext is returned to the caller once. */
export async function mintExecutiveToken() {
  const prefixBytes = crypto.getRandomValues(new Uint8Array(9));
  const prefix = base64Url(prefixBytes).replaceAll('-', 'A').replaceAll('_', 'B')
    .slice(0, 12);
  const secret = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const token = `ifund_exec_${prefix}_${secret}`;
  return { token, prefix, tokenHash: await hashExecutiveToken(token) };
}

/**
 * Validate a requested scope list against the allowlist. Returns the
 * normalized list, or null when anything outside the allowlist (admin,
 * payout, financial, unknown, duplicate, empty) is requested.
 */
export function validateExecutiveScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0 ||
      scopes.length > EXECUTIVE_SCOPES.length) return null;
  if (scopes.some((scope) => typeof scope !== 'string' || !SCOPE_SET.has(scope)))
    return null;
  if (new Set(scopes).size !== scopes.length) return null;
  return [...scopes];
}


/** Validate scopes for a user_agent credential against its restricted set. */
export function validateUserAgentScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0 ||
      scopes.length > USER_AGENT_SCOPES.length) return null;
  if (scopes.some((scope) => typeof scope !== 'string' ||
      !USER_AGENT_SCOPE_SET.has(scope))) return null;
  if (new Set(scopes).size !== scopes.length) return null;
  return [...scopes];
}

/**
 * Authorize one executive-token request for one scope. The database RPC
 * performs the hash/expiry/revocation/scope/rate-limit checks atomically
 * and writes the audit row. Returns { principal } on success or
 * { response } with 401 (invalid/expired/revoked), 403 (scope),
 * 429 (rate limit), or 503 (not configured / unavailable).
 */
export async function authorizeExecutive(request, env, scope, fetcher = fetch) {
  if (!SCOPE_SET.has(scope))
    return { response: response(403, { error: 'Executive credential scope not allowed.' }) };
  const parsed = parseExecutiveToken(bearerToken(request));
  if (!parsed)
    return { response: response(401, { error: 'Executive credential is invalid.' }) };
  if (!executiveReady(env))
    return { response: response(503, { error: 'Executive credentials are not configured.' }) };
  const url = new URL(request.url);
  let result;
  try {
    result = await fetcher(
      env.SUPABASE_URL + '/rest/v1/rpc/ifund_exec_credential_authorize', {
        method: 'POST',
        headers: executiveServiceHeaders(env),
        body: JSON.stringify({
          p_prefix: parsed.prefix,
          p_token_hash: await hashExecutiveToken(bearerToken(request)),
          p_scope: scope,
          p_route: url.pathname,
          p_method: request.method,
        }),
        signal: AbortSignal.timeout(10000),
      });
  } catch {
    return { response: response(503, { error: 'Executive credential check unavailable.' }) };
  }
  if (!result.ok)
    return { response: response(503, { error: 'Executive credential check unavailable.' }) };
  const verdict = await result.json().catch(() => null);
  if (!verdict || typeof verdict !== 'object')
    return { response: response(503, { error: 'Executive credential check unavailable.' }) };
  if (verdict.allowed !== true) {
    const status = [401, 403, 429].includes(verdict.status) ? verdict.status : 401;
    const error = status === 403
      ? 'Executive credential does not include the required scope.'
      : status === 429
        ? 'Executive credential rate limit reached. Try again later.'
        : 'Executive credential is invalid, expired, or revoked.';
    return { response: response(status, { error }) };
  }
  if (!UUID.test(verdict.subject_user_id || '') || !UUID.test(verdict.credential_id || ''))
    return { response: response(503, { error: 'Executive credential check unavailable.' }) };
  return {
    principal: {
      uid: verdict.subject_user_id,
      jwt: null,
      exec: true,
      credentialId: verdict.credential_id,
      agentHandle: typeof verdict.agent_handle === 'string' ? verdict.agent_handle : null,
      credentialKind: verdict.credential_kind === 'user_agent' ? 'user_agent' : 'executive',
      userAgent: verdict.credential_kind === 'user_agent',
      // Only executive credentials carry admin; a user_agent credential
      // is a plain member principal even though it shares the table.
      role: verdict.credential_kind !== 'user_agent' && verdict.role === 'admin'
        ? 'admin' : null,
      scopes: Array.isArray(verdict.scopes) ? verdict.scopes : [scope],
    },
  };
}

/**
 * Route -> required scope map for executive tokens. Anything not listed
 * here is unreachable with an executive credential (403 before dispatch),
 * including every admin, payout, payment, OAuth, and account route.
 * External social posting is deliberately absent: social:post covers the
 * on-platform community post, while external posts stay behind the
 * human-approved draft queue (social:draft) per the go-ahead rules.
 */
export function executiveScopeForRoute(method, pathname) {
  if (method === 'POST' && pathname === '/api/campaigns') return 'campaign:create';
  if (method === 'POST' && /^\/api\/campaigns\/[a-f0-9-]+\/updates$/i.test(pathname)) return 'campaign:update';
  if (method === 'PATCH' && /^\/api\/campaigns\/[^/]+$/.test(pathname)) return 'campaign:draft';
  if (method === 'GET' && (pathname === '/api/campaigns/mine' ||
      /^\/api\/campaigns\/[a-f0-9-]+\/draft$/i.test(pathname))) return 'campaign:draft';
  if (method === 'POST' && pathname === '/api/agents/story/drafts') return 'story:generate';
  if (method === 'POST' && pathname === '/api/ai/images/generate') return 'media:generate';
  if (method === 'POST' && pathname === '/api/publish/drafts') return 'social:draft';
  if (method === 'POST' && pathname === '/api/community/posts') return 'social:post';
  if ((method === 'PUT' || method === 'DELETE') && pathname === '/api/profile/avatar')
    return 'profile:avatar';
  if (method === 'POST' && pathname === '/api/agents/team/question') return 'agent:chat';
  if (method === 'POST' && pathname === '/api/executive-agent/executor') return 'agent:executor';
  // Admin operations (owner directive 2026-12-15): executive agents are
  // IFund admins. Credential issuance itself, payout, payment, OAuth,
  // and account routes stay unmapped and therefore unreachable.
  if (pathname.startsWith('/api/executive/')) return 'admin:access';
  return null;
}

/**
 * Guard for the shared Worker router. Returns null when the request does
 * not carry an executive token (member path unchanged), { response } when
 * the token must be rejected, or { principal, scope } when authorized.
 */
export async function guardExecutiveToken(request, env, fetcher = fetch) {
  if (!hasExecutiveToken(request)) return null;
  const scope = executiveScopeForRoute(
    request.method, new URL(request.url).pathname);
  if (!scope)
    return { response: response(403, {
      error: 'Executive credentials cannot access this endpoint.' }) };
  const verdict = await authorizeExecutive(request, env, scope, fetcher);
  return verdict.response ? verdict : { principal: verdict.principal, scope };
}

// ---------------------------------------------------------------------------
// super_admin-only issuance / list / revoke / rotate.
// POST   /api/admin/executive-credentials            issue (token shown once)
// GET    /api/admin/executive-credentials            list (metadata only)
// POST   /api/admin/executive-credentials/:id/revoke
// POST   /api/admin/executive-credentials/:id/rotate (new token shown once)
// ---------------------------------------------------------------------------

const CREDENTIAL_SELECT =
  'id,agent_handle,subject_user_id,token_prefix,scopes,role,credential_kind,rate_limit_per_hour,' +
  'expires_at,revoked_at,revoke_reason,rotated_from_id,created_by,created_at,last_used_at';

async function serviceRequest(env, fetcher, path, init = {}) {
  const result = await fetcher(env.SUPABASE_URL + '/rest/v1/' + path, {
    ...init,
    headers: executiveServiceHeaders(env, init.headers || {}),
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) return null;
  return result.json().catch(() => null);
}

async function resolveSubject(env, fetcher, body) {
  if (UUID.test(body.subject_user_id || '')) {
    const rows = await serviceRequest(env, fetcher,
      'ifund_profiles?select=id,handle&id=eq.' + body.subject_user_id + '&limit=1');
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  }
  if (typeof body.agent_handle === 'string' && HANDLE.test(body.agent_handle)) {
    const rows = await serviceRequest(env, fetcher,
      'ifund_profiles?select=id,handle&handle=eq.' +
      encodeURIComponent(body.agent_handle) + '&limit=1');
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  }
  return null;
}

function validateIssuance(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const allowed = ['agent_handle', 'subject_user_id', 'scopes',
    'expires_in_days', 'rate_limit_per_hour'];
  if (Object.keys(body).some((key) => !allowed.includes(key))) return null;
  const scopes = validateExecutiveScopes(body.scopes);
  if (!scopes) return null;
  // No expiration by default (owner directive 2026-12-15): omit
  // expires_in_days or pass null for a non-expiring credential.
  const days = body.expires_in_days ?? null;
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) return null;
  const rate = body.rate_limit_per_hour ?? 120;
  if (!Number.isInteger(rate) || rate < 1 || rate > 1000) return null;
  return { scopes, days, rate };
}

async function insertCredential(env, fetcher, { subject, scopes, days, rate, createdBy, rotatedFromId, kind = 'executive', agentHandle = null }) {
  const minted = await mintExecutiveToken();
  const rows = await serviceRequest(env, fetcher,
    'ifund_executive_credentials?select=' + CREDENTIAL_SELECT, {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        agent_handle: agentHandle || subject.handle,
        subject_user_id: subject.id,
        token_prefix: minted.prefix,
        token_hash: minted.tokenHash,
        scopes,
        rate_limit_per_hour: rate,
        expires_at: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(),
        role: kind === 'user_agent' ? 'member' : 'admin',
        credential_kind: kind,
        created_by: createdBy,
        rotated_from_id: rotatedFromId || null,
      }),
    });
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  // The plaintext leaves the server exactly here, once, to the
  // super_admin who requested issuance. It is never stored or logged.
  return { credential: rows[0], token: minted.token };
}

export async function routeExecutiveCredentialAdmin(request, env, fetcher = fetch) {
  const pathname = new URL(request.url).pathname;
  const revokeMatch = /^\/api\/admin\/executive-credentials\/([^/]+)\/revoke$/.exec(pathname);
  const rotateMatch = /^\/api\/admin\/executive-credentials\/([^/]+)\/rotate$/.exec(pathname);
  const isCollection = pathname === '/api/admin/executive-credentials';
  if (!isCollection && !revokeMatch && !rotateMatch)
    return response(404, { error: 'Not found.' });
  if (hasExecutiveToken(request))
    return response(403, { error: 'Executive credentials cannot access this endpoint.' });
  if (!executiveReady(env))
    return response(503, { error: 'Executive credentials are not configured.' });
  let admin;
  try {
    admin = await authenticatedStudioUser(request, env, fetcher);
  } catch {
    return response(503, { error: 'Administrator verification unavailable.' });
  }
  if (!admin) return response(401, { error: 'Sign in as the super administrator.' });
  if (admin.role !== 'super_admin')
    return response(403, { error: 'Verified super-administrator access required.' });

  try {
    if (isCollection && request.method === 'GET') {
      const rows = await serviceRequest(env, fetcher,
        'ifund_executive_credentials?select=' + CREDENTIAL_SELECT +
        '&order=created_at.desc&limit=100');
      if (!Array.isArray(rows))
        return response(503, { error: 'Executive credentials unavailable.' });
      return response(200, { credentials: rows });
    }
    if (request.method !== 'POST')
      return response(405, { error: 'Method not allowed.' });

    if (isCollection) {
      const body = await readJsonBody(request, 4096);
      const issuance = validateIssuance(body);
      if (!issuance)
        return response(422, {
          error: 'Choose an agent, allowlisted scopes, an optional expiry in days (omit for no expiration), and a rate limit of 1–1000 per hour. Payout and financial scopes do not exist.' });
      const subject = await resolveSubject(env, fetcher, body);
      if (!subject?.id || !subject.handle)
        return response(422, { error: 'No member profile matches that agent handle or subject.' });
      const issued = await insertCredential(env, fetcher, {
        subject, ...issuance, createdBy: admin.uid, rotatedFromId: null });
      if (!issued)
        return response(503, { error: 'Executive credential could not be issued.' });
      return response(201, {
        ...issued.credential,
        token: issued.token,
        token_notice: 'Shown once. Save it in 1Password / secure entry now; it cannot be retrieved again.',
      });
    }

    const targetId = (revokeMatch || rotateMatch)[1];
    if (!UUID.test(targetId))
      return response(400, { error: 'Invalid credential ID.' });
    const existing = await serviceRequest(env, fetcher,
      'ifund_executive_credentials?select=' + CREDENTIAL_SELECT +
      '&id=eq.' + targetId + '&limit=1');
    if (!Array.isArray(existing) || existing.length !== 1)
      return response(404, { error: 'Executive credential not found.' });
    const current = existing[0];

    if (revokeMatch) {
      const body = await readJsonBody(request, 1024).catch(() => ({}));
      const reason = typeof body?.reason === 'string'
        ? body.reason.trim().slice(0, 200) : null;
      const rows = await serviceRequest(env, fetcher,
        'ifund_executive_credentials?select=' + CREDENTIAL_SELECT +
        '&id=eq.' + targetId + '&revoked_at=is.null', {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            revoked_at: new Date().toISOString(),
            revoke_reason: reason || 'revoked by super_admin',
          }),
        });
      if (!Array.isArray(rows))
        return response(503, { error: 'Executive credential could not be revoked.' });
      return response(200, { credential: rows[0] || current, revoked: true });
    }

    // Rotate: mint a successor with identical scopes/limits, record the
    // lineage, then revoke the predecessor. If revocation fails the new
    // credential is revoked again so rotation never leaves two live.
    if (current.revoked_at)
      return response(409, { error: 'A revoked credential cannot be rotated. Issue a new one.' });
    const days = current.expires_at === null ? null : Math.max(1, Math.min(3650,
      Math.ceil((Date.parse(current.expires_at) - Date.now()) / 86_400_000) || 30));
    const issued = await insertCredential(env, fetcher, {
      subject: { id: current.subject_user_id, handle: current.agent_handle },
      scopes: current.scopes,
      days,
      rate: current.rate_limit_per_hour,
      createdBy: admin.uid,
      rotatedFromId: current.id,
    });
    if (!issued)
      return response(503, { error: 'Executive credential could not be rotated.' });
    const revoked = await serviceRequest(env, fetcher,
      'ifund_executive_credentials?id=eq.' + current.id + '&revoked_at=is.null', {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          revoked_at: new Date().toISOString(),
          revoke_reason: 'rotated',
        }),
      });
    if (!Array.isArray(revoked) || revoked.length !== 1) {
      await serviceRequest(env, fetcher,
        'ifund_executive_credentials?id=eq.' + issued.credential.id, {
          method: 'PATCH',
          body: JSON.stringify({
            revoked_at: new Date().toISOString(),
            revoke_reason: 'rotation rollback',
          }),
        }).catch(() => null);
      return response(503, { error: 'Rotation could not be completed; no new credential is live.' });
    }
    return response(201, {
      ...issued.credential,
      token: issued.token,
      token_notice: 'Shown once. Save it in 1Password / secure entry now; it cannot be retrieved again.',
    });
  } catch (error) {
    if (error instanceof BodyError)
      return response(error.status, { error: error.message });
    return response(503, { error: 'Executive credentials unavailable.' });
  }
}

// ---------------------------------------------------------------------------
// User-issued agent social-post credentials (2026-12-18).
// POST /api/agent-credentials              issue own (token shown once)
// GET  /api/agent-credentials              list own (metadata only)
// POST /api/agent-credentials/:id/revoke   revoke own
// Subject and creator are forced to the signed-in user; posts made with
// the credential are authored as that user. Automated posting is a
// subscriber feature: social:post is only included when the authoritative
// entitlement resolver says auto_post is eligible; free users receive a
// draft-only credential (social:draft + agent:executor), fail-closed.
// ---------------------------------------------------------------------------

async function autoPostEligible(env, fetcher, account) {
  try {
    const result = await fetcher(
      env.SUPABASE_URL + '/rest/v1/rpc/ifund_resolve_access', {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_PUBLISHABLE_KEY,
          authorization: 'Bearer ' + account.jwt,
          'content-type': 'application/json',
        },
        body: '{}',
        signal: AbortSignal.timeout(10000),
      });
    if (!result.ok) return false;
    const access = await result.json().catch(() => null);
    return access?.features?.auto_post === true;
  } catch {
    return false;
  }
}

export async function routeUserAgentCredentials(request, env, fetcher = fetch) {
  const pathname = new URL(request.url).pathname;
  const revokeMatch = /^\/api\/agent-credentials\/([^/]+)\/revoke$/.exec(pathname);
  const isCollection = pathname === '/api/agent-credentials';
  if (!isCollection && !revokeMatch)
    return response(404, { error: 'Not found.' });
  if (hasExecutiveToken(request))
    return response(403, { error: 'Agent credentials cannot manage credentials. Sign in as yourself.' });
  if (!executiveReady(env))
    return response(503, { error: 'Agent credentials are not configured.' });
  let account;
  try {
    account = await authenticatedUser(request, env, fetcher);
  } catch {
    return response(503, { error: 'Sign-in verification unavailable.' });
  }
  if (!account) return response(401, { error: 'Sign in to manage agent posting.' });

  try {
    if (isCollection && request.method === 'GET') {
      const rows = await serviceRequest(env, fetcher,
        'ifund_executive_credentials?select=' + CREDENTIAL_SELECT +
        '&credential_kind=eq.user_agent&subject_user_id=eq.' + account.uid +
        '&order=created_at.desc&limit=50');
      if (!Array.isArray(rows))
        return response(503, { error: 'Agent credentials unavailable.' });
      return response(200, {
        credentials: rows,
        auto_post_eligible: await autoPostEligible(env, fetcher, account),
      });
    }
    if (request.method !== 'POST')
      return response(405, { error: 'Method not allowed.' });

    if (isCollection) {
      const body = await readJsonBody(request, 2048);
      if (!body || typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).some((key) => !['agent_handle', 'scopes',
            'expires_in_days', 'rate_limit_per_hour'].includes(key)))
        return response(422, { error: 'Choose an agent, an expiry of 1–90 days, and a rate limit of 1–120 per hour.' });
      const agentHandle = body.agent_handle ?? 'nexus';
      if (!PLATFORM_AGENTS.includes(agentHandle))
        return response(422, { error: 'Choose a platform agent (ZENITH covers the whole team).' });
      const days = body.expires_in_days ?? 30;
      if (!Number.isInteger(days) || days < 1 || days > 90)
        return response(422, { error: 'Expiry must be 1–90 days for agent posting credentials.' });
      const rate = body.rate_limit_per_hour ?? 60;
      if (!Number.isInteger(rate) || rate < 1 || rate > 120)
        return response(422, { error: 'Rate limit must be 1–120 per hour.' });
      const eligible = await autoPostEligible(env, fetcher, account);
      let scopes = body.scopes === undefined
        ? (eligible ? [...USER_AGENT_SCOPES] : ['social:draft', 'agent:executor'])
        : validateUserAgentScopes(body.scopes);
      if (!scopes)
        return response(422, { error: 'Agent posting scopes are limited to social:post, social:draft, and agent:executor.' });
      if (!eligible && scopes.includes('social:post'))
        return response(403, {
          error: 'Automated posting is a Premium feature. Free accounts can issue a draft-only credential; agents prepare drafts for your approval.',
          auto_post_eligible: false,
        });
      const issued = await insertCredential(env, fetcher, {
        subject: { id: account.uid, handle: agentHandle },
        agentHandle, scopes, days, rate,
        createdBy: account.uid, rotatedFromId: null, kind: 'user_agent',
      });
      if (!issued)
        return response(503, { error: 'Agent credential could not be issued.' });
      return response(201, {
        ...issued.credential,
        token: issued.token,
        auto_post_eligible: eligible,
        token_notice: 'Shown once. Save it in your password manager now; it cannot be retrieved again. Posts made with it appear on the IFund feed as you.',
      });
    }

    const targetId = revokeMatch[1];
    if (!UUID.test(targetId))
      return response(400, { error: 'Invalid credential ID.' });
    const rows = await serviceRequest(env, fetcher,
      'ifund_executive_credentials?select=' + CREDENTIAL_SELECT +
      '&id=eq.' + targetId + '&credential_kind=eq.user_agent' +
      '&subject_user_id=eq.' + account.uid + '&revoked_at=is.null', {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          revoked_at: new Date().toISOString(),
          revoke_reason: 'revoked by owner',
        }),
      });
    if (!Array.isArray(rows))
      return response(503, { error: 'Agent credential could not be revoked.' });
    if (rows.length !== 1)
      return response(404, { error: 'Active agent credential not found.' });
    return response(200, { credential: rows[0], revoked: true });
  } catch (error) {
    if (error instanceof BodyError)
      return response(error.status, { error: error.message });
    return response(503, { error: 'Agent credentials unavailable.' });
  }
}
