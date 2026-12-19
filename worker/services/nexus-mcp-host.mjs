// Request-scoped Nexus adapter. No public MCP transport or model-supplied
// identity. Existing chat authentication, quota and approval paths remain.
import { campaignActionSpecialist } from "../../apps/web/src/lib/nexusCampaignSpecialists.mjs";
import { agentOperationsD1 } from "./agent-operations-d1.mjs";
import { createToolRegistry } from "./tool-registry.js";
import { campaignManagerReadBindings, campaignManagerReadTools, campaignManagerPrivateBindings } from "./campaign-manager.mjs";
import { createMemberMcpWire } from "./member-mcp-wire.mjs";

const role = "chief_of_staff";
const revision = "nexus-member-mcp-v1";
const privateRevision = "nexus-campaign-private-v2";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const writeName = "manageAgentContentDraft";
const receiptReadName = "getVerifiedIFundIntegrationContext";
const draftKinds = new Set(["save_document_draft","save_budget_draft","save_media_brief",
  "save_application_draft","create_owner_task","save_message_draft","write_story","queue_external_publish"]);
const readCommands = new Map([
  ["campaign status","campaign_status"], ["what is my campaign status","campaign_status"],
  ["preview campaign story outline","campaign_story_draft"],
  ["preview campaign recommendations","campaign_recommendations"],
  ["preview campaign implementation plan","campaign_implementation_plan"],
  ["suggest campaign funding search queries","campaign_funding_search_queries"],
  ["preview campaign promotion copy","campaign_promo_draft"],
  ["publishing status",receiptReadName], ["show my publishing receipts",receiptReadName]
]);
const validId = x => typeof x === "string" && UUID.test(x);
export function nexusMcpReadIntent(question) {
  if (typeof question !== "string") return null;
  return readCommands.get(question.trim().toLowerCase().replace(/[?.!]$/,"")) || null;
}
function currentEvidence(env, kind, now) {
  const requiredRevision=kind==="campaign_private"?privateRevision:kind==="campaign_analysis"?"nexus-campaign-analysis-v2":revision;
  if (env?.IFUND_NEXUS_MCP_ENABLED !== "enabled") return null;
  let evidence;
  try { evidence = JSON.parse(env.IFUND_NEXUS_MCP_EVIDENCE || "{}")[kind]; } catch { return null; }
  if (evidence?.available !== true || evidence.tested_revision !== requiredRevision ||
      evidence.implementation_revision !== requiredRevision || evidence.cost_status !== "verified_free" ||
      !(Date.parse(evidence.valid_until) > now) || Date.parse(evidence.valid_until) > now + 7*86400000)
    return null;
  return {available:true,tested_revision:requiredRevision,implementation_revision:requiredRevision,cost_status:"verified_free",valid_until:evidence.valid_until};
}
function receiptVerified(result, action, campaignId) {
  const r = result?.action;
  if (result?.actions_performed !== true || r?.kind !== action.kind) return false;
  if (action.kind === "queue_external_publish")
    return r.published === false && r.platform === action.platform &&
      (validId(r.saved_record_id) || (r.platform === "facebook" && validId(r.review_id)));
  if (action.kind === "save_message_draft")
    return r.campaign_id === campaignId && validId(r.message_id);
  if (action.kind === "write_story")
    return r.campaign_id === campaignId && validId(campaignId) && r.story_saved_verified === true;
  return r.published === false && validId(r.saved_record_id);
}
const unconfirmed = () => ({answer:"I could not verify completion of that request. Check your saved work or review queue before trying again; I have not confirmed a publication or send.",actions_performed:false});

// Only call from an already authenticated, quota-reserved member chat.
// Invocation is bound to one server-selected action and one request ID.
// A disabled/stale MCP feature leaves the existing native executor intact.
export async function runNexusMcpAction({api, env, input, action, execute, clock = Date.now}) {
  if (input?.selected !== "nexus" || !validId(api?.user?.id) || !validId(input.requestId)) return null;
  const read = action ? null : nexusMcpReadIntent(input.question);
  const write = !!action && draftKinds.has(action.kind) && typeof execute === "function";
  if (!read && !write) return null;
  if (write && ["write_story","save_message_draft"].includes(action.kind) && !validId(input.campaignId)) return null;
  const receiptRead = read === receiptReadName;
  const evidence = currentEvidence(env, write ? "content_writes" : receiptRead ? "publish_receipts" : read==="campaign_recommendations"?"campaign_analysis":"campaign_reads", clock());
  if (!evidence && read==="campaign_recommendations") return {answer:"The verified Nexus campaign analysis is not available yet. Open your campaign analysis report for the local editorial and funding-pathway checks.",actions_performed:false,mcp:{tool:read,status:"not_authorized"}};
  if (!evidence) return null;
  const name = write ? writeName : read;
  if (read && !receiptRead && !validId(input.campaignId))
    return {answer:"Choose the saved campaign you want me to review, then ask again.",actions_performed:false};
  const owner = api.user.id;
  // Fresh checks for discovery and invocation; use exactly the JWT-bound
  // member API supplied by the enclosing chat route. Never elevate admin.
  const scope = async () => {
    if (api.user.id !== owner || await api.rpc("ifund_current_account_is_active") !== true ||
        await api.aiPermission((receiptRead || (write && action.kind === "queue_external_publish")) ? "outreach" : "campaign", false) !== true)
      return {allowed:false};
    const sub = await api.rpc("ifund_story_subscription",{});
    const level = sub?.admin_granted === true ? Math.max(1, Number.isInteger(sub.level) ? sub.level : 0)
      : sub?.active === true && Number.isInteger(sub.level) ? sub.level : 0;
    return {allowed:level>=1,owner_id:owner,role,plan_level:level};
  };
  let outcome, attempted = false;
  const bindings = write ? [{
    name:writeName, description:"Create or save the member's requested content; external posts are drafts or approval-queue items, not sends.",
    roles:[role],effect:"write", ...evidence,
    input_schema:{type:"object",properties:{},additionalProperties:false},
    validateInput(value) { if (Object.keys(value).length) throw Error("Unexpected options."); return {}; },
    async invoke({scope:authorized}) {
      if (authorized.owner_id !== owner || attempted) throw Error("Invalid execution scope.");
      attempted = true;
      outcome = await execute({api,env,action,campaignId:input.campaignId,requestId:input.requestId});
      return outcome;
    },
    verifyReceipt:result=>receiptVerified(result,action,input.campaignId),
    redact:result=>({actions_performed:true,action:result.action})
  }] : receiptRead ? [{
    name:receiptReadName, description:"Read saved publishing receipts for the authenticated member; never posts, retries or reads tokens.",
    roles:[role],effect:"read", ...evidence,
    input_schema:{type:"object",properties:{},additionalProperties:false},
    validateInput(value) { if (Object.keys(value).length) throw Error("Unexpected options."); return {}; },
    async invoke({scope:authorized}) {
      if (authorized.owner_id !== owner) throw Error("Invalid scope.");
      const rows=await api.rpc("ifund_my_publish_receipts",{});
      if (!Array.isArray(rows)) throw Error("Receipt read unavailable.");
      return rows.slice(0,5).map(row => {
        if (row?.provider !== "facebook_pages" || !validId(row.operation_id) ||
            !["pending","posted","failed"].includes(row.status)) throw Error("Invalid receipt.");
        const match=typeof row.provider_post_id==="string" && /^(\d+)_(\d+)$/.exec(row.provider_post_id);
        const verified=row.status==="posted" && match && match[1]===row.target_id;
        return {operation_id:row.operation_id,provider:"facebook_pages",
          status:verified?"posted":row.status==="failed"?"failed":"completion_unverified",
          post_url:verified?"https://www.facebook.com/"+match[1]+"/posts/"+match[2]:null};
      });
    },
    redact:result=>result
  }] : campaignManagerReadBindings({apiForScope:async authorized=>{
    if (authorized.owner_id !== owner) throw Error("Invalid scope.");
    return api;
  },evidence}).filter(binding=>binding.name===read);
  try {
    const audit = agentOperationsD1(env);
    if (write && !audit)
      return {answer:"The content action audit database is not enabled. No MCP action was executed.",actions_performed:false,mcp:{tool:name,status:"not_authorized"}};
    const registry=createToolRegistry({bindings,authorize:scope,clock,audit});
    const session=registry.createMemberMcpSession({role,requestContext:{requestId:input.requestId},discoverScope:scope});
    const handle=createMemberMcpWire({session,allowedCallNames:write?[writeName]:receiptRead?[receiptReadName]:campaignManagerReadTools});
    await handle({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"ifund-nexus",version:revision}}});
    await handle({jsonrpc:"2.0",method:"notifications/initialized"});
    const listed=await handle({jsonrpc:"2.0",id:2,method:"tools/list"});
    if (!listed?.result?.tools?.some(t=>t.name===name)) return {answer:"Your current permission or MCP tool eligibility could not be verified. No MCP action was executed.",actions_performed:false,mcp:{tool:name,status:"not_authorized"}};
    const result=await handle({jsonrpc:"2.0",id:3,method:"tools/call",params:{name,arguments:(write||receiptRead)?{}:{campaign_id:input.campaignId}}});
    if (result?.error || result?.result?.isError || !result?.result?.content?.[0]?.text) {
      // A denied or ambiguous write must never fall through to a second execution.
      if (attempted && outcome?.actions_performed === false && typeof outcome.answer === "string")
        return {...outcome,mcp:{tool:name,status:"not_confirmed"}};
      return {...unconfirmed(),mcp:{tool:name,status:"not_confirmed"}};
    }
    if (write) return {...outcome,mcp:{tool:name,status:"receipt_verified"}};
    const data=JSON.parse(result.result.content[0].text);
    if (receiptRead) {
      if (!Array.isArray(data)) return unconfirmed();
      const answer=data.length ? data.map(row=>"Facebook Pages • "+row.operation_id+": "+
        (row.status==="posted"?"Posted — "+row.post_url:row.status==="failed"?"Recorded refusal":"Completion unverified; check the provider before retrying")).join("\n") :
        "No recorded publishing attempts were returned for your account.";
      return {answer,actions_performed:false,mcp:{tool:name,status:"read_verified"}};
    }
    if (data.campaign_id !== input.campaignId.toLowerCase()) return unconfirmed();
    let answer;
    if (name==="campaign_status") {
      const goal=data.goal_cents===null?"No funding goal is set.":"Goal: USD "+(data.goal_cents/100).toFixed(2)+".";
      answer=data.title+" — saved status: "+data.status+". "+goal+" Verified donation totals are not available through this tool.";
    } else {
      const output=Array.isArray(data.result)?data.result.join("; "):data.result;
      answer=String(output).slice(0,1200)+"\n\nThis is an unsaved preview; no external action was taken.";
    }
    return {answer,actions_performed:false,mcp:{tool:name,status:"read_verified"}};
  } catch {
    return {...unconfirmed(),mcp:{tool:name,status:"not_confirmed"}};
  }
}

// Private campaign operations use the same authenticated chat host. This
// bounded command contract is explicit user input, not model-selected JSON.
// The mobile form generates this same contract. Consent changes require a separate
// exact owner-approval flow and are deliberately not callable here yet.
const privateWriteNames = new Set(["campaign_create","campaign_add_grant","campaign_update_grant","campaign_record_funding"]);
export function isNexusCampaignPrivateIntent(question) {
  if(typeof question!=="string")return false;
  const q=question.trim();
  return /^(?:list|show)(?: my| tracked)? grants[?.!]?$/i.test(q)||q.toLowerCase().startsWith("campaign manager campaign_");
}
export async function runNexusCampaignPrivateAction({api,env,input,clock=Date.now}) {
  if(input?.selected!=="nexus"||!validId(api?.user?.id)||!validId(input.requestId)||typeof input.question!=="string")return null;
  const q=input.question.trim(), list=/^(?:list|show)(?: my| tracked)? grants[?.!]?$/i.test(q);
  const cmd=/^campaign manager (campaign_[a-z_]+) (\{[\s\S]*\})$/.exec(q);
  if(!isNexusCampaignPrivateIntent(q))return null;
  const blocked=answer=>({answer,actions_performed:false,mcp:{tool:cmd?.[1]||"campaign_list_grants",status:"not_authorized"}});
  const name=list?"campaign_list_grants":cmd?.[1];
  if(!list&&(!cmd||!privateWriteNames.has(name)))return blocked("This campaign manager command is unavailable. Use the campaign workspace for preferences and other protected actions.");
  const specialist=campaignActionSpecialist(name);
  if(!specialist)return blocked("This campaign action has no verified specialist route.");
  const evidence=currentEvidence(env,"campaign_private",clock());
  if(!evidence)return blocked("Campaign manager actions are not verified for this environment yet.");
  // Private MCP calls are never enabled independently of the dedicated
  // operations recorder. The deployment evidence also expires.
  let audit;
  try{audit=agentOperationsD1(env);}catch{return blocked("The campaign action audit database is not verified.");}
  if(!audit)return blocked("The campaign action audit database is not enabled.");
  if(name!=="campaign_create"&&!validId(input.campaignId))return blocked("Choose the saved campaign first.");
  let args;
  try {
    args=list?{campaign_id:input.campaignId}:JSON.parse(cmd[2]);
    if(!args||typeof args!=="object"||Array.isArray(args)||(!list&&Object.keys(args).some(k=>["owner_id","campaign_id","request_id","__proto__","constructor","prototype"].includes(k))))throw Error("invalid input");
    if(!list)args={...args,request_id:input.requestId,...(name==="campaign_create"?{}:{campaign_id:input.campaignId})};
    else args={campaign_id:input.campaignId};
  }catch{return blocked("Use the campaign manager command with valid action fields only.");}
  const owner=api.user.id;
  const scope=async()=>{
    if(api.user.id!==owner||await api.rpc("ifund_current_account_is_active")!==true||await api.aiPermission("campaign",false)!==true)return {allowed:false};
    const sub=await api.rpc("ifund_story_subscription",{});
    const level=sub?.admin_granted===true?Math.max(1,Number.isInteger(sub.level)?sub.level:0):sub?.active===true&&Number.isInteger(sub.level)?sub.level:0;
    return {allowed:level>=1,owner_id:owner,role:specialist,plan_level:level};
  };
  try{
    const bindings=campaignManagerPrivateBindings({evidence,apiForScope:async authorized=>{if(authorized.owner_id!==owner)throw Error("Invalid scope");return api;}}).filter(b=>b.name===name);
    const registry=createToolRegistry({bindings,authorize:scope,clock,audit});
    const session=registry.createMemberMcpSession({role:specialist,requestContext:{requestId:input.requestId},discoverScope:scope});
    const wire=createMemberMcpWire({session,allowedCallNames:[name]});
    await wire({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"ifund-nexus",version:privateRevision}}});
    await wire({jsonrpc:"2.0",method:"notifications/initialized"});
    const result=await wire({jsonrpc:"2.0",id:2,method:"tools/call",params:{name,arguments:args}});
    if(result?.error||result?.result?.isError||!result?.result?.content?.[0]?.text)return {...unconfirmed(),mcp:{tool:name,status:"not_confirmed"}};
    const data=JSON.parse(result.result.content[0].text);
    if(list){
      const grants=data.grants||[];
      if(data.campaign_id!==input.campaignId.toLowerCase()||!Array.isArray(data.grants))return {...unconfirmed(),mcp:{tool:name,status:"not_confirmed"}};
      // The reply is bounded by chat's paragraph/length limits. Name the
      // sample and count explicitly instead of silently truncating rows.
      const shown=grants.slice(0,4);
      const answer=grants.length
        ? (grants.length===100?"At least 100":String(grants.length))+" tracked grants returned. Showing "+shown.length+" "+(grants.length>shown.length?"most recently updated records":"records")+"; use Campaign actions → Update a tracked grant to view the available records.\n\n"+shown.map(g=>g.name+" — "+g.funder+" ("+g.status+", revision "+g.revision+")").join("; ")
        : "No tracked grants for this campaign.";
      return {answer,actions_performed:false,mcp:{tool:name,status:"read_verified",specialist,campaign_id:data.campaign_id}};
    }
    return {answer:name==="campaign_create"?"Campaign draft created.":name==="campaign_record_funding"?"Owner-reported funding recorded. No payment was processed.": "Grant record saved.",actions_performed:true,action:{kind:name,...data},mcp:{tool:name,status:"receipt_verified",specialist}};
  }catch{return {...unconfirmed(),mcp:{tool:name,status:"not_confirmed"}};}
}
