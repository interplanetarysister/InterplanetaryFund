import test from "node:test";
import assert from "node:assert/strict";
import {prepareCampaignAction} from "../src/lib/nexusCampaignActions.mjs";
import {readPendingCampaignRequest,reservePendingCampaignRequest,campaignRequestFingerprint,clearPendingCampaignRequest} from "../src/lib/nexusPendingCampaignRequest.mjs";
const owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333";
function storage(){const entries=new Map();return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k),entries};}
const draft=prepareCampaignAction("campaign_create",{name:"Private campaign",description:"Private story",goal:"25"},null);
test("reload and remount recover the same reference without storing private campaign text",async()=>{
 const s=storage(),hash=await campaignRequestFingerprint(draft);
 const p=reservePendingCampaignRequest(s,owner,draft,hash,()=>id);
 assert.equal(p.id,id);assert.deepEqual(readPendingCampaignRequest(s,owner),p);
 assert.deepEqual(reservePendingCampaignRequest(s,owner,draft,hash,()=>{throw Error("must not create another UUID");}),p);
 assert.ok(![...s.entries.values()].join("").includes("Private"));
 assert.equal(readPendingCampaignRequest(s,other),null);
 clearPendingCampaignRequest(s,other,id);assert.equal(readPendingCampaignRequest(s,owner).id,id);
 clearPendingCampaignRequest(s,owner,other);assert.equal(readPendingCampaignRequest(s,owner).id,id);
 clearPendingCampaignRequest(s,owner,id);assert.equal(readPendingCampaignRequest(s,owner),null);
});
test("different payload, action and campaign cannot reuse an unresolved reference",async()=>{
 const s=storage(),hash=await campaignRequestFingerprint(draft);reservePendingCampaignRequest(s,owner,draft,hash,()=>id);
 const changed=prepareCampaignAction("campaign_create",{name:"Private campaign",description:"Different",goal:"25"},null);
 assert.throws(()=>reservePendingCampaignRequest(s,owner,changed,"a".repeat(64),()=>other),/earlier request/);
 const grant=prepareCampaignAction("campaign_add_grant",{name:"Grant",funder:"Funder"},other);
 assert.throws(()=>reservePendingCampaignRequest(s,owner,grant,hash,()=>other),/earlier request/);
 assert.notEqual(await campaignRequestFingerprint(changed),hash);
});
test("storage unavailable and corrupt records fail closed rather than minting a new reference",async()=>{
 const hash=await campaignRequestFingerprint(draft),s=storage();
 assert.throws(()=>reservePendingCampaignRequest({...s,setItem(){throw Error("quota")}},owner,draft,hash,()=>id));
 assert.throws(()=>reservePendingCampaignRequest({...s,setItem(){}},owner,draft,hash,()=>id));
 s.setItem("ifund:nexus:pending:v1:"+owner,"bad json");
 assert.throws(()=>readPendingCampaignRequest(s,owner),/unreadable/);
 assert.throws(()=>reservePendingCampaignRequest(s,owner,draft,hash,()=>id),/unreadable/);
});

test("connection request reference retains same id across reload without storing command",async()=>{
 const s=storage(),prepared={tool:"requestManagedConnectionAction",campaignId:null,command:"request connection help connect facebook"};
 const hash=await campaignRequestFingerprint(prepared);
 assert.equal(reservePendingCampaignRequest(s,owner,prepared,hash,()=>id).id,id);
 assert.equal(reservePendingCampaignRequest(s,owner,prepared,hash,()=>other).id,id);
 assert.doesNotMatch([...s.entries.values()].join(""),/facebook|request connection help/);
});
