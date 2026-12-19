// Per-owner, per-tab recovery across reloads and route changes. Never store
// campaign text, credentials, or a claim that a server action succeeded.
import {ACTION_LABELS, UUID} from "./nexusCampaignActions.mjs";
const PREFIX="ifund:nexus:pending:v1:";
const writes=new Set([...Object.keys(ACTION_LABELS).filter(t=>t!=="campaign_list_grants"), "requestManagedConnectionAction"]);
function key(owner){if(!UUID.test(owner||""))throw Error("Verify your account.");return PREFIX+owner;}
function valid(p){return p&&UUID.test(p.id||"")&&writes.has(p.tool)&&/^[a-f0-9]{64}$/.test(p.fingerprint||"")&&(p.tool==="campaign_create"?p.campaignId===null:p.tool==="requestManagedConnectionAction"?(p.campaignId===null||UUID.test(p.campaignId||"")):UUID.test(p.campaignId||""));}
export function readPendingCampaignRequest(storage,owner){
 const value=storage.getItem(key(owner));
 if(value===null)return null;
 let p;try{p=JSON.parse(value);}catch{throw Error("Previous request reference is unreadable.");}
 if(!valid(p))throw Error("Previous request reference is unreadable.");
 return p;
}
export async function campaignRequestFingerprint(prepared,cryptoApi=globalThis.crypto){
 const data=new TextEncoder().encode(JSON.stringify([prepared.command,prepared.campaignId]));
 return Array.from(new Uint8Array(await cryptoApi.subtle.digest("SHA-256",data)),n=>n.toString(16).padStart(2,"0")).join("");
}
export function reservePendingCampaignRequest(storage,owner,prepared,fingerprint,makeId=()=>crypto.randomUUID()){
 const prior=readPendingCampaignRequest(storage,owner);
 if(prior){
  if(prior.fingerprint!==fingerprint||prior.tool!==prepared.tool||prior.campaignId!==prepared.campaignId)throw Error("An earlier request is unconfirmed. Check its receipt before submitting a different action.");
  return prior;
 }
 const p={id:makeId(),tool:prepared.tool,campaignId:prepared.campaignId,fingerprint};
 if(!valid(p))throw Error("Request reference could not be saved.");
 storage.setItem(key(owner),JSON.stringify(p));
 if(readPendingCampaignRequest(storage,owner)?.id!==p.id)throw Error("Request reference could not be saved.");
 return p;
}
export function clearPendingCampaignRequest(storage,owner,id){
 const p=readPendingCampaignRequest(storage,owner);
 if(p?.id===id)storage.removeItem(key(owner));
}
