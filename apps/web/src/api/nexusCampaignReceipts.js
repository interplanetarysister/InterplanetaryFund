import {memberIdentity} from "../lib/guestAccess.js";
import {UUID,GRANT_STATES} from "../lib/nexusCampaignActions.mjs";
async function verify(client,owner) {
 const r=await client.auth.getUser();
 if(r.error||!memberIdentity(r.data?.user)||r.data.user.id!==owner||!UUID.test(owner||""))throw Error("Your account could not be verified.");
}
export function projectCampaignReceipt(row,owner) {
 const a=row?.result;
 if(row?.owner_id!==owner||!UUID.test(row.request_id||"")||!UUID.test(row.campaign_id||"")||
  a?.operation!==row.operation||a.request_id!==row.request_id||a.campaign_id!==row.campaign_id||
  typeof row.recorded_at!=="string"||!Number.isFinite(Date.parse(row.recorded_at)))throw Error("Campaign receipt could not be verified.");
 const base={tool:row.operation,status:"receipt_verified",campaign_id:row.campaign_id,request_id:row.request_id,recorded_at:row.recorded_at};
 if(row.operation==="campaign_create"&&a.status==="draft"&&a.currency==="USD"&&Number.isSafeInteger(a.goal_cents)&&a.goal_cents>0)return base;
 if(row.operation==="campaign_record_funding"&&UUID.test(a.funding_id||"")&&a.currency==="USD"&&a.provenance==="owner_reported"&&a.payment_processed===false&&Number.isSafeInteger(a.amount_cents)&&a.amount_cents>0)return {...base,funding_id:a.funding_id,amount_cents:a.amount_cents};
 if(["campaign_add_grant","campaign_update_grant"].includes(row.operation)&&UUID.test(a.grant_id||"")&&a.provenance==="owner_reported"&&GRANT_STATES.includes(a.status)&&Number.isSafeInteger(a.revision)&&a.revision>0)return {...base,grant_id:a.grant_id,grant_status:a.status,revision:a.revision};
 if(row.operation==="campaign_outreach_opt_in"&&["email","facebook","instagram","linkedin","youtube","manual"].includes(a.channel)&&typeof a.enabled==="boolean"&&a.external_action_authorized===false&&Number.isSafeInteger(a.revision)&&a.revision>0)return {...base,channel:a.channel,enabled:a.enabled,revision:a.revision};
 throw Error("Campaign receipt could not be verified.");
}
// Never recover by replaying a write or trusting editable chat text.
export async function loadNexusCampaignReceipts(client,{ownerId,campaignId=null,requestId=null}) {
 await verify(client,ownerId);
 let query=client.from("ifund_campaign_manager_receipts").select("owner_id,request_id,campaign_id,operation,result,recorded_at").eq("owner_id",ownerId);
 if(campaignId!==null){if(!UUID.test(campaignId))throw Error("Invalid campaign.");query=query.eq("campaign_id",campaignId);}
 if(requestId!==null){if(!UUID.test(requestId))throw Error("Invalid request.");query=query.eq("request_id",requestId);}
 const {data,error}=await query.order("recorded_at",{ascending:false}).limit(requestId?2:10);
 await verify(client,ownerId);
 if(error||!Array.isArray(data)||data.length>(requestId?1:10)||
 data.some(r=>(campaignId&&r.campaign_id!==campaignId)||(requestId&&r.request_id!==requestId)))throw Error("Saved action receipts could not be loaded.");
 return data.map(row=>projectCampaignReceipt(row,ownerId));
}
export async function loadNexusTrackedGrants(client,{ownerId,campaignId}) {
 await verify(client,ownerId);
 if(!UUID.test(campaignId||""))throw Error("Choose your campaign.");
 const {data,error}=await client.from("ifund_campaign_grant_tracker")
 .select("id,owner_id,campaign_id,name,funder,status,revision").eq("owner_id",ownerId).eq("campaign_id",campaignId).order("updated_at",{ascending:false}).limit(100);
 await verify(client,ownerId);
 if(error||!Array.isArray(data)||data.length>100||data.some(r=>r.owner_id!==ownerId||r.campaign_id!==campaignId||!UUID.test(r.id||"")||typeof r.name!=="string"||typeof r.funder!=="string"||!GRANT_STATES.includes(r.status)||!Number.isSafeInteger(r.revision)||r.revision<1))throw Error("Grant records could not be verified.");
 return data.map(({id,campaign_id,name,funder,status,revision})=>({id,campaign_id,name,funder,status,revision}));
}
