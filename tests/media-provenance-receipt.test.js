import test from 'node:test';
import assert from 'node:assert/strict';
import { issueImageReceipt, verifyImageReceipt } from '../worker/mediaProvenance.js';
import { videoDurationSeconds } from '../worker/videoDuration.js';
const env={OAUTH_ENCRYPTION_KEY:btoa('01234567890123456789012345678901')};
const bytes=new TextEncoder().encode('exact original generated JPEG bytes');
test('image receipt binds owner and exact bytes and expires',async()=>{
 const now=Date.now(),receipt=await issueImageReceipt(env,'owner',bytes,now);
 assert.ok(receipt);
 assert.equal(await verifyImageReceipt(env,'owner',bytes,receipt,now+200),true);
 assert.equal(await verifyImageReceipt(env,'other',bytes,receipt,now+200),false);
 assert.equal(await verifyImageReceipt(env,'owner',new Uint8Array([1,2]),receipt,now+200),false);
 assert.equal(await verifyImageReceipt(env,'owner',bytes,receipt,now+31*60*1000),false);
 assert.equal(await issueImageReceipt({},'owner',bytes,now),null);
 assert.equal(await verifyImageReceipt({},'owner',bytes,receipt,now+200),false);
});
test('MP4 requires readable movie duration and WebM rejects malformed metadata',()=>{
 const mp4=new Uint8Array(36),v=new DataView(mp4.buffer);
 v.setUint32(0,36);mp4.set(new TextEncoder().encode('moov'),4);
 v.setUint32(8,28);mp4.set(new TextEncoder().encode('mvhd'),12);
 v.setUint32(28,1000);v.setUint32(32,5000);
 assert.equal(videoDurationSeconds(mp4,'video/mp4'),5);
 assert.equal(videoDurationSeconds(new Uint8Array(20),'video/mp4'),null);
 assert.equal(videoDurationSeconds(new Uint8Array(20),'video/webm'),null);
});

test('trusted service output is attested by Pages without sharing signing key with image worker',async()=>{
 const {attestTrustedImageResponse}=await import('../worker/mediaProvenance.js');
 const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 const jpeg=new Uint8Array([255,216,255,217]),auth='Bearer synthetic.test.token.123456';
 const req=new Request('https://interplanetaryfund.com/api/ai/images/generate',{headers:{authorization:auth}});
 const response=()=>Response.json({generated:true,mime_type:'image/jpeg',lettering_check:'passed',image_base64:btoa(String.fromCharCode(...jpeg))});
 const configuration={...env,SUPABASE_URL:'https://ssibsfmtodgximseeqsv.supabase.co',SUPABASE_PUBLISHABLE_KEY:'synthetic-public'};
 const fetcher=async(url,opts)=>{
  assert.equal(url,configuration.SUPABASE_URL+'/auth/v1/user');assert.equal(opts.headers.authorization,auth);
  return Response.json({id:owner,email_confirmed_at:'2026-01-01T00:00:00Z'});
 };
 const result=await (await attestTrustedImageResponse(req,response(),configuration,fetcher)).json();
 assert.equal(await verifyImageReceipt(env,owner,jpeg,result.provenance_receipt),true);
 const denied=await (await attestTrustedImageResponse(req,response(),configuration,async()=>new Response(null,{status:401}))).json();
 assert.equal(denied.provenance_receipt,undefined);
});
