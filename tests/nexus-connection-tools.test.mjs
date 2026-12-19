import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {runNexusConnectionAction,isNexusConnectionIntent} from "../worker/services/nexus-connection-tools.mjs";
const owner="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222";
const requestId="33333333-3333-4333-8333-333333333333",receipt="44444444-4444-4444-8444-444444444444";
const now=Date.parse("2026-12-18T12:00:00Z");
const revision="nexus-managed-connections-v1";
function fixture(t) {
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 for(const file of ["0001_agent_operations.sql","0002_agent_operations_retention.sql"])db.exec(readFileSync(new URL("../worker/services/d1/"+file,import.meta.url),"utf8"));
 const env={IFUND_CONNECTIONS_ENABLED:"enabled",IFUND_NEXUS_MCP_ENABLED:"enabled",
 IFUND_NEXUS_MCP_EVIDENCE:JSON.stringify({managed_connections:{available:true,implementation_revision:revision,tested_revision:revision,cost_status:"verified_free",valid_until:new Date(now+86400000).toISOString()}}),
 IFUND_AGENT_OPERATIONS_D1_ENABLED:"enabled",IFUND_AGENT_OPERATIONS_D1_COST_STATUS:"verified_free",IFUND_AGENT_OPERATIONS_DB:{prepare(sql){return{bind(...values){return{async run(){const r=db.prepare(sql).run(...values);return{success:true,meta:{changes:Number(r.changes)}}}}}}}}};
 const grant={id,provider:"facebook",campaign_id:null,policy_version:"ifund-help-2026-11-v1",status:"active",expires_at:new Date(now+86400000).toISOString()};
 const w={policy_version:grant.policy_version,managed_available:true,connections:[{id,provider:"facebook",recorded_status:"connected",status:"verification_required",financial_authority:false,access_token:"do not leak"}],permissions:[grant],requests:[]};
 const f={env,w,grant,db,level:2,allowed:true,writes:0,reads:0,wrong:false,hide:false,revokeAt:Infinity};
 const api={user:{id:owner},aiPermission:async kind=>{assert.equal(kind,"outreach");return f.allowed;},async rpc(name,args){
   if(name==="ifund_current_account_is_active")return true;
   if(name==="ifund_story_subscription")return {active:true,level:f.level};
   if(name==="ifund_connections_workspace"){f.reads++;if(f.reads>=f.revokeAt)grant.status="revoked";return structuredClone(w);}
   if(name==="ifund_connections_request_action"){
    f.writes++;assert.equal(args.p_operation_id,requestId);assert.equal(args.p_provider,"facebook");
    const r={id:receipt,provider:f.wrong?"instagram":args.p_provider,action:args.p_action,campaign_id:args.p_campaign_id,connection_id:args.p_connection_id,status:"waiting_external",state:"setup_required",secret:"do not leak"};
    if(!f.hide)w.requests=[r];return{request:r};
   }throw Error("Unexpected RPC");
 }};
 f.run=question=>runNexusConnectionAction({api,env,input:{question,selected:"nexus",requestId,campaignId:null},clock:()=>now});
 return f;
}
test("saved account status does not prove provider authorization, and the actual registry writes a read audit",async t=>{
 const f=fixture(t),r=await f.run("show my connections");
 assert.equal(r.mcp.status,"read_verified");assert.equal(r.actions_performed,false);assert.match(r.answer,/Current provider access unverified/);assert.doesNotMatch(r.answer,/do not leak/);assert.equal(f.writes,0);
 assert.equal(f.db.prepare("SELECT status FROM agent_call_receipts").get().status,"read_verified");
});
test("explicit authorized request writes an owner-scoped private request and verifies a matching receipt",async t=>{
 const f=fixture(t),r=await f.run("request connection help connect facebook");
 assert.equal(r.mcp.status,"receipt_verified");assert.equal(r.action.provider_executed,false);assert.equal(r.action.connection_request_id,receipt);assert.equal(f.writes,1);assert.match(r.answer,/no external account/);assert.doesNotMatch(JSON.stringify(r),/do not leak/);
 assert.equal(f.db.prepare("SELECT status FROM agent_call_receipts").get().status,"write_verified");
});
test("revoked, stale, wrong campaign, free plan, missing audit and invalid input never execute",async t=>{
 for(const modify of [f=>f.grant.status="revoked",f=>f.grant.campaign_id=id,f=>f.grant.expires_at="2020-01-01",f=>f.level=1,f=>f.allowed=false,f=>f.revokeAt=3,f=>delete f.env.IFUND_AGENT_OPERATIONS_DB,f=>delete f.env.IFUND_NEXUS_MCP_EVIDENCE]){
  const f=fixture(t);modify(f);assert.equal((await f.run("request connection help connect facebook")).actions_performed,false);assert.equal(f.writes,0);
 }
 const f=fixture(t);for(const q of ["request connection help repair facebook","request connection help connect fake","request connection help connect facebook owner_id=x"])assert.equal((await f.run(q)).actions_performed,false);assert.equal(f.writes,0);
 assert.equal(isNexusConnectionIntent("don't request connection help connect facebook"),false);
});
test("mismatched and missing persisted request receipts fail closed without retry",async t=>{
 for(const flag of ["wrong","hide"]){const f=fixture(t);f[flag]=true;const r=await f.run("request connection help connect facebook");assert.equal(r.mcp.status,"not_confirmed");assert.equal(f.writes,1);assert.equal(f.db.prepare("SELECT status FROM agent_call_receipts").get().status,"not_confirmed");}
});

test("existing pending request is reused on a repeat, and known legacy connection aliases don't block reads",async t=>{
 const f=fixture(t);
 f.w.connections.push({...f.w.connections[0],provider:"facebook_pages"},{...f.w.connections[0],provider:"google"});
 const read=await f.run("list my connections");assert.match(read.answer,/Facebook Pages/);assert.match(read.answer,/Google/);
 assert.equal((await f.run("request connection help connect facebook")).mcp.status,"receipt_verified");
 assert.equal((await f.run("request connection help connect facebook")).mcp.status,"receipt_verified");
 assert.equal(f.writes,1);
});
