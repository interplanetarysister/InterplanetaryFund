import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {askIFundAgent} from "../src/lib/agentQuestions.js";

const read = relative => readFileSync(new URL("../src/"+relative, import.meta.url),"utf8");
const UID="11111111-1111-4111-8111-111111111111";
const user={id:UID,email_confirmed_at:"2026-11-26T00:00:00Z",is_anonymous:false};

test("Messaging provides a real member chatbox and strictly separates admin room",()=>{
  const page=read("pages/Messaging.jsx");
  const chat=read("components/agents/MemberAgentChat.jsx");
  assert.match(page,/useAdminAccess\(user\)/);
  assert.match(page,/adminStatus==="admin"/);
  assert.match(page,/<MemberAgentChat key=\{user.id\} user=\{user\} agent="nexus" campaignId=\{requestedCampaign\}\/>/);
  assert.doesNotMatch(page,/window\.dispatchEvent\(new CustomEvent/);
  assert.match(chat,/aria-label="Member AI chat"/);
  assert.match(chat,/Send message/);
  assert.match(chat,/Analyze my situation/);
  assert.match(chat,/askIFundAgent\(authClient\(\)/);
  assert.match(chat,/AgentConsultationTrail/);
  assert.match(chat,/AIPermissionPreferences/);
  assert.match(chat,/ownerGuard\.current !== requestOwner/);
  assert.doesNotMatch(chat,/AgentOperationsRoom/);
});

test("member chat posts a verified question to real backend and accepts the reply",async()=>{
  const recorded=[];
  const client={auth:{
    getUser:async()=>({data:{user},error:null}),
    getSession:async()=>({data:{session:{user,access_token:"test-token"}},error:null})
  }};
  const answer=await askIFundAgent(client,{
    question:"Analyze my campaign and priorities",agent:"polaris",ownerId:UID,
    fetcher:async(path,init)=>{
      recorded.push({path,method:init.method,authorization:init.headers.Authorization,body:JSON.parse(init.body)});
      return Response.json({
        agent:"polaris",answer:"First, define measurable steps for the campaign.",
        actions_performed:false,inference_completed:true,consultations:[],context_saved:true
      });
    }
  });
  assert.equal(recorded.length,1);
  assert.equal(recorded[0].path,"/api/agents/team/question");
  assert.equal(recorded[0].method,"POST");
  assert.equal(recorded[0].authorization,"Bearer test-token");
  assert.equal(recorded[0].body.agent,"polaris");
  assert.equal(answer.agent,"polaris");
  assert.match(answer.answer,/measurable steps/);
});

test("member chat rejects signed-out or mismatched sessions without calling backend",async()=>{
  let touched=false;
  const client={auth:{
    getUser:async()=>({data:{user:{...user,id:"22222222-2222-4222-8222-222222222222"}},error:null}),
    getSession:async()=>({data:{session:{user,access_token:"test-token"}},error:null})
  }};
  await assert.rejects(askIFundAgent(client,{
    question:"What can I do?",ownerId:UID,
    fetcher:async()=>{touched=true;return Response.json({})}
  }),/account changed/i);
  assert.equal(touched,false);
});

test("Nexus retains only matching private receipt evidence and rejects spoofed completion",async()=>{
  const campaign="22222222-2222-4222-8222-222222222222";
  const grant="33333333-3333-4333-8333-333333333333";
  const client={auth:{getUser:async()=>({data:{user}}),getSession:async()=>({data:{session:{user,access_token:"synthetic"}}})}};
  async function run(overrides={},mcp={tool:"campaign_add_grant",status:"receipt_verified"},performed=true) {
    return askIFundAgent(client,{question:"Add a grant",agent:"nexus",ownerId:UID,campaignId:campaign,fetcher:async(_,init)=>{
      const id=JSON.parse(init.body).request_id;
      return Response.json({agent:"nexus",answer:"Grant saved",actions_performed:performed,inference_completed:true,mcp,action:{kind:"campaign_add_grant",operation:"campaign_add_grant",request_id:id,campaign_id:campaign,grant_id:grant,status:"Researching",revision:1,provenance:"owner_reported",access_token:"must-not-propagate",...overrides}});
    }});
  }
  const ok=await run();
  assert.equal(ok.actions_performed,true);
  assert.deepEqual(ok.mcp,{tool:"campaign_add_grant",status:"receipt_verified",campaign_id:campaign,grant_id:grant,grant_status:"Researching",revision:1});
  assert.doesNotMatch(JSON.stringify(ok),/must-not-propagate/);
  for(const invalid of [{request_id:grant},{campaign_id:grant},{grant_id:"bad"},{provenance:"provider_verified"}]){
    const bad=await run(invalid);
    assert.equal(bad.actions_performed,false);assert.equal(bad.mcp,null);assert.match(bad.answer,/could not be verified/);
  }
  assert.equal((await run({}, {tool:"campaign_status",status:"receipt_verified"})).actions_performed,false);
  const pending=await run({}, {tool:"campaign_add_grant",status:"not_confirmed"},false);
  assert.equal(pending.mcp.status,"not_confirmed");assert.equal(pending.action,null);
});

test("Nexus saved content links are strictly bound to the verified record ID",async()=>{
  const saved="44444444-4444-4444-8444-444444444444";
  const client={auth:{getUser:async()=>({data:{user}}),getSession:async()=>({data:{session:{user,access_token:"synthetic"}}})}};
  const run=path=>askIFundAgent(client,{question:"Save a draft",agent:"nexus",ownerId:UID,fetcher:async()=>Response.json({agent:"nexus",answer:"Saved",actions_performed:true,inference_completed:true,mcp:{tool:"manageAgentContentDraft",status:"receipt_verified"},action:{kind:"save_document_draft",saved_record_id:saved,published:false,receipt_path:path}})});
  const path="/agents?saved="+saved+"#saved-work";
  assert.equal((await run(path)).action.receipt_path,path);
  assert.equal((await run("https://bad.invalid")).action.receipt_path,undefined);
  assert.equal((await run("/agents?saved=other#saved-work")).action.receipt_path,undefined);
});
