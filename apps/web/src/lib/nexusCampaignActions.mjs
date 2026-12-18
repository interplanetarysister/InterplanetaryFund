// User-selected campaign operations only. The server still validates all
// fields, fresh membership/consent, ownership and durable write receipts.
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const GRANT_STATES=Object.freeze(["Researching","Preparing","Submitted","Awarded","Declined","Withdrawn"]);
export const ACTION_LABELS=Object.freeze({
 campaign_create:"Create a private campaign draft",campaign_add_grant:"Track a grant",
 campaign_update_grant:"Update a tracked grant",campaign_record_funding:"Record reported funding",
 campaign_list_grants:"List tracked grants"
});
function txt(value,max,required=false) {
 if(typeof value!=="string"||value.length>max||(required&&!value.trim()))throw Error("Fill in the required fields.");
 return value.trim();
}
function amount(value) {
 value=txt(value,14,true);
 if(!/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(value)||Number(value)<=0||Number(value)>1e9)throw Error("Enter a positive USD amount with at most two decimal places.");
 return value;
}
export function prepareCampaignAction(tool,fields,campaignId,grant=null) {
 if(!Object.hasOwn(ACTION_LABELS,tool))throw Error("Choose an available action.");
 if(tool!=="campaign_create"&&!UUID.test(campaignId||""))throw Error("Choose your campaign.");
 let payload;
 if(tool==="campaign_create")payload={name:txt(fields.name,100,true),description:txt(fields.description,700,true),goal:amount(fields.goal),currency:"USD",audience:txt(fields.audience||"",300),location:txt(fields.location||"",200),impact:txt(fields.impact||"",400)};
 if(tool==="campaign_add_grant") {
  const deadline=txt(fields.deadline||"",10);
  if(deadline&&(!/^\d{4}-\d{2}-\d{2}$/.test(deadline)||!Number.isFinite(Date.parse(deadline))||new Date(deadline).toISOString().slice(0,10)!==deadline))throw Error("Choose a valid deadline.");
  payload={name:txt(fields.name,100,true),funder:txt(fields.funder,100,true),deadline,notes:txt(fields.notes||"",500)};
 }
 if(tool==="campaign_update_grant") {
  if(!grant||!UUID.test(grant.id||"")||grant.campaign_id!==campaignId||!Number.isSafeInteger(grant.revision)||grant.revision<1||!GRANT_STATES.includes(fields.status))throw Error("Reload and select a tracked grant.");
  payload={grant_id:grant.id,expected_revision:grant.revision,status:fields.status,...(fields.notes!==undefined?{notes:txt(fields.notes,500)}:{})};
 }
 if(tool==="campaign_record_funding")payload={amount:amount(fields.amount),currency:"USD",source:txt(fields.source,200,true),source_reference:txt(fields.source_reference,200,true)};
 const command=tool==="campaign_list_grants"?"list my grants":"campaign manager "+tool+" "+JSON.stringify(payload);
 if(command.length>2000)throw Error("Shorten the request to fit the chat limit.");
 return {command,tool,campaignId:tool==="campaign_create"?null:campaignId,
  summary:ACTION_LABELS[tool]+(tool==="campaign_create"||tool==="campaign_add_grant"?": "+payload.name:tool==="campaign_update_grant"?": "+grant.name+" → "+payload.status:tool==="campaign_record_funding"?": USD "+payload.amount:"")};
}
// Stored user chat text is not a verified completion receipt.
export function displayCampaignActionRequest(value) {
 if(typeof value!=="string")return value;
 const match=/^campaign manager (campaign_[a-z_]+) (\{[\s\S]*\})$/.exec(value);
 if(!match||!Object.hasOwn(ACTION_LABELS,match[1]))return value;
 try {
  const p=JSON.parse(match[2]);
  if(!p||typeof p!=="object"||Array.isArray(p))return value;
  const summary=ACTION_LABELS[match[1]];
  const detail=typeof p.name==="string"?p.name.slice(0,100):match[1]==="campaign_record_funding"&&typeof p.amount==="string"? "USD "+p.amount.slice(0,14):match[1]==="campaign_update_grant"&&GRANT_STATES.includes(p.status)?p.status:"";
  return summary+(detail?": "+detail:"");
 }catch{return value;}
}
