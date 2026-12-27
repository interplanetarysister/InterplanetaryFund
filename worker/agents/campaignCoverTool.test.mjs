import test from "node:test";
import assert from "node:assert/strict";
import {createCampaignCover} from "./campaignCoverTool.mjs";
const OWNER="11111111-1111-4111-8111-111111111111", ID="22222222-2222-4222-8222-222222222222";
const url="https://interplanetaryfund.com/api/media/campaign/file/33333333-3333-4333-8333-333333333333.jpg";
const env={IFUND_AGENT_CAMPAIGN_COVER_ENABLED:"enabled"};
function fixture({mismatch=false,quota=false,wrongOwner=false}={}){
 const bytes=new Uint8Array(96);bytes.set([255,216,255]);
 const calls=[];
 let written=null;
 const api={user:{id:OWNER,email_confirmed_at:"2026-12-01"},jwt:"fake-token",rest:async(method,path,body)=>{
   assert.ok(path.includes("owner_id=eq."+OWNER));assert.ok(path.includes("status=eq.draft"));
   if(method==="GET"){calls.push("read");return written?[written]:[];}
   calls.push("patch");assert.equal(method,"PATCH");assert.ok(path.includes("cover_image_url=eq."));
   written={id:ID,owner_id:wrongOwner?ID:OWNER,status:"draft",cover_image_url:body.cover_image_url};
   return [written];
 }};
 const fetcher=async(path,opts)=>{
   // redirect:"error" throws in the Pages runtime; it must not be set.
   assert.notEqual(opts.redirect,"error");
   assert.equal(opts.headers.authorization,"Bearer fake-token");
   if(path.endsWith("/generate")){
     calls.push("generate");assert.ok(!opts.body.includes("Private person"));
     if(quota)return Response.json({}, {status:429});
     return Response.json({generated:true,lettering_check:"passed",mime_type:"image/jpeg",image_base64:btoa(String.fromCharCode(...bytes))});
   }
   assert.ok(path.endsWith("/upload"));calls.push("upload");
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",opts.body)),b=>b.toString(16).padStart(2,"0")).join("");
   return Response.json({url: mismatch?"https://wrong.example/a.jpg":url,content_type:"image/jpeg",bytes:bytes.length,sha256},{status:201});
 };
 return {api,fetcher,calls};
}
test("cover uses quota gateway, verifies upload and attaches only to owned empty draft",async()=>{
 const f=fixture();
 const result=await createCampaignCover({...f,env,campaignId:ID,category:"medical",brief:"Private person"});
 assert.deepEqual(f.calls,["generate","upload","patch","read"]);
 assert.equal(result.status,"done");assert.equal(result.cover_image_url,url+"#ifund-ai-artwork");
});
test("cover opt-out, quota and invalid upload/owner fail closed",async()=>{
 for(const [opts,brief,expected,calls] of [[{},"no cover", "deferred",[]],[{quota:true},"cover","blocked",["generate"]],[{mismatch:true},"cover","blocked",["generate","upload"]],[{wrongOwner:true},"cover","blocked",["generate","upload","patch","read"]]]){
  const f=fixture(opts);const result=await createCampaignCover({...f,env,campaignId:ID,category:"medical",brief});assert.equal(result.status,expected);assert.deepEqual(f.calls,calls);
 }
});

test("cover retries one transient generate failure, then verifies and attaches",async()=>{
 const f=fixture();let attempts=0;
 const flaky=async(path,opts)=>{
   if(path.endsWith("/generate")&&++attempts===1)
     return Response.json({error:"busy"},{status:503});
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({api:f.api,fetcher:flaky,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.deepEqual(f.calls,["generate","upload","patch","read"]);
});
test("cover attach retries with is.null CAS for NULL-cover drafts",async()=>{
 const f=fixture();const filters=[];let written;
 const api={...f.api,rest:async(method,path,body)=>{
   if(method==="GET") return written?[written]:[];
   filters.push(path.includes("is.null")?"is.null":"eq.");
   if(!path.includes("is.null")) return [];
   written={id:ID,owner_id:OWNER,status:"draft",cover_image_url:body.cover_image_url};
   return [written];
 }};
 const result=await createCampaignCover({api,fetcher:f.fetcher,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.deepEqual(filters,["eq.","is.null"]);
});
test("cover retries HTTP 522 edge timeout with alternate style",async()=>{
 const f=fixture();let attempts=0;
 const flaky=async(path,opts)=>{
   if(path.endsWith("/generate")&&++attempts===1)
     return new Response("error code: 522",{status:522});
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({api:f.api,fetcher:flaky,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.equal(attempts,2);
});
test("cover prefers service binding over public-origin self-fetch",async()=>{
 const f=fixture();let bindingCalls=0;
 const bytes=new Uint8Array(96);bytes.set([255,216,255]);
 const boundEnv={...env,IFUND_IMAGE_STUDIO:{fetch:async request=>{
   bindingCalls++;
   assert.equal(new URL(request.url).pathname,"/api/ai/images/generate");
   return Response.json({generated:true,lettering_check:"passed",mime_type:"image/jpeg",image_base64:btoa(String.fromCharCode(...bytes))});
 }}};
 const result=await createCampaignCover({api:f.api,fetcher:f.fetcher,env:boundEnv,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.equal(bindingCalls,1);
 assert.deepEqual(f.calls,["upload","patch","read"]);
});
test("cover generates in-process via AI binding when no service binding (agent-question Worker shape)",async()=>{
 const f=fixture();
 const bytes=new Uint8Array(96);bytes.set([255,216,255]);
 const b64=btoa(String.fromCharCode(...bytes));
 const aiCalls=[];
 const boundEnv={...env,
   SUPABASE_URL:"https://ssibsfmtodgximseeqsv.supabase.co",
   SUPABASE_PUBLISHABLE_KEY:"sb_publishable_test_key_123456",
   // Deliberately NO IFUND_IMAGE_AI_ENABLED and NO IFUND_IMAGE_STUDIO:
   // the live ifund-agent-question binding shape that 522'd in round 3.
   AI:{run:async(model,input)=>{
     aiCalls.push(model);
     if(model.includes("flux")) return {image:b64};
     return {response:"NONE"};
   }}};
 const fetcher=async(path,opts)=>{
   const url=String(path);
   assert.ok(!url.includes("/api/ai/images/generate"),"must not self-fetch public origin");
   if(url.includes("/auth/v1/user")) return Response.json({id:OWNER});
   if(url.includes("ifund_ai_permission_preferences"))
     return Response.json([{owner_id:OWNER,allow_ai_campaign_drafts:true,allow_ai_outreach_drafts:true,allow_future_internal_ai_assistance:true}]);
   if(url.includes("ifund_ai_content_reserve"))
     return Response.json({allowed:true,state:"admin_exempt"});
   if(url.includes("ifund_current_user_is_verified_admin"))
     return Response.json(true);
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({api:f.api,fetcher,env:boundEnv,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.equal(result.route,"in-process");
 assert.equal(result.stage,"attach");
 assert.ok(result.detail.includes("[stage:attach route:in-process upload:public-origin]"));
 assert.deepEqual(aiCalls,["@cf/black-forest-labs/flux-2-klein-4b","@cf/meta/llama-3.2-11b-vision-instruct"]);
 assert.deepEqual(f.calls,["upload","patch","read"]);
});
test("cover failure receipt names stage, route and HTTP status",async()=>{
 const f=fixture();
 const fetcher=async(path,opts)=>{
   if(String(path).endsWith("/generate"))
     return Response.json({error:"lettering",code:"x"},{status:502});
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({api:f.api,fetcher,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"blocked");
 assert.equal(result.stage,"generate");
 assert.equal(result.route,"public-origin");
 assert.equal(result.http_status,502);
 assert.ok(result.detail.includes("[stage:generate route:public-origin upload:public-origin]"));
});
test("cover uploads in-process to R2 + owner RPC ledger when binding present (round 5)",async()=>{
 const f=fixture();const bytes=new Uint8Array(96);bytes.set([255,216,255]);
 const objects=new Map();const rpcCalls=[];
 const boundEnv={...env,IFUND_CAMPAIGN_MEDIA_ENABLED:"enabled",
  IFUND_CAMPAIGN_MEDIA:{
   put:async(key,data)=>{objects.set(key,new Uint8Array(data));},
   head:async key=>objects.has(key)?{size:objects.get(key).length}:null,
   get:async key=>objects.has(key)?{size:objects.get(key).length,
     arrayBuffer:async()=>objects.get(key).buffer}:null,
   delete:async key=>{objects.delete(key);}}};
 const api={...f.api,rpc:async(name,body)=>{
   rpcCalls.push(name);
   assert.equal(name,"ifund_register_public_cover_object");
   assert.match(body.p_object_key,/^campaigns\/public\/[0-9a-f-]{36}\.jpg$/);
   assert.equal(body.p_byte_count,96);
   return [{object_key:body.p_object_key,owner_id:OWNER,
     object_sha256:body.p_sha256,byte_count:96}];
 }};
 const fetcher=async(path,opts)=>{
   assert.ok(!String(path).endsWith("/upload"),"must not self-fetch public upload origin");
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({api,fetcher,env:boundEnv,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"done");
 assert.equal(result.upload_route,"in-process-r2");
 assert.deepEqual(rpcCalls,["ifund_register_public_cover_object"]);
 assert.equal(objects.size,1);
 assert.deepEqual(f.calls,["generate","patch","read"]);
});
test("cover R2 register failure cleans up object and fails closed (round 5)",async()=>{
 const f=fixture();const objects=new Map();
 const boundEnv={...env,IFUND_CAMPAIGN_MEDIA_ENABLED:"enabled",
  IFUND_CAMPAIGN_MEDIA:{
   put:async(key,data)=>{objects.set(key,new Uint8Array(data));},
   head:async key=>objects.has(key)?{size:objects.get(key).length}:null,
   get:async key=>objects.has(key)?{size:objects.get(key).length,
     arrayBuffer:async()=>objects.get(key).buffer}:null,
   delete:async key=>{objects.delete(key);}}};
 const api={...f.api,rpc:async(name)=>{
   if(name==="ifund_public_cover_object_status") return [];
   throw Object.assign(Error("quota"),{status:429});
 }};
 const result=await createCampaignCover({api,fetcher:f.fetcher,env:boundEnv,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"blocked");
 assert.equal(result.stage,"upload");
 assert.equal(result.upload_route,"in-process-r2");
 assert.equal(result.http_status,429);
 assert.equal(objects.size,0);
});
test("cover register failure receipt names the database error code",async()=>{
 const f=fixture();const objects=new Map();
 const boundEnv={...env,IFUND_CAMPAIGN_MEDIA_ENABLED:"enabled",
  IFUND_CAMPAIGN_MEDIA:{
   put:async(key,data)=>{objects.set(key,new Uint8Array(data));},
   head:async key=>objects.has(key)?{size:objects.get(key).length}:null,
   get:async key=>objects.has(key)?{size:objects.get(key).length,
     arrayBuffer:async()=>objects.get(key).buffer}:null,
   delete:async key=>{objects.delete(key);}}};
 const api={...f.api,rpc:async(name)=>{
   if(name==="ifund_public_cover_object_status") return [];
   throw Object.assign(Error('column reference "owner_id" is ambiguous'),
     {status:400,code:"42702"});
 }};
 const result=await createCampaignCover({api,fetcher:f.fetcher,env:boundEnv,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(result.status,"blocked");
 assert.match(result.detail,/HTTP 400, code 42702/);
 assert.equal(objects.size,0);
});


test("cover success requires independent persisted readback, accepts ambiguous PATCH only when saved", async()=>{
 const f=fixture();const failing={...f.api,rest:async(method,path,body)=>{
   if(method==="GET")return [];
   return f.api.rest(method,path,body);
 }};
 const absent=await createCampaignCover({api:failing,fetcher:f.fetcher,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(absent.status,"blocked");
 const g=fixture();const uncertain={...g.api,rest:async(method,path,body)=>{
   const rows=await g.api.rest(method,path,body);
   if(method==="PATCH")throw Error("lost response");
   return rows;
 }};
 const found=await createCampaignCover({api:uncertain,fetcher:g.fetcher,env,campaignId:ID,category:"other",brief:"cover"});
 assert.equal(found.status,"done");
 assert.deepEqual(g.calls,["generate","upload","patch","read"]);
});

test("explicit image disable is respected before AI or service binding use",async()=>{
 const f=fixture();const disabled={...env,IFUND_IMAGE_AI_ENABLED:"disabled",AI:{run:()=>{throw Error("must not run");}},IFUND_IMAGE_STUDIO:{fetch:()=>{throw Error("must not run");}}};
 const result=await createCampaignCover({...f,env:disabled,campaignId:ID,brief:"cover"});
 assert.equal(result.status,"deferred");assert.deepEqual(f.calls,[]);
});

test("cover generation attempts are bounded even if first response is lost",async()=>{
 const f=fixture();let attempts=0;
 const fetcher=async(path,opts)=>{
   if(String(path).endsWith("/generate")){
     attempts++;if(attempts===1)throw Error("lost response");
     return Response.json({error:"still busy"},{status:503});
   }
   return f.fetcher(path,opts);
 };
 const result=await createCampaignCover({...f,fetcher,env,campaignId:ID,brief:"cover"});
 assert.equal(attempts,2);assert.equal(result.status,"blocked");
});

test("cover R2 preserves bytes if both registration and independent status are ambiguous",async()=>{
 const f=fixture();const objects=new Map();
 const boundEnv={...env,IFUND_CAMPAIGN_MEDIA_ENABLED:"enabled",IFUND_CAMPAIGN_MEDIA:{
   put:async(key,data)=>{objects.set(key,new Uint8Array(data));},
   head:async key=>({size:objects.get(key).length}),
   get:async key=>({size:objects.get(key).length,arrayBuffer:async()=>objects.get(key).buffer}),
   delete:async key=>{objects.delete(key);}}};
 const api={...f.api,rpc:async()=>{throw Error("network unreachable");}};
 const outcome=await createCampaignCover({...f,api,env:boundEnv,campaignId:ID,brief:"cover"});
 assert.equal(outcome.status,"blocked");assert.equal(objects.size,1);
});
