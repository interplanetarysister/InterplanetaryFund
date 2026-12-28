import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { uploadMyMedia } from "../src/api/memberMedia.js";
import { uploadCampaignCover } from "../src/api/campaignMedia.js";
import { autoSaveGeneratedImage } from "../src/lib/generatedImageLibrary.mjs";
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
const bytes=new Uint8Array([137,80,78,71,13,10,26,10]);
const file=new File([bytes],"image.png",{type:"image/png"});
const digest=createHash("sha256").update(bytes).digest("hex");
const origin="https://interplanetaryfund.com";
function client(id){
 const user={id,email_confirmed_at:"2026-11-16",is_anonymous:false};
 return {auth:{getUser:async()=>({data:{user}}),getSession:async()=>({data:{session:{user,access_token:"fixture-only"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{account_status:"active",account_deletion_pending:false}})})};
}
test("a delayed action cannot submit previous account bytes to a newly verified owner",async()=>{
 const fail=()=>assert.fail("stale owner sent a network request");
 await assert.rejects(uploadMyMedia(client(b),file,{expectedOwnerId:a,fetcher:fail}),/account changed/);
 await assert.rejects(uploadCampaignCover(client(b),file,{expectedOwnerId:a,origin,fetcher:fail}),/account changed/);
 await assert.rejects(autoSaveGeneratedImage(client(b),file,new Set(),{expectedOwnerId:a,upload:(c,f,opts)=>uploadMyMedia(c,f,{...opts,fetcher:fail})}),/account changed/);
});
test("the matching initiating owner retains working private and cover upload receipts",async()=>{
 assert.equal((await uploadMyMedia(client(a),file,{expectedOwnerId:a,fetcher:async()=>Response.json({id:b,type:file.type,size:file.size,kind:"image",sha256:digest},{status:201})})).id,b);
 const url=origin+"/api/media/campaign/file/"+b+".png";
 assert.equal(await uploadCampaignCover(client(a),file,{expectedOwnerId:a,origin,fetcher:async()=>Response.json({url,bytes:file.size,content_type:file.type,sha256:digest},{status:201})}),url);
});
test("project invalidation gates late restoration, export, and synchronized audio start",()=>{
 const s=readFileSync(new URL("../src/pages/MediaStudio.jsx",import.meta.url),"utf8");
 assert.match(s,/projectEpoch\.current\+\+;/);
 assert.match(s,/if \(!wanted \|\| !isCurrentProject\(scope\)\) return;/);
 assert.match(s,/buffers = new WeakMap\(\)/);
 assert.match(s,/if\(!active\(\)\)return;\s*loaded.push/);
 assert.match(s,/source.start\(startAt\)/);
 assert.match(s,/playbackEpoch\.current\+\+;\s*stopSources/);
 assert.match(s,/expectedOwnerId:scope.owner/);
});

test("Eclipse embeds one soundtrack-aware player and hides standalone duplicate controls",()=>{
 const studio=readFileSync(new URL("../src/pages/MediaStudio.jsx",import.meta.url),"utf8");
 const video=readFileSync(new URL("../src/pages/AIVideoStudio.jsx",import.meta.url),"utf8");
 assert.match(studio,/<VideoWithSoundtrack externalVideoRef=\{videoRef\}/);
 assert.match(studio,/videoMediaId=\{selected.mediaId\}/);
 assert.match(studio,/<VideoSoundtrackSection projectItem=\{selected\}/);
 assert.match(video,/!onVideoReady && <VideoWithSoundtrack/);
 assert.match(video,/!onVideoReady && <>\s*<label[^>]*>Caption/);
 assert.match(video,/prev.videoPrompt\?\.trim\(\)\?prev:/);
});
