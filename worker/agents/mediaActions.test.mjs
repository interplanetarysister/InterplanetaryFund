import {test} from "node:test";
import assert from "node:assert/strict";
import {detectAgentAction,executeAgentAction} from "./agentActions.js";

const owner="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const other="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const clip="cccccccc-cccc-cccc-cccc-cccccccccccc";
const video="dddddddd-dddd-dddd-dddd-dddddddddddd";
const api={user:{id:owner},jwt:"verified-member-test"};
const run=(question,fetcher)=>executeAgentAction({api,action:detectAgentAction(question),fetcher});
const mock=(steps)=>async(url,init)=>{
  const step=steps.shift();
  assert.ok(step,"unexpected request");
  assert.equal(url,"https://interplanetaryfund.com"+step.path);
  assert.equal(init.method,step.method||"GET");
  assert.equal(init.headers.authorization,"Bearer verified-member-test");
  assert.equal(init.redirect,"manual");
  if(step.body)assert.deepEqual(JSON.parse(init.body),step.body);
  return Response.json(step.response,{status:step.status||200});
};

test("only explicit, anchored media commands classify; briefs and advice unchanged",()=>{
  assert.equal(detectAgentAction("Create a media brief for a cover image").kind,"save_media_brief");
  assert.equal(detectAgentAction("Should I rename clip "+clip+' to "Lake"?'),null);
  assert.equal(detectAgentAction("Delete clip "+clip).kind,"media_delete_checkpoint");
  assert.equal(detectAgentAction("Confirm delete clip "+clip).kind,"delete_owner_clip");
  assert.equal(detectAgentAction("Please attach clip "+clip+" to video "+video).kind,"set_owner_soundtrack");
});

test("media list exposes owner items only, with provenance",async()=>{
  const result=await run("List my media",mock([{path:"/api/media/library",
    response:{items:[{id:clip,owner_id:owner,content_kind:"image",file_name:"Still.jpg",provenance:"uploaded"}]}}]));
  assert.equal(result.actions_performed,false);
  assert.equal(result.action.items[0].provenance,"uploaded");
  const denied=await run("List my media",mock([{path:"/api/media/library",
    response:{items:[{id:clip,owner_id:other,content_kind:"image",file_name:"Other.jpg"}]}}]));
  assert.equal(denied.actions_performed,false);
  assert.equal(denied.action.status,"unverified");
  assert.doesNotMatch(denied.answer,/Other.jpg/);
});

test("rename and confirmed deletion require matching receipts, attached conflict honest",async()=>{
  const path="/api/ai/audio/clips/"+clip;
  const renamed=await run("Rename clip "+clip+' to "Lake"',mock([{path,method:"PATCH",body:{title:"Lake"},
    response:{clip:{id:clip,title:"Lake",owner_id:owner}}}]));
  assert.equal(renamed.actions_performed,true);
  assert.equal(renamed.action.published,false);
  assert.equal(renamed.action.clip_id,clip);
  const mismatch=await run("Rename clip "+clip+' to "Lake"',mock([{path,method:"PATCH",
    response:{clip:{id:clip,title:"Lake",owner_id:other}}}]));
  assert.equal(mismatch.actions_performed,false);
  assert.equal((await run("Delete clip "+clip,()=>{throw Error("should not execute");})).actions_performed,false);
  const blocked=await run("Confirm delete clip "+clip,mock([{path,method:"DELETE",response:{},status:409}]));
  assert.match(blocked.answer,/still attached/);
  const deleted=await run("Confirm delete clip "+clip,mock([{path,method:"DELETE",response:{deleted:true,clip_id:clip}}]));
  assert.equal(deleted.actions_performed,true);
});

test("soundtrack attachment reports success only after actual readback",async()=>{
  const path="/api/ai/videos/"+video+"/soundtrack";
  const input="Attach clip "+clip+" to video "+video;
  const steps=[{path,method:"POST",body:{clip_id:clip},response:{clip_id:clip}},
    {path,response:{clip_id:clip}}];
  const result=await run(input,mock(steps));
  assert.equal(steps.length,0);
  assert.equal(result.actions_performed,true);
  assert.match(result.answer,/no audio was baked/);
  const failed=await run(input,mock([{path,method:"POST",response:{clip_id:clip}},
    {path,response:{clip_id:null}}]));
  assert.equal(failed.actions_performed,false);
  assert.equal(failed.action.status,"unverified");
});

test("job state does not claim completed output without media receipt",async()=>{
  const path="/api/ai/videos/jobs/"+video;
  const result=await run("Show video job "+video,mock([{path,response:{job:{request_id:video,state:"awaiting_concierge",provider:"executive-concierge"}}}]));
  assert.equal(result.actions_performed,false);
  assert.match(result.answer,/No completed video/);
  assert.equal((await run("Show video job "+video,mock([{path,response:{job:{request_id:video,state:"completed"}}}]))).action.status,"unverified");
});


test("malformed, mixed and negated commands cannot fall through to campaign or external posting", async()=>{
  for(const input of ["Rename clip "+clip+" to Lake", "Delete clip "+clip+" and post to Facebook", "Don't delete clip "+clip,
    "Remove soundtrack from video "+video+" and delete campaign", "Confirm delete clip invalid-ID"]){
    assert.equal(detectAgentAction(input).kind,"media_command_help",input);
    const outcome=await run(input,()=>{throw Error("unexpected fetch");});
    assert.equal(outcome.actions_performed,false);
  }
  const rename=detectAgentAction("Rename clip "+clip+' to "Post to Facebook"');
  assert.equal(rename.kind,"rename_owner_clip");
  assert.equal(rename.title,"Post to Facebook");
});

test("owner video RPC reuses authoritative recent job context without sending a service credential",async()=>{
  const withRpc={...api,rpc:async(name,args)=>{
    assert.deepEqual([name,args],["ifund_my_video_jobs",{}]);
    return [{owner_id:owner,request_id:video,state:"completed",provider:"self-hosted",media_id:clip}];
  }};
  const result=await executeAgentAction({api:withRpc,action:detectAgentAction("Show video job "+video),fetcher:()=>{throw Error("unexpected fetch");}});
  assert.equal(result.action.media_id,clip);
  assert.equal(result.action.status,"completed");
  const denied=await executeAgentAction({api:{...withRpc,rpc:async()=>[{owner_id:other,request_id:video,state:"completed",media_id:clip}]},action:detectAgentAction("Show video job "+video),fetcher:()=>{throw Error("unexpected fetch");}});
  assert.equal(denied.action.status,"unverified");
  assert.doesNotMatch(denied.answer,new RegExp(clip));
});

test("redirect responses fail closed without following credentials",async()=>{
  let calls=0;
  const result=await run("List my media",async(_url,init)=>{
    calls++;assert.equal(init.redirect,"manual");
    return new Response(null,{status:307,headers:{location:"https://untrusted.example/"}});
  });
  assert.equal(calls,1);
  assert.equal(result.action.status,"unverified");
});
