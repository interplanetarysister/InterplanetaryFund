import { campaignRequestFingerprint, reservePendingCampaignRequest, clearPendingCampaignRequest } from "./nexusPendingCampaignRequest.mjs";
// One user-initiated request to the IFund specialist gateway. Agents
// implement work on the member's own campaigns/content and return receipts.
// Authenticated state is independently checked before AND after the request.
import { campaignActionSpecialistLabel } from "./nexusCampaignSpecialists.mjs";
import { memberIdentity } from "./guestAccess.js";

export const TEAM_QUESTION_LIMIT=2000;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const privateTools=new Set(["campaign_create","campaign_add_grant","campaign_update_grant","campaign_record_funding"]);
const mcpTools=new Set([...privateTools,"campaign_list_grants","campaign_status","campaign_story_draft","campaign_recommendations","campaign_implementation_plan","campaign_funding_search_queries","campaign_promo_draft","manageAgentContentDraft","getVerifiedIFundIntegrationContext","listConnections","requestManagedConnectionAction"]);
function projectMcp(result, requestId, campaignId) {
  const m=result.mcp, a=result.action;
  if(result.agent!=="nexus" || !mcpTools.has(m?.tool) ||
    !["receipt_verified","read_verified","not_authorized","not_confirmed"].includes(m.status)) return null;
  if(m.status==="receipt_verified" && result.actions_performed!==true ||
    m.status!=="receipt_verified" && result.actions_performed!==false) return null;
  const writeTool=privateTools.has(m.tool)||m.tool==="manageAgentContentDraft"||m.tool==="requestManagedConnectionAction";
  const specialist=campaignActionSpecialistLabel(m.tool,m.specialist)?m.specialist:null;
  if(m.specialist!==undefined&&!specialist)return null;
  if((m.status==="receipt_verified"&&!writeTool)||(m.status==="read_verified"&&writeTool)) return null;
  if(m.status==="receipt_verified" && m.tool==="manageAgentContentDraft") {
    if(a?.kind==="write_story") {
      if(!UUID.test(a.campaign_id||"")||a.campaign_id!==campaignId||a.story_saved_verified!==true) return null;
    } else if(a?.kind==="save_message_draft") {
      if(!UUID.test(a.message_id||"")||a.campaign_id!==campaignId) return null;
    } else if(a?.kind==="queue_external_publish") {
      if(a.published!==false||(!UUID.test(a.saved_record_id||"")&&!(a.platform==="facebook"&&UUID.test(a.review_id||"")))) return null;
    } else if(!["save_document_draft","save_budget_draft","save_media_brief","save_application_draft","create_owner_task"].includes(a?.kind)||
      a.published!==false||!UUID.test(a.saved_record_id||"")) return null;
  }
  if(m.status==="receipt_verified" && m.tool==="requestManagedConnectionAction") {
    if(!specialist||a?.kind!=="connection_help_request"||a.request_id!==requestId||
      !UUID.test(a.connection_request_id||"")||a.campaign_id!==campaignId||a.provider_executed!==false||
      !["connect","create_account","repair","reauthorize"].includes(a.operation)||typeof a.provider!=="string"||!/^[a-z0-9_]+$/.test(a.provider))return null;
    return {tool:m.tool,status:m.status,specialist,connection_request_id:a.connection_request_id};
  }
  if(m.status==="receipt_verified" && privateTools.has(m.tool)) {
    if(a?.kind!==m.tool || a.operation!==m.tool || a.request_id!==requestId || !UUID.test(a.campaign_id||"") ||
      (m.tool!=="campaign_create" && a.campaign_id!==campaignId)) return null;
    if(m.tool==="campaign_create" && (a.status!=="draft" || a.currency!=="USD" || !Number.isSafeInteger(a.goal_cents) || a.goal_cents<1)) return null;
    if(m.tool==="campaign_record_funding" && (!UUID.test(a.funding_id||"") || a.payment_processed!==false ||
      a.provenance!=="owner_reported" || a.currency!=="USD" || !Number.isSafeInteger(a.amount_cents) || a.amount_cents<1)) return null;
    if(["campaign_add_grant","campaign_update_grant"].includes(m.tool) && (!UUID.test(a.grant_id||"") ||
      a.provenance!=="owner_reported" || !Number.isSafeInteger(a.revision) || a.revision<1 ||
      !["Researching","Preparing","Submitted","Awarded","Declined","Withdrawn"].includes(a.status))) return null;
    return {tool:m.tool,status:m.status,campaign_id:a.campaign_id,...(specialist?{specialist}:{}),
      ...(m.tool==="campaign_record_funding"?{funding_id:a.funding_id,amount_cents:a.amount_cents}:{}),
      ...(m.tool==="campaign_add_grant"||m.tool==="campaign_update_grant"?{grant_id:a.grant_id,revision:a.revision,grant_status:a.status}:{})};
  }
  if(m.tool==="campaign_list_grants"&&m.status==="read_verified"&&specialist){
    if(!UUID.test(m.campaign_id||"")||m.campaign_id!==campaignId)return null;
    return {tool:m.tool,status:m.status,specialist,campaign_id:m.campaign_id};
  }
  return {tool:m.tool,status:m.status,...(specialist?{specialist}:{})};
}
export async function askIFundAgent(client,{question,agent="auto",ownerId,campaignId=null,goalTitle=null,fetcher=fetch,signal,requestId=crypto.randomUUID(),recoveryStorage}){
  if(typeof question!=="string" || question.trim().length<1 ||
     question.length>TEAM_QUESTION_LIMIT)
    throw Error("Enter a message of 1–2,000 characters.");
  const current=await client.auth.getUser();
  if(current.error || !memberIdentity(current.data?.user) ||
     current.data.user.id!==ownerId)
    throw Error("Your account changed. Please sign in again.");
  const session=await client.auth.getSession();
  if(session.error || session.data?.session?.user?.id!==ownerId ||
     !session.data.session.access_token)
    throw Error("Your session could not be confirmed.");
  if(!UUID.test(requestId||""))throw Error("Invalid request reference.");
  // Connection requests are mutations even when typed into generic chat.
  // Recover the same native idempotency reference across a lost response and
  // reload, without storing the raw command or connection credentials.
  const connectionWrite=/^request connection help(?:\s|$)/i.test(question.trim());
  if(connectionWrite){
    const backing=recoveryStorage||globalThis.sessionStorage;
    if(!backing)throw Error("Connection request recovery storage is unavailable.");
    // Keep this family separate from the campaign action panel's pending slot.
    recoveryStorage={getItem:key=>backing.getItem("connection:"+key),setItem:(key,value)=>backing.setItem("connection:"+key,value),removeItem:key=>backing.removeItem("connection:"+key)};
    const prepared={tool:"requestManagedConnectionAction",command:question.trim(),campaignId};
    const fingerprint=await campaignRequestFingerprint(prepared);
    requestId=reservePendingCampaignRequest(recoveryStorage,ownerId,prepared,fingerprint,()=>requestId).id;
  }
  const response=await fetcher("/api/agents/team/question",{
    method:"POST",
    headers:{"Content-Type":"application/json",
      Authorization:"Bearer "+session.data.session.access_token},
    body:JSON.stringify({request_id:requestId,question:question.trim(),agent,
      // Optional subject context: when the surface is discussing one
      // campaign/goal, naming it lets the team scope refined knowledge and
      // history to that subject instead of the member's latest activity.
      ...(campaignId?{campaign_id:campaignId}:{}),
      ...(typeof goalTitle==="string"&&goalTitle.trim()?{goal_title:goalTitle.trim().slice(0,120)}:{})}),signal,
  });
  const result=await response.json().catch(()=>null);
  const again=await client.auth.getUser();
  if(again.error || again.data?.user?.id!==ownerId)
    throw Error("Your account changed. Discarded the previous response.");
  if(!response.ok)
    throw Error(typeof result?.error==="string" ? result.error.slice(0,350) :
      "The selected agent is unavailable.");
  if(!result || typeof result.answer!=="string" ||
     !result.answer.trim() || result.answer.length>6000 ||
     typeof result.actions_performed!=="boolean" || result.inference_completed!==true ||
     !["nexus","story","orbit","polaris","forge","echo","pulse","link","discover","reach"].includes(result.agent))
    throw Error("The agent response could not be verified.");
  // Never fabricate model/tool activity in the UI. Only accept complete,
  // correctly-shaped consultation receipts from the authorized backend.
  // Both coordinating identities (NEXUS and the REACH front desk) return
  // consultations with backend specialists.
  const consultations=Array.isArray(result.consultations) &&
    result.consultations.length<=2 &&
    ["nexus","reach"].includes(result.agent) &&
    result.consultations.every(call=>
      call && ["story","orbit","polaris","forge","echo","pulse","link","discover"].includes(call.agent) &&
      call.status==="completed" && call.kind==="advisory_analysis" &&
      typeof call.summary==="string" && call.summary.length>0 && call.summary.length<=1600)
    ? result.consultations : [];
  // Prepared-work cards (chief-of-staff dispatch, goal-knowledge plan) are
  // accepted only in their exact server shapes; anything else is dropped,
  // never rendered. Dropping these fields here previously made both cards
  // unreachable in every chat surface.
  const d=result.dispatch;
  // Completed dispatch receipts (Phase 1) may only link to the saved
  // work itself — a saved team-history entry, the member's own campaign
  // paths, or that campaign's Communications workspace — or a known
  // specialist workspace as fallback. Never an arbitrary URL. The
  // receipt URL is rebuilt from the validated path.
  const receiptPaths=new Set(["/agents?agent=story","/strategy","/finances",
    "/engagement","/communications","/institutions","/connections","/agents?agent=reach"]);
  const receiptPath=d && typeof d.receipt_path==="string" &&
    (receiptPaths.has(d.receipt_path) ||
     /^\/agents\?saved=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}#saved-work$/i.test(d.receipt_path) ||
     /^\/communications\?campaign=[A-Za-z0-9-]+$/.test(d.receipt_path) ||
     /^\/(workspace\/campaign|campaign)\/[A-Za-z0-9-]+$/.test(d.receipt_path))
    ? d.receipt_path : null;
  const dispatchShape=d && d.kind==="chief_of_staff_dispatch" &&
    ["story","orbit","polaris","forge","echo","pulse","link","discover","reach"].includes(d.specialist) &&
    typeof d.workspace_path==="string" && d.workspace_path.startsWith("/") &&
    !d.workspace_path.startsWith("//") && d.workspace_path.length<=200 &&
    typeof d.tool==="string" && d.tool.length>0 && d.tool.length<=120;
  const dispatch=!dispatchShape ? null
    : d.status==="prepared" && d.actions_performed===false
      ? {kind:d.kind,status:d.status,specialist:d.specialist,tool:d.tool,
         workspace_path:d.workspace_path,context_saved:d.context_saved===true,
         requires_member_launch:true,actions_performed:false}
    : d.status==="completed" && d.actions_performed===true && receiptPath &&
        d.requires_member_launch===false
      ? {kind:d.kind,status:d.status,specialist:d.specialist,tool:d.tool,
         workspace_path:d.workspace_path,context_saved:d.context_saved===true,
         requires_member_launch:false,actions_performed:true,
         receipt_path:receiptPath,
         receipt_url:"https://interplanetaryfund.com"+receiptPath,
         deliverable:typeof d.deliverable==="string"?d.deliverable.slice(0,80):"draft",
         checkpoint:typeof d.checkpoint==="string"?d.checkpoint.slice(0,300):""}
    : d.status==="needs_input" && d.actions_performed===false &&
        d.requires_member_launch===false
      ? {kind:d.kind,status:d.status,specialist:d.specialist,tool:d.tool,
         workspace_path:d.workspace_path,context_saved:d.context_saved===true,
         requires_member_launch:false,actions_performed:false,
         checkpoint:typeof d.checkpoint==="string"?d.checkpoint.slice(0,300):""}
    : null;
  const g=result.goal_knowledge;
  const goalKnowledge=g && g.kind==="goal_knowledge_refinement" &&
    ["prepared","subscriber_required"].includes(g.status)
    ? {kind:g.kind,status:g.status,
       label:typeof g.label==="string"?g.label.slice(0,80):"Refine Knowledge About Your Goal",
       category:typeof g.category==="string"?g.category.slice(0,40):"general",
       knowledge_areas:Array.isArray(g.knowledge_areas)
         ? g.knowledge_areas.filter(a=>typeof a==="string").slice(0,10):[],
       estimated_minutes:Number.isInteger(g.estimated_minutes)?g.estimated_minutes:2,
       context_saved:g.context_saved===true}
    : null;
  // Action receipts (owner directive 2026-12-13): agents now implement
  // work on the member's own campaigns/content and report the receipt.
  // Accept only the bounded server shape; anything else is dropped.
  const a=result.action;
  const mcp=projectMcp(result,requestId,campaignId);
  const trustedSuccess=result.actions_performed===true&&(!result.mcp||mcp?.status==="receipt_verified");
  if(connectionWrite&&mcp?.tool==="requestManagedConnectionAction"&&mcp.status==="receipt_verified"&&trustedSuccess)
    clearPendingCampaignRequest(recoveryStorage,ownerId,requestId);
  // Campaign receipt link: accept only the canonical owner-workspace or
  // public campaign path for the receipt's own campaign id, so a receipt
  // can never point the member at an arbitrary URL.
  const campaignPath=a && typeof a.campaign_id==="string" &&
    typeof a.campaign_path==="string" &&
    (a.campaign_path==="/workspace/campaign/"+encodeURIComponent(a.campaign_id) ||
     a.campaign_path==="/campaign/"+encodeURIComponent(a.campaign_id))
    ? a.campaign_path : null;
  const action=trustedSuccess && a && typeof a.kind==="string" && /^[a-z_]{3,40}$/.test(a.kind)
    ? {kind:a.kind,
       ...(typeof a.campaign_id==="string"?{campaign_id:a.campaign_id.slice(0,64)}:{}),
       ...(UUID.test(a.saved_record_id||"") && a.published===false && a.receipt_path==="/agents?saved="+a.saved_record_id+"#saved-work"?{saved_record_id:a.saved_record_id,receipt_path:a.receipt_path,published:false}:{}),
       ...(campaignPath?{campaign_path:campaignPath,
         campaign_url:"https://interplanetaryfund.com"+campaignPath}:{}),
       ...(typeof a.post_id==="string"?{post_id:a.post_id.slice(0,64)}:{}),
       ...(typeof a.message_id==="string"?{message_id:a.message_id.slice(0,64)}:{}),
       ...(typeof a.status==="string"?{status:a.status.slice(0,40)}:{}),
       ...(typeof a.title==="string"?{title:a.title.slice(0,160)}:{}),
       ...(typeof a.specialist==="string"&&/^[a-z]{3,20}$/.test(a.specialist)?{specialist:a.specialist}:{})}
    : null;
  // Grounded-analysis receipt (2026-12-17): accept only the bounded
  // server shape, and only source links on the allowlisted research
  // hosts — the folded analysis section never links anywhere else.
  const an=result.analysis;
  const analysisSources=an && Array.isArray(an.sources)
    ? an.sources.filter(s=>s && typeof s.url==="string" &&
        /^https:\/\/(afpglobal\.org|learning\.candid\.org|www\.councilofnonprofits\.org)\//.test(s.url))
        .slice(0,4).map(s=>({id:typeof s.id==="string"?s.id.slice(0,40):"source",url:s.url}))
    : [];
  const analysis=an && an.tool==="ifund_grounded_analysis" &&
    ["ready","no_campaigns","data_unavailable"].includes(an.state)
    ? {tool:an.tool,state:an.state,
       campaign_count:Number.isInteger(an.campaign_count)&&an.campaign_count>=0
         ? an.campaign_count : null,
       sources:analysisSources}
    : null;
  return {agent:result.agent,answer:result.mcp&&!mcp?"The tool result could not be verified. Check your saved work before trying again.":result.answer.trim(),live:true,
    actions_performed:trustedSuccess,action,mcp,
    consultations,coordination_needed:result.coordination_needed===true,context_saved:result.context_saved===true,
    dispatch,goal_knowledge:goalKnowledge,analysis};
}
