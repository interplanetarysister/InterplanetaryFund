// Authenticated Zenith geospatial gateway. Identity from Supabase token only;
// campaign ownership checked server-side; quotas fail closed; activity events
// reflect actual execution. Unavailable providers return blocked, not fake data.
import { response } from './reads.js';
import { readJsonBody, BodyError } from './bodyLimit.js';
import { MAP_TOOLS, MAP_COST_POLICY, validateMapInput, publicLocation, haversineKm, validCoordinates } from '../apps/web/src/lib/nexusMaps.mjs';
import { routeGeocodeCity } from './geocodeCity.js';
import { checkBurstLimit, publishActivity } from './coordination.js';
const SUPABASE_URL = 'https://ssibsfmtodgximseeqsv.supabase.co';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function bounded(fetcher, url, init) {
  const r = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) });
  const text = await r.text();
  if (text.length > 262144) throw new Error('oversize');
  return { ok: r.ok, status: r.status, json: text ? JSON.parse(text) : null };
}
export async function routeNexusMaps(request, env = {}, fetcher = fetch) {
  if (new URL(request.url).pathname !== '/api/nexus/maps') return response(404, { error: 'Not found.' });
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
  const requestId = crypto.randomUUID();
  const activity = [];
  const emit = (tool, status, message) => activity.push({ requestId, tool, status, message, timestamp: new Date().toISOString() });
  const done = (status, body) => response(status, { requestId, activity, ...body });
  if (env.SUPABASE_URL !== SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY)
    return done(503, { status: 'blocked', message: 'Map gateway not configured.' });
  let body;
  try { body = await readJsonBody(request, 8192); }
  catch (e) { return done(e instanceof BodyError ? e.status : 400, { status: 'failed', message: 'Invalid request.' }); }
  const tool = body?.tool, input = body?.input ?? {};
  const invalid = validateMapInput(tool, input);
  if (invalid) { emit(tool || 'unknown', 'failed', invalid); return done(400, { status: 'failed', message: invalid }); }
  emit(tool, 'queued', 'Map tool queued');
  const bearer = request.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9._~-]{16,8192}$/.test(bearer)) return done(401, { status: 'blocked', message: 'Sign in required.' });
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: bearer, Accept: 'application/json' };
  let user;
  try {
    const idr = await bounded(fetcher, SUPABASE_URL + '/auth/v1/user', { headers });
    if (!idr.ok || !UUID.test(idr.json?.id || '') || idr.json.is_anonymous) return done(401, { status: 'blocked', message: 'Sign in required.' });
    user = idr.json;
  } catch { return done(503, { status: 'failed', message: 'Identity check unavailable.' }); }
  // Burst guard via Durable Object (fail-open when unbound/exhausted);
  // tier quotas in Supabase remain authoritative.
  const burst = await checkBurstLimit(env, 'nexus-maps:' + user.id, { limit: 60, windowMs: 60000 });
  if (!burst.allowed) { emit(tool, 'blocked', 'Rate limit'); return done(429, { status: 'blocked', message: 'Too many map requests; retry after ' + burst.resetAt + '.' }); }
  emit(tool, 'running', 'Executing ' + tool);
  // Live activity for the owner's room; ephemeral, never blocks execution.
  publishActivity(env, 'user:' + user.id, { requestId, tool, status: 'running', timestamp: new Date().toISOString() }).catch(() => {});
  const meta = MAP_TOOLS.find(t => t.name === tool);
  try {
    if (tool === 'map_capabilities') { emit(tool,'completed','Capabilities listed'); return done(200,{status:'completed',data:{tools:MAP_TOOLS,costPolicy:MAP_COST_POLICY}}); }
    if (tool === 'map_provider_status') { emit(tool,'completed','Provider status reported'); return done(200,{status:'completed',data:{geocodeCity:env.IFUND_GEOCODE_ENABLED==='enabled'?'enabled_city_only':'disabled',discovery:'unavailable',routing:'unavailable',attribution:'© OpenStreetMap contributors',costPolicy:MAP_COST_POLICY}}); }
    if (tool === 'map_location_verify') {
      const ok = validCoordinates(input.location);
      emit(tool, ok?'completed':'failed', ok?'Coordinates valid':'Coordinates invalid');
      return done(ok?200:400,{status:ok?'completed':'failed',data:{coordinatesValid:ok,legitimacyVerified:false,note:'Address/coordinate resolution does not verify a campaign.'}});
    }
    if (tool === 'map_geocode') {
      const city = String(input.address || input.city || '').trim();
      if (!city || /\d/.test(city)) { emit(tool,'blocked','City only'); return done(400,{status:'blocked',message:'City name only; street addresses are not geocoded.'}); }
      const sub = new Request('https://interplanetaryfund.com/api/geocode/city',{method:'POST',headers:{Authorization:bearer,'content-type':'application/json'},body:JSON.stringify({city})});
      const r = await routeGeocodeCity(sub, env, fetcher);
      const data = await r.json().catch(()=>null);
      emit(tool, r.ok?'completed':'blocked', r.ok?'City resolved approximately':'City lookup unavailable');
      return done(r.status,{status:r.ok?'completed':'blocked',data,message:r.ok?undefined:data?.error});
    }
    if (tool === 'map_campaigns') {
      const q = new URLSearchParams({select:'id,title,category,status,map_opt_in,public_location_label,map_latitude,map_longitude',status:'eq.active',map_opt_in:'eq.true',limit:'200'});
      const r = await bounded(fetcher, SUPABASE_URL+'/rest/v1/ifund_campaigns?'+q,{headers});
      if (!r.ok || !Array.isArray(r.json)) throw new Error('campaigns');
      const radius = input.radiusKm ?? 25, limit = input.limit ?? 20;
      const data = r.json.map(row=>{const loc=publicLocation(row); if(!loc) return null;
        const distanceKm = Math.round(haversineKm(input.location, loc)*10)/10;
        return distanceKm<=radius && (!input.category || row.category===input.category)
          ? {id:row.id,title:String(row.title||'').slice(0,160),category:row.category,location:loc,distanceKm} : null;})
        .filter(Boolean).sort((a,b)=>a.distanceKm-b.distanceKm).slice(0,limit);
      emit(tool,'completed',data.length+' approximate campaigns found');
      return done(200,{status:'completed',data,source:'IFund opt-in Atlas (approximate)'});
    }
    // Mutations: ownership first.
    if (meta.effect === 'write') {
      const q = new URLSearchParams({select:'id,owner_id',id:'eq.'+input.campaignId,limit:'2'});
      const r = await bounded(fetcher, SUPABASE_URL+'/rest/v1/ifund_campaigns?'+q,{headers});
      const row = Array.isArray(r.json) ? r.json[0] : null;
      if (!row || row.owner_id !== user.id) { emit(tool,'blocked','Not campaign owner'); return done(403,{status:'blocked',message:'Campaign ownership required.'}); }
      if (tool === 'map_preferences') {
        if (!['approximate','hidden'].includes(input.visibility)) { emit(tool,'blocked','Visibility needs migration'); return done(409,{status:'blocked',message:'Public/private visibility requires the geo migration; approximate/hidden available now.'}); }
        const patch = input.visibility === 'hidden'
          ? { map_opt_in:false, public_location_label:null, map_latitude:null, map_longitude:null }
          : { map_opt_in:true };
        if (input.visibility==='approximate' && !validCoordinates(input.location)) return done(400,{status:'failed',message:'Approximate coordinates required.'});
        if (input.visibility==='approximate') { patch.map_latitude=Math.round(input.location.latitude*10)/10; patch.map_longitude=Math.round(input.location.longitude*10)/10; patch.public_location_label=String(input.label||'Approximate location').slice(0,80); }
        const u = await bounded(fetcher, SUPABASE_URL+'/rest/v1/ifund_campaigns?id=eq.'+input.campaignId,
          {method:'PATCH',headers:{...headers,'content-type':'application/json',Prefer:'return=representation'},body:JSON.stringify(patch)});
        if (!u.ok) throw new Error('patch');
        emit(tool,'completed','Location visibility saved');
        return done(200,{status:'completed',data:{visibility:input.visibility}});
      }
      emit(tool,'awaiting_authorization','Geo migration / authorization record required');
      return done(409,{status:'awaiting_authorization',message:'Requires applied geo migration and, for publishing, a server authorization record. Nothing was created.'});
    }
    emit(tool,'blocked','No compliant $0 provider enabled');
    return done(503,{status:'blocked',message:'No compliant zero-cost provider is enabled for '+tool+'. Capability preserved; no paid fallback.'});
  } catch {
    emit(tool,'failed','Map operation failed');
    return done(503,{status:'failed',message:'Map operation could not be completed.'});
  }
}
