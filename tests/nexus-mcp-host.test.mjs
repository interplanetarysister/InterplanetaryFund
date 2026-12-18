import test from "node:test";
import assert from "node:assert/strict";
import {runNexusMcpAction,nexusMcpReadIntent} from "../worker/services/nexus-mcp-host.mjs";
const owner="11111111-1111-4111-8111-111111111111";
const campaign="22222222-2222-4222-8222-222222222222";
const requestId="33333333-3333-4333-8333-333333333333";
const saved="44444444-4444-4444-8444-444444444444";
const now=Date.parse("2026-12-17T12:00:00Z");
const evidence={available:true,tested_revision:"nexus-member-mcp-v1",implementation_revision:"nexus-member-mcp-v1",cost_status:"verified_free",valid_until:new Date(now+86400000).toISOString()};
function fixture() {
  let active=true, allowed=true, count=0, calls=0, revokeOn=Infinity, other=false;
  const api={user:{id:owner},async rpc(name){if(name==="ifund_current_account_is_active"){count++;return active&&count<revokeOn;}if(name==="ifund_story_subscription")return {active:true,level:1};throw Error("unexpected RPC");},
    async aiPermission(){return allowed;},
    async rest(method,path){assert.equal(method,"GET");assert.ok(path.includes("owner_id=eq."+owner));assert.ok(path.includes("id=eq."+campaign));return [{id:campaign,owner_id:other?saved:owner,title:"Campaign",summary:"A member's summary",category:"community",goal_amount:100,status:"draft"}];}};
  const env={IFUND_NEXUS_MCP_ENABLED:"enabled",IFUND_NEXUS_MCP_EVIDENCE:JSON.stringify({campaign_reads:evidence,content_writes:evidence})};
  const input={selected:"nexus",requestId,campaignId:campaign,question:"campaign status"};
  const action={kind:"save_document_draft",brief:"Write a personal document"};
  const execute=async args=>{calls++;assert.equal(args.api,api);assert.equal(args.action,action);assert.equal(args.requestId,requestId);return {answer:"Saved for review.",actions_performed:true,action:{kind:action.kind,saved_record_id:saved,published:false}};};
  return {api,env,input,action,execute,clock:()=>now,calls:()=>calls,disable:()=>{allowed=false;},revoke:()=>{revokeOn=3;},other:()=>{other=true;}};
}
test("Nexus reads verified status without claiming donations or mutation",async()=>{const f=fixture();const r=await runNexusMcpAction({...f,action:null});assert.equal(r.mcp.status,"read_verified");assert.equal(r.actions_performed,false);assert.match(r.answer,/USD 100.00/);assert.match(r.answer,/donation totals are not available/i);f.other();const bad=await runNexusMcpAction({...f,action:null});assert.equal(bad.mcp.status,"not_confirmed");assert.doesNotMatch(bad.answer,/Campaign —/);});
test("Nexus routes user content writes through registry with receipt, once",async()=>{const f=fixture();const r=await runNexusMcpAction(f);assert.equal(r.actions_performed,true);assert.equal(r.mcp.status,"receipt_verified");assert.equal(f.calls(),1);});
test("external content saves review only; rejects false published receipt",async()=>{const f=fixture();const action={kind:"queue_external_publish",platform:"instagram",quoted:"My update"};const run=async published=>runNexusMcpAction({...f,action,execute:async()=>({answer:"Saved",actions_performed:true,action:{kind:action.kind,platform:"instagram",saved_record_id:saved,published}})});assert.equal((await run(false)).mcp.status,"receipt_verified");assert.equal((await run(true)).mcp.status,"not_confirmed");});
test("revoked and denied consent do not invoke or return fallback sentinel",async()=>{const f=fixture();f.revoke();const r=await runNexusMcpAction(f);assert.equal(r.mcp.status,"not_confirmed");assert.equal(f.calls(),0);const g=fixture();g.disable();assert.equal((await runNexusMcpAction(g)).mcp.status,"not_authorized");assert.equal(g.calls(),0);});
test("ambiguous write receipt never returns fallback sentinel or retries",async()=>{const f=fixture();let count=0;const r=await runNexusMcpAction({...f,execute:async()=>{count++;throw Error("sensitive");}});assert.equal(count,1);assert.equal(r.actions_performed,false);assert.equal(r.mcp.status,"not_confirmed");assert.doesNotMatch(r.answer,/sensitive/);});
test("disabled stale feature, unrelated roles and destructive actions preserve native route",async()=>{const f=fixture();assert.equal(await runNexusMcpAction({...f,env:{}}),null);assert.equal(await runNexusMcpAction({...f,clock:()=>now+2*86400000}),null);assert.equal(await runNexusMcpAction({...f,input:{...f.input,selected:"story"}}),null);assert.equal(await runNexusMcpAction({...f,action:{kind:"delete_draft_campaign"}}),null);assert.equal(f.calls(),0);assert.equal(nexusMcpReadIntent("don't show campaign status"),null);});

test("Nexus reports owner-scoped publishing receipts without submitting or retrying posts",async()=>{
 const f=fixture(),original=f.api.rpc;
 f.api.rpc=async(name,...args)=>name==="ifund_my_publish_receipts"?[
  {provider:"facebook_pages",operation_id:requestId,status:"posted",target_id:"111",provider_post_id:"111_999",provider_error:"private token"},
  {provider:"facebook_pages",operation_id:saved,status:"pending",target_id:"111",provider_post_id:null},
  {provider:"facebook_pages",operation_id:campaign,status:"posted",target_id:"111",provider_post_id:"222_999"}
 ]:original(name,...args);
 f.env.IFUND_NEXUS_MCP_EVIDENCE=JSON.stringify({publish_receipts:evidence});
 const result=await runNexusMcpAction({...f,action:null,input:{...f.input,campaignId:null,question:"show my publishing receipts"}});
 assert.equal(result.mcp.status,"read_verified");
 assert.equal(result.actions_performed,false);
 assert.match(result.answer,/facebook\.com\/111\/posts\/999/);
 assert.match(result.answer,/Completion unverified/);
 assert.doesNotMatch(result.answer,/private token|facebook\.com\/222/);
 assert.equal(f.calls(),0);
});

test("private Nexus grant creation invokes the bound owner RPC once and verifies the receipt",async()=>{
 const {runNexusCampaignPrivateAction}=await import("../worker/services/nexus-mcp-host.mjs");
 const f=fixture(),rpc=f.api.rpc;let calls=0;
 f.env.IFUND_NEXUS_MCP_EVIDENCE=JSON.stringify({campaign_private:evidence});
 f.api.rpc=async(name,args)=>{
  if(name!=="ifund_campaign_manager_write")return rpc(name,args);
  calls++;assert.equal(args.p_campaign_id,campaign);assert.equal(args.p_request_id,requestId);
  assert.equal(args.p_operation,"campaign_add_grant");
  return {operation:args.p_operation,request_id:requestId,campaign_id:campaign,grant_id:saved,revision:1,status:"Researching",provenance:"owner_reported"};
 };
 const input={...f.input,question:'campaign manager campaign_add_grant {"name":"A","funder":"B"}'};
 const result=await runNexusCampaignPrivateAction({...f,input});
 assert.equal(result.mcp.status,"receipt_verified");assert.equal(result.actions_performed,true);assert.equal(calls,1);
 const spoof=await runNexusCampaignPrivateAction({...f,input:{...input,question:'campaign manager campaign_add_grant {"name":"A","funder":"B","owner_id":"fake"}'}});
 assert.equal(spoof.actions_performed,false);assert.equal(calls,1);
 f.disable();assert.equal((await runNexusCampaignPrivateAction({...f,input})).actions_performed,false);assert.equal(calls,1);
});
test("private Nexus grant reads are owner scoped and outreach mutation needs separate approval",async()=>{
 const {runNexusCampaignPrivateAction}=await import("../worker/services/nexus-mcp-host.mjs");
 const f=fixture(),rest=f.api.rest;
 f.env.IFUND_NEXUS_MCP_EVIDENCE=JSON.stringify({campaign_private:evidence});
 f.api.rest=async(method,path)=>path.includes("ifund_campaign_grant_tracker")?[{id:saved,owner_id:owner,campaign_id:campaign,name:"Grant",funder:"Foundation",status:"Researching",revision:1,provenance:"owner_reported"}]:rest(method,path);
 const result=await runNexusCampaignPrivateAction({...f,input:{...f.input,question:"list my grants"}});
 assert.equal(result.mcp.status,"read_verified");assert.match(result.answer,/Grant — Foundation/);
 const blocked=await runNexusCampaignPrivateAction({...f,input:{...f.input,question:'campaign manager campaign_outreach_opt_in {"enabled":true}'}});
 assert.equal(blocked.actions_performed,false);assert.equal(blocked.mcp.status,"not_authorized");
});


test("Nexus Story call requires an exact native save proof before D1 marks completion verified", async () => {
  for (const proof of [undefined, true]) {
    const f = fixture();
    let executed = 0;
    const d1 = [];
    f.env.IFUND_AGENT_OPERATIONS_D1_ENABLED = "enabled";
    f.env.IFUND_AGENT_OPERATIONS_D1_COST_STATUS = "verified_free";
    f.env.IFUND_AGENT_OPERATIONS_DB = { prepare(query) {
      return { bind(...args) { return { async run() {
        d1.push([query.startsWith("INSERT") ? "start" : "finish", args[0]]);
        return { success: true, meta: { changes: 1 } };
      } }; } };
    } };
    const result = await runNexusMcpAction({...f, action:{kind:"write_story"}, execute:async () => {
      executed++;
      return {answer:"Saved.",actions_performed:true,action:{kind:"write_story",campaign_id:campaign,story_saved_verified:proof}};
    }});
    assert.equal(executed, 1);
    assert.equal(result.actions_performed, proof === true);
    assert.equal(result.mcp.status, proof ? "receipt_verified" : "not_confirmed");
    assert.deepEqual(d1.map(x => x[0]), ["start", "finish"]);
    assert.equal(d1[1][1], proof ? "write_verified" : "not_confirmed");
  }
});
