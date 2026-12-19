import { summarizeCampaignAnalysis } from "../../apps/web/src/lib/campaignAnalysisReport.mjs";
// Native, transport-neutral IFund MCP contracts. No local JSON database,
// provider calls, or financial writes. Only a trusted registry host may bind
// these functions to the currently authenticated member API.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const role = "chief_of_staff";
const reads = Object.freeze({
  campaign_status: "Read the selected campaign's saved status and goal; funding totals are unavailable until a verified ledger read is bound.",
  campaign_story_draft: "Prepare an unsaved story outline from the selected campaign. No AI generation or publishing.",
  campaign_recommendations: "Analyze the selected campaign using the same editorial completeness and funding pathway checks as the member report.",
  campaign_implementation_plan: "Prepare an unsaved project plan for the selected campaign; no task is dispatched.",
  campaign_funding_search_queries: "Suggest queries for funding research; no search is performed.",
  campaign_promo_draft: "Prepare unsaved promotion copy for review; no message is sent or posted."
});
export const campaignManagerReadTools = Object.freeze(Object.keys(reads));
export const campaignManagerToolsForRole = id => id === role ? campaignManagerReadTools : [];

function object(input, keys) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Object.keys(input).some(k => !keys.includes(k))) throw Error("Invalid campaign options.");
}
function text(value, max, optional = false) {
  if (value === undefined && optional) return "";
  if (typeof value !== "string" || value.length > max) throw Error("Invalid campaign text.");
  const result = value.trim();
  if (!optional && !result) throw Error("Campaign text is required.");
  return result;
}
export function campaignId(value) {
  if (typeof value !== "string" || !UUID.test(value)) throw Error("Choose a saved campaign.");
  return value.toLowerCase();
}
export function positiveUsdCents(value) {
  // Decimal string or JSON number; reject rounding, exponent notation, very
  // small positive values, invalid currency precision and unsafe integers.
  if (!["string","number"].includes(typeof value)) throw Error("Enter a valid USD amount.");
  const s = String(value);
  if (!/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(s)) throw Error("Enter USD with up to two decimal places.");
  const [whole, fraction = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2,"0"));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 100_000_000_000) throw Error("Enter a positive USD amount within the supported limit.");
  return cents;
}
// First repair contract for subsequent additive campaign creation. Returning
// validated inputs does not create a campaign, reset grants or inherit consent.
export function validateCampaignCreate(input) {
  object(input, ["name","description","goal","currency","audience","location","impact"]);
  if (typeof input.currency !== "string" || input.currency.toUpperCase() !== "USD") throw Error("IFund campaign goals must use USD.");
  return {name:text(input.name,100), description:text(input.description,700),
    goalCents:positiveUsdCents(input.goal), currency:"USD",
    audience:text(input.audience,300,true), location:text(input.location,200,true),
    impact:text(input.impact,400,true)};
}
export function validateCampaignGrantUpdate(input) {
  object(input, ["campaign_id","grant_id","status","notes"]);
  const status = text(input.status,60);
  if (!["Researching","Preparing","Submitted","Awarded","Declined","Withdrawn"].includes(status)) throw Error("Choose a supported grant status.");
  return {campaign_id:campaignId(input.campaign_id),grant_id:campaignId(input.grant_id),status,notes:text(input.notes,500,true)};
}
export function validateCampaignManagerRead(name, input) {
  if (!Object.hasOwn(reads,name)) throw Error("Tool unavailable.");
  object(input, name === "campaign_funding_search_queries" ? ["campaign_id","region","topic"] : ["campaign_id"]);
  const normalized = {campaign_id:campaignId(input.campaign_id)};
  if (name === "campaign_funding_search_queries") Object.assign(normalized,{region:text(input.region,100,true),topic:text(input.topic,100,true)});
  return normalized;
}
const cols = "id,owner_id,title,summary,category,goal_amount,status,updated_at";
export async function readCampaignManagerRecord(api, owner, id, includeAnalysis = false) {
  id = campaignId(id);
  if (!UUID.test(owner || "") || api?.user?.id !== owner || typeof api.rest !== "function") throw Error("Member authorization required.");
  const rows = await api.rest("GET", "/rest/v1/ifund_campaigns?select="+cols+(includeAnalysis?",story,cover_image_url":"")+"&id=eq."+id+"&owner_id=eq."+owner+"&limit=2");
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row || row.id !== id || row.owner_id !== owner || typeof row.title !== "string" ||
      (row.summary !== null && typeof row.summary !== "string") || !["draft","active","paused"].includes(row.status)) throw Error("Campaign unavailable.");
  // Never infer a donation/withdrawal balance from the campaign row.
  const amount = row.goal_amount;
  let goalCents = null;
  if (amount !== null && amount !== undefined && amount !== 0 && !/^0(?:\.0{1,2})?$/.test(String(amount))) goalCents = positiveUsdCents(amount);
  if (includeAnalysis && ![row.story,row.cover_image_url].every(v=>v===null||typeof v==="string")) throw Error("Analysis fields unavailable.");
  return {campaign_id:id,title:row.title,summary:row.summary ?? "",category:typeof row.category === "string" ? row.category : "",status:row.status,
    goal_cents:goalCents,currency:"USD",updated_at:row.updated_at,
    funding:{status:"unavailable",verified_cents:null},
    ...(includeAnalysis?{story:row.story??"",cover_image_url:row.cover_image_url??""}:{})};
}
function template(name, c, input) {
  const goal = c.goal_cents === null ? "Set a funding goal." : "Goal: USD "+(c.goal_cents/100).toFixed(2)+".";
  switch(name) {
    case "campaign_story_draft": return c.title+"\n"+c.summary+"\n"+goal+" Add a consented example, budget and measurable benefit.";
    case "campaign_recommendations": return summarizeCampaignAnalysis({...c,goal_amount:c.goal_cents===null?null:c.goal_cents/100});
    case "campaign_implementation_plan": return c.title+"\nConfirm scope, budget, owners, dates, safeguards, evidence and close-out reporting.";
    case "campaign_funding_search_queries": return [input.region+" grants "+(input.topic||c.category||"community projects"),"foundation funding "+(input.topic||c.category||"community projects"),"official eligibility and application deadlines"].map(s=>s.trim());
    case "campaign_promo_draft": return "Support "+c.title+": "+c.summary+" "+goal+" Review before sharing through approved channels.";
    default: throw Error("Tool unavailable.");
  }
}
// Availability evidence comes from the host; neither these declarations nor
// the tests themselves authorize production discovery.
export function campaignManagerReadBindings({ apiForScope, evidence }) {
  if(typeof apiForScope !== "function") throw Error("Trusted member API is required.");
  return campaignManagerReadTools.map(name=>({
    name,description:reads[name],roles:[role],effect:"read",
    input_schema:{type:"object",additionalProperties:false,required:["campaign_id"],properties:{
      campaign_id:{type:"string",format:"uuid"},
      ...(name==="campaign_funding_search_queries"?{region:{type:"string",maxLength:100},topic:{type:"string",maxLength:100}}:{})
    }},
    available:evidence?.available===true,tested_revision:evidence?.tested_revision,
    implementation_revision:evidence?.implementation_revision,cost_status:evidence?.cost_status,valid_until:evidence?.valid_until,
    validateInput:input=>validateCampaignManagerRead(name,input),
    async invoke({input,scope}) {
      const api=await apiForScope(scope);
      const c=await readCampaignManagerRecord(api,scope.owner_id,input.campaign_id,name==="campaign_recommendations");
      if(name==="campaign_status") return c;
      return {campaign_id:c.campaign_id,kind:"template",saved:false,external_action:false,
        result:template(name,c,input)};
    },
    // Output shape excludes owner ID, bearer, credentials and raw upstream data.
    redact:result=>result
  }));
}

// Private owner data mutations. The trusted member host still must verify
// current consent and eligibility before invoking these registry bindings.
// The receipt is from a single transactional Supabase RPC, never model text.
const writeFields = Object.freeze({
  campaign_create:["request_id","name","description","goal","currency","audience","location","impact"],
  campaign_add_grant:["campaign_id","request_id","name","funder","deadline","notes"],
  campaign_update_grant:["campaign_id","request_id","grant_id","expected_revision","status","notes"],
  campaign_record_funding:["campaign_id","request_id","amount","currency","source","source_reference"],
  campaign_outreach_opt_in:["campaign_id","request_id","channel","enabled","expected_revision"]
});
export const campaignManagerWriteTools=Object.freeze(Object.keys(writeFields));
export const campaignManagerPrivateTools=Object.freeze([...campaignManagerWriteTools,"campaign_list_grants"]);
const scopedRoles={
 campaign_create:["chief_of_staff"],
 campaign_add_grant:["chief_of_staff","strategy_agent","connection_discovery_agent","finance_agent"],
 campaign_update_grant:["chief_of_staff","strategy_agent","connection_discovery_agent","finance_agent"],
 campaign_list_grants:["chief_of_staff","strategy_agent","connection_discovery_agent","finance_agent"],
 campaign_record_funding:["chief_of_staff","finance_agent"],
 campaign_outreach_opt_in:["chief_of_staff","outreach_agent","communications_agent"]
};
export function campaignPrivateToolsForRole(id){return campaignManagerPrivateTools.filter(name=>scopedRoles[name].includes(id));}
function revision(value, allowZero=false){
 if(!Number.isSafeInteger(value)||value<(allowZero?0:1)||value>999999999999999)throw Error("Reload the saved record.");
 return value;
}
export function validateCampaignPrivate(name,input){
 if(name==="campaign_list_grants"){
   object(input,["campaign_id"]);return {campaign_id:campaignId(input.campaign_id)};
 }
 if(!Object.hasOwn(writeFields,name))throw Error("Unsupported action.");
 object(input,writeFields[name]);
 if(name==="campaign_create"){
   const {request_id,...rest}=input;const v=validateCampaignCreate(rest);
   return {request_id:campaignId(request_id),payload:{name:v.name,description:v.description,goal_cents:v.goalCents,currency:v.currency,audience:v.audience,location:v.location,impact:v.impact}};
 }
 const normalized={campaign_id:campaignId(input.campaign_id),request_id:campaignId(input.request_id)};
 if(name==="campaign_add_grant"){
   const deadline=text(input.deadline,10,true);
   if(deadline&&(!/^\d{4}-\d{2}-\d{2}$/.test(deadline)||!Number.isFinite(Date.parse(deadline))||new Date(deadline).toISOString().slice(0,10)!==deadline))throw Error("Invalid deadline.");
   return {...normalized,payload:{name:text(input.name,100),funder:text(input.funder,100),deadline,notes:text(input.notes,500,true)}};
 }
 if(name==="campaign_update_grant"){
   const update=validateCampaignGrantUpdate({campaign_id:input.campaign_id,grant_id:input.grant_id,status:input.status,notes:input.notes});
   return {...normalized,payload:{grant_id:update.grant_id,status:update.status,...(input.notes===undefined?{}:{notes:update.notes}),expected_revision:revision(input.expected_revision)}};
 }
 if(name==="campaign_record_funding"){
   if(input.currency!=="USD")throw Error("Choose USD.");
   return {...normalized,payload:{amount_cents:positiveUsdCents(input.amount),currency:"USD",source:text(input.source,200),source_reference:text(input.source_reference,200)}};
 }
 if(!["email","facebook","instagram","linkedin","youtube","manual"].includes(input.channel)||typeof input.enabled!=="boolean")throw Error("Choose an outreach preference.");
 return {...normalized,payload:{channel:input.channel,enabled:input.enabled,expected_revision:revision(input.expected_revision,true)}};
}
function receiptMatches(name,result,input){
 if(!result||result.operation!==name||result.request_id!==input.request_id)return false;
 if(name==="campaign_create")return UUID.test(result.campaign_id||"")&&result.status==="draft"&&result.goal_cents===input.payload.goal_cents&&result.currency==="USD";
 if(result.campaign_id!==input.campaign_id)return false;
 const p=input.payload;
 if(name==="campaign_record_funding")return UUID.test(result.funding_id||"")&&result.amount_cents===p.amount_cents&&result.currency==="USD"&&result.provenance==="owner_reported"&&result.payment_processed===false;
 if(name==="campaign_add_grant")return UUID.test(result.grant_id||"")&&result.revision===1&&result.status==="Researching"&&result.provenance==="owner_reported";
 if(name==="campaign_update_grant")return result.grant_id===p.grant_id&&result.revision===p.expected_revision+1&&result.status===p.status&&result.provenance==="owner_reported";
 return result.channel===p.channel&&result.enabled===p.enabled&&result.revision===p.expected_revision+1&&result.external_action_authorized===false;
}
const prop={
 campaign_id:{type:"string",format:"uuid"},request_id:{type:"string",format:"uuid"},grant_id:{type:"string",format:"uuid"},
 name:{type:"string",maxLength:100},description:{type:"string",maxLength:700},goal:{anyOf:[{type:"number"},{type:"string"}]},audience:{type:"string",maxLength:300},location:{type:"string",maxLength:200},impact:{type:"string",maxLength:400},funder:{type:"string",maxLength:100},deadline:{type:"string",maxLength:10},notes:{type:"string",maxLength:500},
 status:{type:"string",enum:["Researching","Preparing","Submitted","Awarded","Declined","Withdrawn"]},expected_revision:{type:"integer",minimum:0},
 amount:{anyOf:[{type:"number"},{type:"string"}]},currency:{const:"USD"},source:{type:"string",maxLength:200},source_reference:{type:"string",maxLength:200},
 channel:{enum:["email","facebook","instagram","linkedin","youtube","manual"]},enabled:{type:"boolean"}
};
export function campaignManagerPrivateBindings({apiForScope,evidence}){
 if(typeof apiForScope!=="function")throw Error("Trusted member API required.");
 return campaignManagerPrivateTools.map(name=>{
  const fields=writeFields[name]||["campaign_id"],read=name==="campaign_list_grants";
  return {name,description:read?"List private tracked grants for the selected owned campaign.":"Perform the named private campaign action only after current owner authorization. No external action or payment processing.",
   roles:scopedRoles[name],effect:read?"read":"write",input_schema:{type:"object",additionalProperties:false,required:fields.filter(f=>!["deadline","notes","audience","location","impact"].includes(f)),properties:Object.fromEntries(fields.map(f=>[f,prop[f]]))},
   available:evidence?.available===true,tested_revision:evidence?.tested_revision,implementation_revision:evidence?.implementation_revision,cost_status:evidence?.cost_status,valid_until:evidence?.valid_until,
   validateInput:input=>validateCampaignPrivate(name,input),
   async invoke({input,scope}){
    const api=await apiForScope(scope);
    if(api?.user?.id!==scope.owner_id||!UUID.test(scope.owner_id||""))throw Error("Member authorization required.");
    if(read){
     await readCampaignManagerRecord(api,scope.owner_id,input.campaign_id,name==="campaign_recommendations");
     const rows=await api.rest("GET","/rest/v1/ifund_campaign_grant_tracker?select=id,owner_id,campaign_id,name,funder,deadline,notes,status,provenance,revision&owner_id=eq."+scope.owner_id+"&campaign_id=eq."+input.campaign_id+"&order=updated_at.desc,id&limit=100");
     if(!Array.isArray(rows)||rows.length>100||rows.some(r=>r.owner_id!==scope.owner_id||r.campaign_id!==input.campaign_id||!UUID.test(r.id||"")||r.provenance!=="owner_reported"||typeof r.name!=="string"||!r.name.trim()||r.name.length>100||typeof r.funder!=="string"||!r.funder.trim()||r.funder.length>100||!["Researching","Preparing","Submitted","Awarded","Declined","Withdrawn"].includes(r.status)||!Number.isSafeInteger(r.revision)||r.revision<1))throw Error("Grant read unavailable.");
     return {campaign_id:input.campaign_id,grants:rows.map(({id,name,funder,deadline,notes,status,provenance,revision})=>({id,name,funder,deadline,notes,status,provenance,revision}))};
    }
    if(typeof api.rpc!=="function")throw Error("Campaign mutation unavailable.");
    if(name==="campaign_create")return api.rpc("ifund_campaign_manager_create",{p_request_id:input.request_id,p_input:input.payload});
    return api.rpc("ifund_campaign_manager_write",{p_campaign_id:input.campaign_id,p_request_id:input.request_id,p_operation:name,p_input:input.payload});
   },
   ...(read?{}:{verifyReceipt:(result,scope,input)=>receiptMatches(name,result,input)}),
   redact:r=>{
    if(read)return r;
    const base={operation:r.operation,request_id:r.request_id,campaign_id:r.campaign_id};
    if(name==="campaign_create")return {...base,status:r.status,goal_cents:r.goal_cents,currency:r.currency};
    if(name==="campaign_record_funding")return {...base,funding_id:r.funding_id,amount_cents:r.amount_cents,currency:r.currency,provenance:r.provenance,payment_processed:r.payment_processed};
    if(name==="campaign_outreach_opt_in")return {...base,channel:r.channel,enabled:r.enabled,revision:r.revision,external_action_authorized:r.external_action_authorized};
    return {...base,grant_id:r.grant_id,revision:r.revision,status:r.status,provenance:r.provenance};
   }
  };
 });
}
