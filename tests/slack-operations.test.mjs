import test from "node:test";
import assert from "node:assert/strict";
import {slackOperationsRequest as handle} from "../worker/agents/slackOperations.mjs";
const env={SLACK_OPERATIONS_ENABLED:"enabled",SLACK_BOT_TOKEN:"xoxb-test",SLACK_OPERATIONS_CHANNEL_ID:"C123456789"};
const request=(path,method="GET",body)=>new Request("https://internal.example"+path,{method,body});
const forbidden=()=>{throw Error("Unexpected provider call")};
test("no default enablement; health is non-secret",async()=>{
 const r=await handle(request("/health"),{},forbidden);
 assert.deepEqual(await r.json(),{service:"ifund-slack-operations",configured:false,request_only:true});
 assert.equal((await handle(request("/v1/notify/commissioning","POST"),{},forbidden)).status,503);
});
test("only known POST notice without supplied content",async()=>{
 for(const [path,method,body,status] of [["/v1/notify/commissioning","GET",undefined,405],["/v1/notify/commissioning","POST","private text",400],["/v1/notify/unknown","POST",undefined,404]]) {
  assert.equal((await handle(request(path,method,body),env,forbidden)).status,status);
 }
});
test("posts only fixed message to configured channel and requires provider receipt",async()=>{
 const result=await handle(request("/v1/notify/commissioning","POST"),env,async(url,init)=>{
  assert.equal(url,"https://slack.com/api/chat.postMessage");
  assert.equal(init.redirect,"error");
  assert.equal(init.headers.Authorization,"Bearer xoxb-test");
  assert.deepEqual(JSON.parse(init.body),{channel:"C123456789",text:"IFund Operations Bot: production Slack delivery verified.",mrkdwn:false,unfurl_links:false,unfurl_media:false});
  return Response.json({ok:true,channel:"C123456789",ts:"1234.5678"});
 });
 assert.deepEqual(await result.json(),{delivered:true,event:"commissioning",channel:"C123456789",ts:"1234.5678"});
});
test("refuses wrong channel, Slack errors, absent receipt and ambiguous delivery",async()=>{
 for(const data of [{ok:false,error:"not_in_channel"},{ok:true,channel:"C999999999",ts:"1.1"},{ok:true,channel:"C123456789"}]){
  assert.equal((await handle(request("/v1/notify/commissioning","POST"),env,async()=>Response.json(data))).status,502);
 }
 assert.equal((await handle(request("/v1/notify/commissioning","POST"),env,async()=>{throw Error("network");})).status,502);
 assert.equal((await handle(request("/v1/notify/commissioning","POST"),env,async()=>new Response(null,{status:429}))).status,429);
});
