import test from "node:test";
import assert from "node:assert/strict";
import { campaignManagerReadBindings, campaignManagerReadTools, positiveUsdCents, validateCampaignCreate, validateCampaignGrantUpdate, validateCampaignManagerRead } from "./campaign-manager.mjs";
import {createToolRegistry} from "./tool-registry.js";
import {createMemberMcpWire} from "./member-mcp-wire.mjs";
const owner="11111111-1111-4111-8111-111111111111", other="22222222-2222-4222-8222-222222222222", id="33333333-3333-4333-8333-333333333333";
const base={name:"Test",description:"Synthetic",goal:12.34,currency:"USD"};
test("campaign creation input rejects blank text, sub-cent goals and unsupported currencies",()=>{
  assert.equal(validateCampaignCreate({...base,name:" Test "}).name,"Test");
  assert.equal(validateCampaignCreate(base).goalCents,1234);
  for(const value of [0,1e-9,0.001,Infinity,"1e3","1.234",1_000_000_001]) assert.throws(()=>positiveUsdCents(value));
  for(const key of ["name","description"]) assert.throws(()=>validateCampaignCreate({...base,[key]:"  "}));
  assert.throws(()=>validateCampaignCreate({...base,currency:"BTC"}));
  assert.throws(()=>validateCampaignCreate({...base,outreachEnabled:true}));
  assert.throws(()=>validateCampaignGrantUpdate({campaign_id:id,name:"duplicate",status:"Submitted"}));
  assert.equal(validateCampaignGrantUpdate({campaign_id:id,grant_id:other,status:"Researching"}).grant_id,other);
});
test("read input uses an explicit campaign UUID and rejects principal spoofing",()=>{
  for(const input of [{},{campaign_id:"x"},{campaign_id:id,owner_id:other},{campaign_id:id,amount:5}])
    assert.throws(()=>validateCampaignManagerRead("campaign_status",input));
});
function fixture({evidence=true,rowOwner=owner,apiOwner=owner}={}){
  let allowed=true, calls=0;
  const api={user:{id:apiOwner},async rest(method,path){
    calls++;assert.equal(method,"GET");assert(path.includes("owner_id=eq."+owner));assert(path.includes("id=eq."+id));
    return [{id,owner_id:rowOwner,title:"Synthetic",summary:"Example",category:"other",status:"draft",goal_amount:"12.34",updated_at:"2026-12-17",story:"A budget and timeline.",cover_image_url:null,access_token:"must not appear"}];
  }};
  const scope=()=>({allowed,owner_id:owner,role:"chief_of_staff",plan_level:1});
  const bindings=campaignManagerReadBindings({apiForScope:async()=>api,evidence:evidence?{available:true,implementation_revision:"fixture",tested_revision:"fixture",cost_status:"verified_free",valid_until:"2099-01-01"}:null});
  const registry=createToolRegistry({bindings,authorize:async()=>scope()});
  const session=registry.createMemberMcpSession({role:"chief_of_staff",requestContext:{},discoverScope:async()=>scope()});
  return {registry,session,scope,revoke:()=>allowed=false,calls:()=>calls};
}
test("all six bounded read/draft tools run through actual registry and MCP wire",async()=>{
  const f=fixture(),handle=createMemberMcpWire({session:f.session,allowedCallNames:campaignManagerReadTools});
  const rpc=(method,params,id=1)=>({jsonrpc:"2.0",id,method,params});
  await handle(rpc("initialize",{protocolVersion:"2025-11-25",clientInfo:{name:"fixture",version:"1"},capabilities:{}}));
  await handle({jsonrpc:"2.0",method:"notifications/initialized"});
  const listed=(await handle(rpc("tools/list",{}))).result.tools;
  assert.deepEqual(listed.map(t=>t.name),campaignManagerReadTools);
  for(const name of campaignManagerReadTools){
    const r=(await handle(rpc("tools/call",{name,arguments:{campaign_id:id}}))).result;
    assert(!r.isError,JSON.stringify(r));const output=JSON.parse(r.content[0].text);
    assert.equal(output.campaign_id,id);assert(!JSON.stringify(output).includes("must not appear"));
    if(name==="campaign_status"){assert.equal(output.goal_cents,1234);assert.equal(output.funding.verified_cents,null);}
    else {assert.equal(output.saved,false);assert.equal(output.external_action,false);}
  }
  f.revoke();assert((await handle(rpc("tools/call",{name:"campaign_status",arguments:{campaign_id:id}}))).result.isError);
  assert.equal(f.calls(),6);
});
test("unverified availability and cross-owner results fail closed",async()=>{
  const none=fixture({evidence:false});assert.deepEqual((await none.session.listTools()).tools,[]);
  for(const f of [fixture({rowOwner:other}),fixture({apiOwner:other})]){
    assert((await f.session.callTool({name:"campaign_status",arguments:{campaign_id:id}})).isError);
  }
});

test("private write binding checks actual transaction receipt and rejects forged/mismatched results",async()=>{
 const {campaignManagerPrivateBindings}=await import("./campaign-manager.mjs");
 const request="44444444-4444-4444-8444-444444444444";
 const requestInput={campaign_id:id,request_id:request,name:"Test grant",funder:"Test funder"};
 let authorized=true,wrong=false,calls=0;
 const api={user:{id:owner},async rpc(name,args){
  assert.equal(name,"ifund_campaign_manager_write");assert.equal(args.p_campaign_id,id);calls++;
  return {operation:args.p_operation,request_id:args.p_request_id,campaign_id:wrong?other:id,grant_id:other,revision:1,status:"Researching",provenance:"owner_reported",access_token:"must not appear",owner_id:owner};
 }};
 const bindings=campaignManagerPrivateBindings({apiForScope:async()=>api,evidence:{available:true,tested_revision:"fixture",implementation_revision:"fixture",cost_status:"verified_free",valid_until:"2099-01-01"}});
 const scope={allowed:true,owner_id:owner,role:"chief_of_staff",plan_level:1};
 const registry=createToolRegistry({bindings,authorize:async()=>({...scope,allowed:authorized})});
 const session=registry.createMemberMcpSession({role:"chief_of_staff",requestContext:{},discoverScope:async()=>({...scope,allowed:authorized})});
 assert.equal((await session.listTools()).tools.length,6);
 const verified=await session.callTool({name:"campaign_add_grant",arguments:requestInput});
 assert(!verified.isError);
 assert.doesNotMatch(verified.content[0].text,/must not appear|owner_id|access_token/);
 wrong=true;assert((await session.callTool({name:"campaign_add_grant",arguments:requestInput})).isError);
 assert((await session.callTool({name:"campaign_outreach_opt_in",arguments:{campaign_id:id,request_id:request,channel:"email",enabled:true,expected_revision:0}})).isError);
 assert.equal(calls,2);
 authorized=false;assert((await session.callTool({name:"campaign_add_grant",arguments:requestInput})).isError);
 assert.equal(calls,2);
});
