// One user-initiated request to the IFund specialist gateway. Agents
// implement work on the member's own campaigns/content and return receipts.
// Authenticated state is independently checked before AND after the request.
import { memberIdentity } from "./guestAccess.js";

export const TEAM_QUESTION_LIMIT=2000;
export async function askIFundAgent(client,{question,agent="auto",ownerId,campaignId=null,goalTitle=null,fetcher=fetch,signal}){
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
  const response=await fetcher("/api/agents/team/question",{
    method:"POST",
    headers:{"Content-Type":"application/json",
      Authorization:"Bearer "+session.data.session.access_token},
    body:JSON.stringify({request_id:crypto.randomUUID(),question:question.trim(),agent,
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
  // Both coordinating identities (ZENITH and the BEACON front desk) return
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
  // Campaign receipt link: accept only the canonical owner-workspace or
  // public campaign path for the receipt's own campaign id, so a receipt
  // can never point the member at an arbitrary URL.
  const campaignPath=a && typeof a.campaign_id==="string" &&
    typeof a.campaign_path==="string" &&
    (a.campaign_path==="/workspace/campaign/"+encodeURIComponent(a.campaign_id) ||
     a.campaign_path==="/campaign/"+encodeURIComponent(a.campaign_id))
    ? a.campaign_path : null;
  const action=a && typeof a.kind==="string" && /^[a-z_]{3,40}$/.test(a.kind)
    ? {kind:a.kind,
       ...(typeof a.campaign_id==="string"?{campaign_id:a.campaign_id.slice(0,64)}:{}),
       ...(campaignPath?{campaign_path:campaignPath,
         campaign_url:"https://interplanetaryfund.com"+campaignPath}:{}),
       ...(typeof a.post_id==="string"?{post_id:a.post_id.slice(0,64)}:{}),
       ...(typeof a.message_id==="string"?{message_id:a.message_id.slice(0,64)}:{}),
       ...(typeof a.status==="string"?{status:a.status.slice(0,40)}:{}),
       ...(typeof a.title==="string"?{title:a.title.slice(0,160)}:{}),
       ...(typeof a.specialist==="string"&&/^[a-z]{3,20}$/.test(a.specialist)?{specialist:a.specialist}:{}),
       // Approval/receipt fields (2026-12-19): external posts queue for
       // per-post member approval and document drafts save privately;
       // dropping these made both receipt cards unreachable. Bounded:
       // saved-work path pattern only, short status strings, boolean.
       ...(typeof a.receipt_path==="string"&&/^\/agents\?saved=[A-Za-z0-9-]+#saved-work$/.test(a.receipt_path)?{receipt_path:a.receipt_path}:{}),
       ...(typeof a.platform==="string"&&/^[a-z_]{2,30}$/.test(a.platform)?{platform:a.platform}:{}),
       ...(typeof a.review_status==="string"?{review_status:a.review_status.slice(0,60)}:{}),
       ...(a.published===true?{published:true}:{}),
       ...(a.duplicate===true?{duplicate:true}:{}),
       ...(Array.isArray(a.title_options)?{title_options:a.title_options.filter(t=>typeof t==="string").slice(0,5).map(t=>t.slice(0,120))}:{}),
       ...(Array.isArray(a.summary_options)?{summary_options:a.summary_options.filter(t=>typeof t==="string").slice(0,2).map(t=>t.slice(0,600))}:{}),
       ...(a.checklist&&Array.isArray(a.checklist.steps)?{checklist:{
         version:typeof a.checklist.version==="string"?a.checklist.version.slice(0,40):null,
         draft_ready:a.checklist.draft_ready===true,
         needs_input:Array.isArray(a.checklist.needs_input)?a.checklist.needs_input.filter(t=>typeof t==="string").slice(0,12):[],
         steps:a.checklist.steps.slice(0,16).filter(st=>st&&typeof st.id==="string").map(st=>({
           id:st.id.slice(0,40),
           label:typeof st.label==="string"?st.label.slice(0,200):st.id,
           status:typeof st.status==="string"?st.status.slice(0,40):"blocked",
           state:typeof st.state==="string"?st.state.slice(0,40):null,
           detail:typeof st.detail==="string"?st.detail.slice(0,300):null}))}}:{})}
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
  return {agent:result.agent,answer:result.answer.trim(),live:true,
    actions_performed:result.actions_performed===true,action,
    consultations,coordination_needed:result.coordination_needed===true,context_saved:result.context_saved===true,
    dispatch,goal_knowledge:goalKnowledge,analysis};
}
