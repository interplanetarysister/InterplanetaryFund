import { readJsonBody, BodyError } from './bodyLimit.js';
import { authenticatedUser, migrationReady, response } from './reads.js';
import { executiveServiceHeaders } from './executiveCredentials.js';

// Only campaign content may be written. Never accept ownership, balances,
// provider receipts, withdrawal metadata or other privileged fields.
const ALLOWED = new Set([
  'title', 'summary', 'story', 'category', 'goal_amount', 'cover_image_url', 'status',
  'support_types', 'template_style', 'template_params',
]);
const CATEGORIES = new Set([
  'community', 'medical', 'emergency', 'education', 'animals',
  'business', 'creative', 'other', 'environment', 'disaster_relief', 'memorial',
]);
// Support ids, template styles, parameter keys and design choices mirror the
// public contract in apps/web/src/lib/supportNeeds.mjs and
// apps/web/src/lib/campaignTemplates.js and the ifund_campaigns CHECK
// constraints — keep all three in sync. An unknown key rejects the whole
// payload (see validatePayload), so a drift here would block saves.
const SUPPORT_IDS = new Set([
  'money', 'crypto', 'investment', 'financial_help',
  'encouragement', 'social_outreach', 'networking', 'professional_resources',
  'people', 'skills', 'vehicle', 'toiletries', 'furniture', 'groceries',
  'clothing', 'equipment', 'essentials', 'home', 'care', 'learning',
  'community', 'other', 'unspecified',
]);
const TEMPLATE_STYLES = new Set(['clean', 'warm', 'cosmic', 'bold', 'editorial', 'community']);
const TEMPLATE_PARAM_KEYS = new Set([
  'urgency', 'immediate_need', 'household_size', 'care_for', 'treatment',
  'recovery_milestone', 'place', 'beneficiary_group', 'volunteers_needed',
  'program', 'institution', 'term', 'funding_use', 'animal_name', 'species',
  'shelter_or_rescue', 'care_type', 'business_stage', 'use_of_funds',
  'product_or_service', 'medium', 'project_timeline', 'rewards_offered',
  'project_site', 'impact_metric_label', 'impact_metric_value', 'timeline',
  'disaster_type', 'phase', 'affected_area', 'honoree_name', 'service_or_costs',
  'family_support_note', 'goal_kind', 'success_looks_like',
]);
const TEMPLATE_CHOICE_IDS = new Set([
  'hero_emphasis', 'timeline', 'volunteer_callout', 'funding_layout',
  'profile_card', 'milestones', 'rewards', 'impact_strip', 'phase',
  'tribute_quote', 'hero_style',
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 32_768;
const SELECT = 'id,owner_id,title,summary,story,category,goal_amount,cover_image_url,status,support_types,template_style,template_params,created_at,updated_at';

function validTemplateParams(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (JSON.stringify(value).length > 8000) return false;
  for (const [key, item] of Object.entries(value)) {
    if (key === 'grocery_list') {
      if (typeof item !== 'string' || item.length > 500) return false;
      continue;
    }
    if (key === 'design_choice') {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
      for (const [choiceId, optionId] of Object.entries(item)) {
        if (!TEMPLATE_CHOICE_IDS.has(choiceId) ||
            typeof optionId !== 'string' || !optionId || optionId.length > 40) return false;
      }
      continue;
    }
    if (!TEMPLATE_PARAM_KEYS.has(key)) return false;
    if (typeof item === 'string') {
      if (item.length > 500) return false;
    } else if (typeof item === 'number') {
      if (!Number.isSafeInteger(item) || item < 1 || item > 99) return false;
    } else if (typeof item === 'boolean') {
      // yes/no parameter.
    } else if (Array.isArray(item)) {
      if (item.length > 3 ||
          item.some((entry) => typeof entry !== 'string' || !entry || entry.length > 60)) return false;
    } else return false;
  }
  return true;
}

function validatePayload(raw, isCreate) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Object.keys(raw).length === 0 ||
      Object.keys(raw).some((key) => !ALLOWED.has(key))) return null;
  const data = {};
  for (const field of ['title', 'summary', 'story', 'cover_image_url']) {
    if (Object.hasOwn(raw, field)) {
      if (typeof raw[field] !== 'string') return null;
      const max = field === 'story' ? 15_000 :
        field === 'cover_image_url' ? 2_048 :
        field === 'summary' ? 600 : 120;
      if (raw[field].length > max) return null;
      data[field] = raw[field].trim();
    }
  }
  if (Object.hasOwn(raw, 'category')) {
    if (typeof raw.category !== 'string' || !CATEGORIES.has(raw.category)) return null;
    data.category = raw.category;
  }
  if (Object.hasOwn(raw, 'status')) {
    if (raw.status !== 'draft' && raw.status !== 'active') return null;
    data.status = raw.status;
  }
  if (Object.hasOwn(raw, 'goal_amount')) {
    const value = raw.goal_amount;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const str = String(value);
    if (!/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(str)) return null;
    const amount = Number(str);
    if (!Number.isFinite(amount)) return null;
    data.goal_amount = amount;
  }
  if (Object.hasOwn(raw, 'support_types')) {
    const value = raw.support_types;
    if (!Array.isArray(value) || value.length > 3 ||
        value.some((id) => typeof id !== 'string' || !SUPPORT_IDS.has(id)) ||
        (value.includes('unspecified') && value.length > 1) ||
        new Set(value).size !== value.length) return null;
    data.support_types = [...value];
  }
  if (Object.hasOwn(raw, 'template_style')) {
    if (raw.template_style !== null &&
        (typeof raw.template_style !== 'string' || !TEMPLATE_STYLES.has(raw.template_style))) return null;
    data.template_style = raw.template_style;
  }
  if (Object.hasOwn(raw, 'template_params')) {
    if (!validTemplateParams(raw.template_params)) return null;
    data.template_params = raw.template_params;
  }
  if (Object.hasOwn(data, 'cover_image_url') && data.cover_image_url) {
    try {
      const url = new URL(data.cover_image_url);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    } catch { return null; }
  }
  if (isCreate) data.status ??= 'draft';
  // A publish transition always supplies a complete, validated payload.
  if (data.status === 'active' &&
    (!data.title || !data.story ||
      !data.goal_amount || data.goal_amount <= 0)) return null;
  return data;
}
function apiHeaders(env, account) {
  // Executive-agent principal: service-role transport, but ownership is
  // forced to the credential's subject account below and the same field
  // allowlist applies. Member path keeps the user's own JWT + RLS.
  if (account.exec) return executiveServiceHeaders(env, {
    Prefer: 'return=representation',
  });
  return {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
    Authorization: 'Bearer ' + account.jwt,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
}

/** Write as verified user through Supabase RLS; never use service_role. */
export async function routeCampaignWrite(request, env, fetcher = fetch, principal = null) {
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method))
    return response(405, { error: 'Method not allowed.' });
  if (!migrationReady(env))
    return response(503, { error: 'Independent migration API not enabled.' });
  const pathname = new URL(request.url).pathname;
  const create = pathname === '/api/campaigns' && request.method === 'POST';
  const updateMatch = /^\/api\/campaigns\/([^/]+)$/.exec(pathname);
  if (!create && !(['PATCH', 'DELETE'].includes(request.method) && updateMatch))
    return response(pathname === '/api/campaigns' ? 405 : 404, {
      error: pathname === '/api/campaigns' ? 'Method not allowed.' : 'Not found.',
    });
  if (updateMatch && !UUID.test(updateMatch[1]))
    return response(400, { error: 'Invalid campaign ID.' });
  if (request.method !== 'DELETE' && !/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type') || ''))
    return response(415, { error: 'JSON request body required.' });
  if (request.method !== 'DELETE' && Number(request.headers.get('content-length')) > MAX_BYTES)
    return response(413, { error: 'Request too large.' });
  try {
    const account = principal || await authenticatedUser(request, env, fetcher);
    if (!account) return response(401, { error: 'Sign in to save a campaign.' });
    // Executive credentials draft only: no deletion, and no publish
    // transition — going live stays a human go-ahead.
    if (account.exec && request.method === 'DELETE') return response(403, { error: 'Executive credentials cannot delete campaigns.' });
    const deleting = request.method === 'DELETE';
    let campaign;
    if (!deleting) {
      const body = await readJsonBody(request, MAX_BYTES);
      campaign = validatePayload(body, create);
      if (account.exec && campaign?.status === 'active')
        return response(403, { error: 'Executive credentials save drafts only; publishing needs a human go-ahead.' });
      if (!campaign)
        return response(422, { error: 'Invalid or incomplete campaign fields.' });
      if (create) campaign.owner_id = account.uid;
    }
    const query = new URLSearchParams({ select: SELECT });
    if (updateMatch) {
      query.set('id', 'eq.' + updateMatch[1]);
      query.set('owner_id', 'eq.' + account.uid);
      // Executive credentials edit drafts only, never a live campaign.
      if (account.exec && !deleting) query.set('status', 'eq.draft');
      // Deletion is restricted to empty/draft records; published campaigns
      // can have donors and must enter a separate audited archive workflow.
      if (deleting) query.set('status', 'eq.draft');
    }
    const upstream = await fetcher(env.SUPABASE_URL + '/rest/v1/ifund_campaigns?' + query, {
      method: create ? 'POST' : deleting ? 'DELETE' : 'PATCH',
      headers: apiHeaders(env, account),
      ...(deleting ? {} : { body: JSON.stringify(campaign) }),
    });
    if (!upstream.ok) return response(503, { error: 'Campaign save unavailable.' });
    const rows = await upstream.json();
    if (!Array.isArray(rows))
      return response(503, { error: 'Campaign save unavailable.' });
    if (!rows.length)
      return response(404, { error: 'Campaign not found or not editable.' });
    const saved = rows[0];
    if (rows.length !== 1 || saved?.owner_id !== account.uid ||
        (updateMatch && saved.id?.toLowerCase() !== updateMatch[1].toLowerCase()) ||
        (deleting && saved.status !== 'draft'))
      return response(503, { error: 'Campaign save could not be verified.' });
    if (deleting) return response(200, { id: saved.id, deleted: true });
    return response(create ? 201 : 200, {
      id: saved.id, status: saved.status, updated_at: saved.updated_at,
    });
  } catch (error) {
    if (error instanceof BodyError) return response(error.status, { error: error.message });
    return response(503, { error: 'Campaign save unavailable.' });
  }
}
