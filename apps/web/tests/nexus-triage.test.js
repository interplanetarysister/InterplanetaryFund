import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nexusCampaignPriorities } from "../src/lib/nexusTriage.mjs";
const read=(path)=>readFileSync(new URL(path,import.meta.url),"utf8");
test("ZENITH prioritizes draft, unverified activity, and no followers without inventing metrics",()=>{
 const rows=[
  {campaign_id:"d",campaign_title:"Draft",campaign_status:"draft",verified_captures:0,active_followers:0},
  {campaign_id:"a",campaign_title:"Active",campaign_status:"active",verified_captures:0,active_followers:3},
  {campaign_id:"b",campaign_title:"Growth",campaign_status:"published",verified_captures:3,active_followers:0},
  {campaign_id:"c",campaign_title:"Healthy",campaign_status:"active",verified_captures:4,active_followers:2},
 ];
 assert.deepEqual(nexusCampaignPriorities(rows).map(x=>x.campaignId),["d","a","b"]);
 assert.equal(nexusCampaignPriorities(null),null);
 assert.deepEqual(nexusCampaignPriorities([]),[]);
});
test("ZENITH ignores missing/unsafe counts instead of converting them to zero",()=>{
 assert.deepEqual(nexusCampaignPriorities([{campaign_id:"a",campaign_status:"active",verified_captures:null,active_followers:0}]),[]);
 assert.deepEqual(nexusCampaignPriorities([{campaign_id:"a",campaign_status:"active",verified_captures:"1e30",active_followers:0}]),[]);
});
test("ZENITH only reads owner scope and never executes mutations or calls Base44",()=>{
 const source=read("../src/components/agents/NexusBrief.jsx");
 const team=read("../src/pages/AgentsTeam.jsx");
 assert.match(source,/rpc\("ifund_owner_campaign_engagement"\)/);
 assert.doesNotMatch(source,/\.insert\(|\.update\(|\.delete\(|base44|\/functions\/v1/);
 assert.match(source,/No AI credits used/);
 assert.match(source,/No checklist priorities were identified/);
 assert.match(team,/selected === "nexus"/);
});

test("ZENITH highlights verified recent capture dropoffs, without inventing income",()=>{
 const rows=[{campaign_id:"a",campaign_title:"A",campaign_status:"active",verified_captures:4,active_followers:6}];
 const trend=[{campaign_id:"a",new_verified_captures_7d:0,new_verified_captures_30d:4}];
 const actions=nexusCampaignPriorities(rows,trend);
 assert.equal(actions[0].campaignId,"a");
 assert.match(actions[0].label,/past week's fundraising momentum/);
 assert.match(actions[0].why,/provider-verified/);
 assert.deepEqual(nexusCampaignPriorities(rows,[{campaign_id:"a",new_verified_captures_7d:null,new_verified_captures_30d:4}]),[]);
 const source=read("../src/components/agents/NexusBrief.jsx");
 assert.match(source,/rpc\("ifund_owner_growth_trends"\)/);
});
