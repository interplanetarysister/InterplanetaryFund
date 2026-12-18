import test from "node:test";
import assert from "node:assert/strict";
import {prepareCampaignAction,displayCampaignActionRequest} from "../src/lib/nexusCampaignActions.mjs";
import {loadNexusCampaignReceipts,loadNexusTrackedGrants,projectCampaignReceipt} from "../src/api/nexusCampaignReceipts.js";
import {askIFundAgent} from "../src/lib/agentQuestions.js";
import {validateCampaignPrivate} from "../../../worker/services/campaign-manager.mjs";
const owner="11111111-1111-4111-8111-111111111111",campaign="22222222-2222-4222-8222-222222222222",request="33333333-3333-4333-8333-333333333333",grant="44444444-4444-4444-8444-444444444444";
const row={owner_id:owner,campaign_id:campaign,request_id:request,operation:"campaign_record_funding",recorded_at:"2026-12-18T09:00:00Z",result:{operation:"campaign_record_funding",campaign_id:campaign,request_id:request,funding_id:grant,currency:"USD",amount_cents:1250,provenance:"owner_reported",payment_processed:false}};
const member={id:owner,email_confirmed_at:"2026-12-01T00:00:00Z"};
const tracked={id:grant,owner_id:owner,campaign_id:campaign,name:"Example grant",funder:"Foundation",revision:2,status:"Researching"};
function fixture(rows,changed=false){
 const calls=[];let reads=0;
 const chain={select(x){calls.push(["select",x]);return this;},eq(...x){calls.push(["eq",...x]);return this;},order(...x){calls.push(["order",...x]);return this;},limit(n){calls.push(["limit",n]);return Promise.resolve({data:rows,error:null});}};
 return {calls,client:{auth:{async getUser(){return {data:{user:changed&&++reads>1?{...member,id:grant}:member}};},async getSession(){return {data:{session:{user:member,access_token:"test"}}};}},from(name){calls.push(["from",name]);return chain;}}};
}
function normalize(prepared){
 const payload=prepared.tool==="campaign_list_grants"?{}:JSON.parse(prepared.command.slice(prepared.command.indexOf("{")));
 return validateCampaignPrivate(prepared.tool,{...payload,...(prepared.campaignId?{campaign_id:prepared.campaignId}:{}),...(prepared.tool==="campaign_list_grants"?{}:{request_id:request})});
}
test("all five user-selected actions match the actual server validation contract",()=>{
 const create=prepareCampaignAction("campaign_create",{name:"A",description:"B",goal:"50.25"},campaign);
 assert.equal(create.campaignId,null);assert.equal(normalize(create).payload.goal_cents,5025);
 assert.equal(normalize(prepareCampaignAction("campaign_add_grant",{name:"Grant",funder:"Funder",deadline:"2027-01-02"},campaign)).payload.deadline,"2027-01-02");
 const update=normalize(prepareCampaignAction("campaign_update_grant",{status:"Submitted"},campaign,tracked));
 assert.equal(update.payload.expected_revision,2);assert.ok(!Object.hasOwn(update.payload,"notes"));
 assert.equal(normalize(prepareCampaignAction("campaign_update_grant",{status:"Submitted",notes:""},campaign,tracked)).payload.notes,"");
 assert.equal(normalize(prepareCampaignAction("campaign_record_funding",{amount:"12.50",source:"Foundation",source_reference:"receipt 1"},campaign)).payload.amount_cents,1250);
 assert.deepEqual(normalize(prepareCampaignAction("campaign_list_grants",{},campaign)),{campaign_id:campaign});
 assert.equal(displayCampaignActionRequest(create.command),"Create a private campaign draft: A");
 assert.equal(displayCampaignActionRequest("ordinary chat"),"ordinary chat");
});
test("rejects unauthorized tools, bad dates, amounts and wrong-campaign grants",()=>{
 assert.throws(()=>prepareCampaignAction("campaign_outreach_opt_in",{},campaign));
 assert.throws(()=>prepareCampaignAction("campaign_add_grant",{name:"X",funder:"Y",deadline:"2027-02-30"},campaign));
 for(const amount of ["1e2","0","-1","12.345","1000000001"])assert.throws(()=>prepareCampaignAction("campaign_record_funding",{amount,source:"x",source_reference:"y"},campaign));
 assert.throws(()=>prepareCampaignAction("campaign_update_grant",{status:"Awarded"},owner,tracked));
 assert.throws(()=>prepareCampaignAction("campaign_list_grants",{},""));
});
test("saved receipt reads use owner and exact request filters without replaying mutations",async()=>{
 const f=fixture([row]);const results=await loadNexusCampaignReceipts(f.client,{ownerId:owner,campaignId:campaign,requestId:request});
 assert.equal(results[0].status,"receipt_verified");assert.equal(results[0].amount_cents,1250);
 assert.deepEqual(f.calls.filter(c=>c[0]==="eq"),[["eq","owner_id",owner],["eq","campaign_id",campaign],["eq","request_id",request]]);
 assert.equal(f.calls[0][1],"ifund_campaign_manager_receipts");
 assert.deepEqual(await loadNexusCampaignReceipts(fixture([]).client,{ownerId:owner,requestId:request}),[]);
});
test("rejects malformed payment and cross-account receipts, duplicate exact results, and changed identity",async()=>{
 for(const bad of [{...row,owner_id:grant},{...row,result:{...row.result,payment_processed:true}},{...row,result:{...row.result,request_id:grant}},{...row,recorded_at:null}])assert.throws(()=>projectCampaignReceipt(bad,owner));
 await assert.rejects(loadNexusCampaignReceipts(fixture([row,row]).client,{ownerId:owner,requestId:request}));
 await assert.rejects(loadNexusCampaignReceipts(fixture([row],true).client,{ownerId:owner,requestId:request}));
});
test("grant selection is owner scoped and returns current revision only",async()=>{
 const f=fixture([{...tracked,secret:"not projected"}]);const items=await loadNexusTrackedGrants(f.client,{ownerId:owner,campaignId:campaign});
 assert.equal(items[0].revision,2);assert.ok(!Object.hasOwn(items[0],"secret"));
 await assert.rejects(loadNexusTrackedGrants(fixture([{...tracked,owner_id:grant}]).client,{ownerId:owner,campaignId:campaign}));
});
test("an exact request ID is carried through chat to verify the corresponding action receipt",async()=>{
 const f=fixture([]);let count=0;
 const result=await askIFundAgent(f.client,{ownerId:owner,agent:"nexus",campaignId:campaign,requestId:request,question:"record funding",fetcher:async(_,options)=>{
  count++;assert.equal(JSON.parse(options.body).request_id,request);
  return Response.json({agent:"nexus",answer:"Funding reported.",actions_performed:true,inference_completed:true,mcp:{tool:row.operation,status:"receipt_verified"},action:{kind:row.operation,...row.result}});
 }});
 assert.equal(count,1);assert.equal(result.mcp.amount_cents,1250);
});

test("a verified Nexus receipt may name only the specialist assigned to its exact tool",async()=>{
 const f=fixture([]);
 const run=specialist=>askIFundAgent(f.client,{ownerId:owner,agent:"nexus",campaignId:campaign,requestId:request,question:"record funding",fetcher:async()=>Response.json({agent:"nexus",answer:"Recorded.",actions_performed:true,inference_completed:true,mcp:{tool:row.operation,status:"receipt_verified",specialist},action:{kind:row.operation,...row.result}})});
 assert.equal((await run("finance_agent")).mcp.specialist,"finance_agent");
 for(const role of ["strategy_agent","admin_builder_agent","owner",""]) {
  const result=await run(role);assert.equal(result.actions_performed,false);assert.equal(result.mcp,null);
 }
});
