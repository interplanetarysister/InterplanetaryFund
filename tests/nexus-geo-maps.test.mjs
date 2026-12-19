import test from 'node:test'; import assert from 'node:assert/strict';
import { MAP_TOOLS, validateMapInput, publicLocation, haversineKm, detectGeoIntent } from '../apps/web/src/lib/nexusMaps.mjs';
import { routeNexusMaps } from '../worker/nexusMaps.js';
test('16 tools registered',()=>assert.equal(MAP_TOOLS.length,16));
test('privacy: non-opt-in hidden, approximate rounding',()=>{
 assert.equal(publicLocation({map_opt_in:false,public_location_label:'Everett',map_latitude:47.97,map_longitude:-122.21}),null);
 assert.deepEqual(publicLocation({map_opt_in:true,public_location_label:'Everett',map_latitude:47.97,map_longitude:-122.21}).latitude,48);});
test('validation rejects client identity and bad radius',()=>{
 assert.match(validateMapInput('map_campaigns',{user_id:'x',location:{latitude:1,longitude:1}}),/server-side/);
 assert.match(validateMapInput('map_campaigns',{location:{latitude:1,longitude:1},radiusKm:101}),/Radius/);});
test('haversine + intent',()=>{assert.ok(haversineKm({latitude:47.6,longitude:-122.3},{latitude:47.9,longitude:-122.2})>30);assert.equal(detectGeoIntent('find sponsors nearby'),'map_nearby');});
const env={SUPABASE_URL:'https://ssibsfmtodgximseeqsv.supabase.co',SUPABASE_PUBLISHABLE_KEY:'pub'};
const fetcher=async(url)=>{const u=String(url);
 if(u.includes('/auth/v1/user')) return Response.json({id:'11111111-1111-4111-8111-111111111111'});
 if(u.includes('ifund_campaigns')&&u.includes('select=id%2Ctitle')) return Response.json([{id:'c1',title:'Help',category:'community',map_opt_in:true,public_location_label:'Everett',map_latitude:48,map_longitude:-122.2},{id:'c2',title:'Hidden',map_opt_in:false}]);
 if(u.includes('ifund_campaigns')) return Response.json([{id:'22222222-2222-4222-8222-222222222222',owner_id:'99999999-9999-4999-8999-999999999999'}]);
 return Response.json({});};
const req=(tool,input)=>new Request('https://x/api/nexus/maps',{method:'POST',headers:{Authorization:'Bearer abcdefghijklmnop','content-type':'application/json'},body:JSON.stringify({tool,input})});
test('gateway campaigns approximate only',async()=>{const r=await routeNexusMaps(req('map_campaigns',{location:{latitude:48,longitude:-122.2},radiusKm:25}),env,fetcher);const j=await r.json();assert.equal(j.status,'completed');assert.equal(j.data.length,1);assert.ok(j.activity.some(a=>a.status==='completed'));});
test('gateway blocks unavailable provider, no fake data',async()=>{const r=await routeNexusMaps(req('map_nearby',{location:{latitude:48,longitude:-122},category:'sponsor'}),env,fetcher);assert.equal(r.status,503);assert.equal((await r.json()).status,'blocked');});
test('gateway mutation other-owner denied',async()=>{const r=await routeNexusMaps(req('map_preferences',{campaignId:'22222222-2222-4222-8222-222222222222',visibility:'hidden',showPublicMap:false,idempotencyKey:'1234567890abcdef'}),env,fetcher);assert.equal(r.status,403);});
