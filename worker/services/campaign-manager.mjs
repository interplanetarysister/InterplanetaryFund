// Native, transport-neutral IFund MCP contracts. No local JSON database,
// provider calls, or financial writes. Only a trusted registry host may bind
// these functions to the currently authenticated member API.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const role = "chief_of_staff";
const reads = Object.freeze({
  campaign_status: "Read the selected campaign's saved status and goal; funding totals are unavailable until a verified ledger read is bound.",
  campaign_story_draft: "Prepare an unsaved story outline from the selected campaign. No AI generation or publishing.",
  campaign_recommendations: "Prepare an unsaved practical checklist for the selected campaign.",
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
export async function readCampaignManagerRecord(api, owner, id) {
  id = campaignId(id);
  if (!UUID.test(owner || "") || api?.user?.id !== owner || typeof api.rest !== "function") throw Error("Member authorization required.");
  const rows = await api.rest("GET", "/rest/v1/ifund_campaigns?select="+cols+"&id=eq."+id+"&owner_id=eq."+owner+"&limit=2");
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row || row.id !== id || row.owner_id !== owner || typeof row.title !== "string" ||
      (row.summary !== null && typeof row.summary !== "string") || !["draft","active","paused"].includes(row.status)) throw Error("Campaign unavailable.");
  // Never infer a donation/withdrawal balance from the campaign row.
  const amount = row.goal_amount;
  let goalCents = null;
  if (amount !== null && amount !== undefined && amount !== 0 && !/^0(?:\.0{1,2})?$/.test(String(amount))) goalCents = positiveUsdCents(amount);
  return {campaign_id:id,title:row.title,summary:row.summary ?? "",category:typeof row.category === "string" ? row.category : "",status:row.status,
    goal_cents:goalCents,currency:"USD",updated_at:row.updated_at,
    funding:{status:"unavailable",verified_cents:null}};
}
function template(name, c, input) {
  const goal = c.goal_cents === null ? "Set a funding goal." : "Goal: USD "+(c.goal_cents/100).toFixed(2)+".";
  switch(name) {
    case "campaign_story_draft": return c.title+"\n"+c.summary+"\n"+goal+" Add a consented example, budget and measurable benefit.";
    case "campaign_recommendations": return goal+" Break the budget into milestones, define outcomes, and review accessibility and permissions.";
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
      const c=await readCampaignManagerRecord(api,scope.owner_id,input.campaign_id);
      if(name==="campaign_status") return c;
      return {campaign_id:c.campaign_id,kind:"template",saved:false,external_action:false,
        result:template(name,c,input)};
    },
    // Output shape excludes owner ID, bearer, credentials and raw upstream data.
    redact:result=>result
  }));
}
