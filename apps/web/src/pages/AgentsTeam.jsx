import React, { useEffect, useRef, useState } from "react";
import "./../styles/agent-team.css";
import { handleTablistKeyDown } from "@/lib/tablistKeyboard.mjs";
import PublishingWorkflowNav from "@/components/communications/PublishingWorkflowNav";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { rememberAgentAdvice } from "@/lib/agentAdviceHandoff.mjs";
import { parseAgentFeatureSelection, agentToolHref } from "@/lib/agentFeatureRoutes.mjs";
import StoryAgent from "./StoryAgent";
import { useAuthSession } from "@/hooks/useAuthSession";
import { authClient } from "@/api/auth";
import { askIFundAgent } from "@/lib/agentQuestions";
import { canAskAgentWithSavedPermission } from "@/lib/agentAdvisoryPermission.mjs";
import NexusBrief from "@/components/agents/NexusBrief";
import EditorialAgentQueue from "@/components/agents/EditorialAgentQueue";
import TeamConversationHistory from "@/components/agents/TeamConversationHistory";
import SpecialistServiceWorkspace from "@/components/agents/SpecialistServiceWorkspace";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";
import AgentConsultationTrail from "@/components/agents/AgentConsultationTrail";
import AgentDispatchCard from "@/components/agents/AgentDispatchCard";
import AgentActionReceiptCard from "@/components/agents/AgentActionReceiptCard";
import GoalKnowledgeCard from "@/components/agents/GoalKnowledgeCard";
import AIPermissionPreferences from "@/components/permissions/AIPermissionPreferences";
import AgentOperationsRoom from "@/components/agents/AgentOperationsRoom";
import { AGENT_WORKSPACES } from "@/lib/agentWorkspaces.mjs";
import { TRAINING_ROLES, TRAINING_VERSION, proposedSpecialistHandoff } from "@/lib/agentTrainingDirectory.mjs";
import AnalyticsCenter from "./AnalyticsCenter";
import CampaignStrategy from "./CampaignStrategy";
import CommunicationsWorkspace from "./CommunicationsWorkspace";
import { AGENTS_PAGE_TABS, MEMBER_TABS, messagingHref } from "@/lib/agentsPage.mjs";
import { agentLiveState, AGENT_LIVE_LABELS } from "@/lib/agentRoster.mjs";
import AgentTeamRoster from "@/components/agents/AgentTeamRoster";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import { useEnumParam, useHashScroll, useScrollRestoration } from "@/hooks/useUrlState";
import HubbleArt from "@/components/cosmic/HubbleArt";

const TEAM = AGENT_WORKSPACES.filter(agent => !agent.consolidatedInto).map(agent => agent.identity);
/**
 * Single-agent front door (owner directive 2026-12-15): members chat with
 * ZENITH; specialists are the functioning team behind ZENITH, visible in the
 * roster and named in receipts. No agent picker, no forced selection —
 * specialist workspaces below are optional shortcuts. The gateway status
 * check labels the chat live or unavailable honestly. Never send
 * messages to Base44 or present a placeholder as an active AI conversation.
 *
 * Sprint 6 (2026-11-25): this is the single tabbed Agents — Analysis &
 * Recommendations page (40-page list, page 28). The existing team directory
 * and Ask Mission Control live on the Overview tab; Analytics, Strategy and
 * Communications reuse the existing pages as tab panels, and
 * Recommendations surfaces the real ZENITH brief plus the detailed checks
 * in the Strategy and Analytics tabs. Messaging is NOT folded in here: it
 * stays a dedicated route (/messaging) behind the floating sidebar, linked
 * from this page with per-agent continue-conversation links.
 */
// The Analytics, Strategy, Recommendations and Communications panels used
// to sit behind MemberAccess on their own routes. The Overview stays public
// (the agent directory is public); a signed-out visitor on one of these tabs
// gets a sign-in card instead of the panel — the panels themselves still
// fail closed on their own owner checks, this keeps the route-level gate.
function AgentsMemberSignIn({ tab }) {
  return <section className="space-y-3 rounded-2xl border border-border bg-card p-5" aria-label="Sign in to view this section">
    <h2 className="text-xl font-semibold">Sign in to view this section</h2>
    <p className="text-sm text-muted-foreground">Analysis, strategy, recommendations and outreach are private to your account. Sign in to see your own campaigns — nothing here is shared with other accounts.</p>
    <Link className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground underline-offset-4 hover:underline" to={`/login?returnTo=${encodeURIComponent(`/agents?tab=${tab}`)}`}>Sign in</Link>
  </section>;
}

export default function AgentsTeam() {
  const navigate=useNavigate();
  const [params,setParams]=useSearchParams();
  const selection=parseAgentFeatureSelection(params.toString());
  const selected=selection.identity;
  // B4: shared tab pattern — push history, preserve other params/hash,
  // normalize invalid ?tab= values away with a replace (no bogus value
  // retained). Unknown/missing values fall back to the Overview.
  const [tab,setTab]=useEnumParam({param:"tab",allowed:AGENTS_PAGE_TABS,fallback:"overview"});
  // B4: #ask-mission-control direct-load scroll + scroll restoration on
  // Back/reload to this tab URL.
  useHashScroll([tab]);
  useScrollRestoration();
  function setSelected(identity,{replace=false}={}){const next=new URLSearchParams();if(identity)next.set("agent",identity);if(selection.campaignId)next.set("campaign",selection.campaignId);if(tab!=="overview")next.set("tab",tab);setParams(next,{replace});}
  // ZENITH saved-work receipt (/agents?saved=<record id>#saved-work):
  // open shared team history straight at that exact saved draft.
  const savedParam=params.get("saved");
  const savedWorkId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(savedParam||"")
    ? savedParam : null;
  const [showWriting, setShowWriting] = useState(selection.identity === "story");
  const [showService, setShowService] = useState(false);
  const [agentQuestion, setAgentQuestion] = useState("");
  const {user, status: authStatus}=useAuthSession();
  // Panels that used to sit behind MemberAccess keep their route-level gate.
  // While the session is resolving, show a loading state so the panel does
  // not mount and fire owner-scoped reads as anonymous; signed-out visitors
  // get a sign-in card instead of the panel.
  function memberTabPanel(tabId, panel) {
    if (MEMBER_TABS.includes(tab) && authStatus === "loading")
      return <p role="status" className="text-sm text-muted-foreground">Checking your account…</p>;
    if (MEMBER_TABS.includes(tab) && !user) return <AgentsMemberSignIn tab={tabId} />;
    return panel;
  }
  useEffect(()=>{setShowWriting(selected === "story");setShowService(false);},[selected,selection.campaignId]);
  // The console always talks to ZENITH; specialists work behind it.
  const agentMode="nexus";
  const [agentReply,setAgentReply]=useState(null);
  const [questionError,setQuestionError]=useState("");
  const [questionBusy,setQuestionBusy]=useState(false);
  const [gateway,setGateway]=useState({status:"loading",configured:false});
  const [aiPermission,setAiPermission]=useState({status:"loading",allowed:false,ownerId:null});
  const [consentRevision,setConsentRevision]=useState(0);
  const aiPermissionGranted=Boolean(user?.id && aiPermission.ownerId===user.id && aiPermission.status==="ready" && aiPermission.allowed);
  const requestRef=useRef({generation:0,controller:null});
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/agents/team/status",{cache:"no-store",signal:controller.signal})
      .then(async response=>{
        const data=await response.json().catch(()=>null);
        if(!controller.signal.aborted) setGateway({
          status:response.ok&&data?.configured===true?"ready":"unavailable",
          configured:response.ok&&data?.configured===true,
          agents:Array.isArray(data?.agents)?data.agents:null,
        });
      }).catch(()=>{if(!controller.signal.aborted)setGateway({status:"unknown",configured:false,agents:null});});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    const changed=event=>{
      if(event.detail?.ownerId !== user?.id)return;
      requestRef.current.controller?.abort();
      setQuestionBusy(false);
      setConsentRevision(n=>n+1);
    };
    window.addEventListener("ifund-ai-consent-changed",changed);
    return()=>window.removeEventListener("ifund-ai-consent-changed",changed);
  },[user?.id]);
  useEffect(()=>{
    let active=true;
    const owner=user?.id||null;
    setAiPermission({status:owner?"loading":"signed-out",allowed:false,ownerId:owner});
    if(!owner)return()=>{active=false;};
    try {
    const client=authClient();
    client.from("ifund_ai_permission_preferences")
      .select("owner_id,allow_ai_campaign_drafts,allow_ai_outreach_drafts,allow_future_internal_ai_assistance")
      .eq("owner_id",owner).maybeSingle()
      .then(async ({data,error})=>{
        if(error)throw error;
        const identity=await client.auth.getUser();
        if(!active)return;
        const verifiedUser=identity?.data?.user;
        const matching=verifiedUser?.id===owner &&
          verifiedUser.is_anonymous!==true;
        const allowed=canAskAgentWithSavedPermission({
          user:verifiedUser,ownerId:owner,preferences:data,
        });
        setAiPermission({status:matching?"ready":"unavailable",allowed,ownerId:owner});
      }).catch(()=>{if(active)setAiPermission({status:"unavailable",allowed:false,ownerId:owner});});
    } catch {
      if(active)setAiPermission({status:"unavailable",allowed:false,ownerId:owner});
    }
    return()=>{active=false;};
  },[user?.id,consentRevision]);
  useEffect(()=>{
    requestRef.current.generation++;
    requestRef.current.controller?.abort();
    setAgentReply(null);setQuestionError("");setQuestionBusy(false);
    return ()=>{
      requestRef.current.generation++;
      requestRef.current.controller?.abort();
    };
  },[user?.id]);
  async function submitAgentQuestion(event) {
    event.preventDefault();
    if(questionBusy || agentQuestion.trim().length<1) return;
    if(!aiPermissionGranted){setQuestionError("Private AI help is switched off for your account. Use the AI Assistance switch just above the Ask button to turn it on, then ask again.");return;}
    const owner=user?.id;
    if(!owner){setQuestionError("Sign in to ask a specialist.");return;}
    requestRef.current.controller?.abort();
    const controller=new AbortController();
    const generation=++requestRef.current.generation;
    requestRef.current.controller=controller;
    const submittedQuestion=agentQuestion.trim();
    const submittedAgent=agentMode;
    setQuestionBusy(true);setQuestionError("");setAgentReply(null);
    try{
      const result=await askIFundAgent(authClient(),{
        question:submittedQuestion,agent:submittedAgent,ownerId:owner,
        campaignId:selection.campaignId,signal:controller.signal,
      });
      if(generation!==requestRef.current.generation || controller.signal.aborted) return;
      setSelected(result.agent,{replace:true});setAgentReply({question:submittedQuestion,...result});
      setShowWriting(false);setShowService(false);
    }catch(cause){
      if(generation!==requestRef.current.generation || controller.signal.aborted) return;
      setQuestionError(cause?.message || "The agent could not respond.");
    }finally{
      if(generation===requestRef.current.generation) setQuestionBusy(false);
    }
  }
  async function reviewAnswerInCampaign(){
    if(!agentReply||!user?.id)return;
    setQuestionError("");
    try{
      const client=authClient();
      const identity=await client.auth.getUser();
      const verified=identity.data?.user;
      if(identity.error||verified?.id!==user.id||verified.is_anonymous===true)
        throw Error("Sign in to the same account to use this answer.");
      const target=selection.campaignId||null;
      // A campaign-specific link is checked again by the owner editor before any changes.
      const handoff=rememberAgentAdvice(sessionStorage,{
        ownerId:user.id,agent:agentReply.agent,answer:agentReply.answer,campaignId:target,
      });
      navigate(handoff.target);
    }catch(cause){setQuestionError(cause?.message||"The campaign editor could not open.");}
  }
  const recommendation = agentQuestion.trim() ? proposedSpecialistHandoff(agentQuestion) : null;
  const workspace = AGENT_WORKSPACES.find(agent => agent.identity === selected);
  return <main className="ifund-agents-page space-y-6">
    <PublishingWorkflowNav current="agents" campaignId={selection.campaignId}/>
    <header className="ifund-agents-hero">
      <p className="ifund-agents-kicker">Interplanetary Fund · Mission Control</p>
      <h1 className="ifund-agents-headline">Your mission. <span>Your AI Team.</span></h1>
      <p className="ifund-agents-lede">Ideas, strategy, writing, finances, outreach — one chat with ZENITH, a whole specialist team behind it.</p>
      <a href="#ask-mission-control" onClick={() => setTab("overview")} className="ifund-agents-hero-link">Ask Mission Control <span aria-hidden="true">↗</span></a>
      <div className="ifund-agents-hero-foot" aria-label="Agent Team capabilities">
        <span className="ifund-agents-chip">One chat, specialist team</span>
        <span className="ifund-agents-chip">Account-scoped</span>
        <span className="ifund-agents-chip">You approve actions</span>
      </div>
    </header>
    <section className="ifund-art-banner ifund-art-integrated" aria-label="Zenith cosmic geometry">
      <HubbleArt surface="nexusPanel" decorative>
      <div className="ifund-art-overlay">
        <p className="text-sm font-semibold">ZENITH — one conversation, the whole team as tools</p>
        <p className="mt-1 text-sm text-muted-foreground">Ask in plain words. Specialists work behind ZENITH; receipts and plan cards come back here. Money, publishing and external posting always wait for your explicit approval.</p>
      </div>
      </HubbleArt>
    </section>
    <div role="tablist" aria-label="Agent sections" className="ifund-tabbar" onKeyDown={(e)=>handleTablistKeyDown(e,setTab)}>
      {AGENTS_PAGE_TABS.map((item) => (
        <button key={item.id} type="button" role="tab" id={`agents-tab-${item.id}`} data-tab-id={item.id} tabIndex={tab === item.id ? 0 : -1}
          aria-selected={tab === item.id} aria-controls={`agents-panel-${item.id}`}
          className={`ifund-interactive ifund-hub-tab min-h-11 rounded-xl border px-4 py-2 font-semibold ${tab === item.id ? "bg-primary text-primary-foreground" : "bg-card"}`}
          onClick={() => setTab(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
    <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">History: <Link className="inline-flex min-h-11 items-center text-primary underline" to="/messaging">Messaging</Link> <Link className="inline-flex min-h-11 items-center text-primary underline" to="/mail">Mail</Link> <span>Outreach drafts: Communications tab. Your history stays with your account, and every agent on your team can use the shared context.</span></p>
    {tab === "overview" && (<div role="tabpanel" id="agents-panel-overview" aria-labelledby="agents-tab-overview" className="space-y-6">
    {user && <AgentOperationsRoom key={user.id} user={user}/>}
    <section aria-label="Agent specialties" className="space-y-4">
      <div className="ifund-agents-section-heading"><h2>1. Your team behind ZENITH</h2><p>They do the work; you keep one chat</p></div>
      <AgentTeamRoster/>
      <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">Optional specialist workspaces</summary><div aria-label="IFund agents" className="ifund-agents-grid mt-3">
      {TEAM.map(id => { const agent = AGENT_IDENTITIES[id]; return <button key={id} type="button" aria-label={agent.name + ", " + agent.role + ", on your team behind ZENITH. View optional workspace."} aria-pressed={selected === id}
        onClick={() => { setSelected(id); setShowWriting(false); setShowService(false); }}
        className="ifund-agents-card" style={{"--agent-accent": agent.color}}>
        <AgentIdentityIcon decorative identity={id} size={70}/>
        <span className="ifund-agents-name">{agent.name}</span>
        <span className="ifund-agents-role">{agent.role}</span><span className="ifund-agents-arrow" aria-hidden="true">↗</span>
      </button>; })}
      </div></details>
    </section>
    <section id="ask-mission-control" className="ifund-agents-console" aria-label="Ask the IFund agent team">
      <div className="ifund-agents-section-heading"><h2>2. Ask ZENITH</h2><p>One chat. The right specialist does the work.</p></div>
      <details className="ifund-stage-card mt-2 rounded-xl border border-border p-4"><summary className="font-semibold">How ZENITH works</summary><p className="ifund-agents-muted mt-2 max-w-2xl text-sm leading-relaxed">Describe what you need — a question, or finished work like “draft my story and save it”. ZENITH routes it to the right specialist, they do the work, and ZENITH verifies it and returns the result with a receipt here. One AI permission covers ZENITH and the whole team; publishing, sending, submissions and money always stop for your go-ahead.</p></details>
      <form className="mt-4 space-y-3" onSubmit={submitAgentQuestion}>
        <label className="block text-sm font-medium" htmlFor="agent-specialist-question">What would you like help with?</label>
        <textarea id="agent-specialist-question" rows={3} minLength={1} maxLength={2000}
          required value={agentQuestion} onChange={e => setAgentQuestion(e.target.value)}
          placeholder="For example: How should I explain my spending plan in the story?"
          className="w-full min-h-[120px] resize-y p-4 text-sm leading-relaxed" />
        {recommendation && <div className="rounded-xl border border-border p-3" aria-live="polite">
          <p className="flex flex-wrap items-center gap-2 text-sm"><span>ZENITH will bring in:</span>
            <AgentIdentityIcon decorative identity={recommendation.target} size={25}/>
            <strong>{AGENT_IDENTITIES[recommendation.target]?.name}</strong>
            <span>— {recommendation.reason}</span>
          </p>
          {recommendation.requiresCoordination && <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Proposed ZENITH specialist routing">
            <AgentIdentityIcon decorative identity="nexus" size={30}/>
            <span className="text-xs text-muted-foreground">Specialists ZENITH will consult:</span>
            {recommendation.topics.slice(0,2).map(id=><span className="inline-flex items-center gap-1" key={id}>
              <AgentIdentityIcon decorative identity={id} size={27}/>
              <span className="text-xs">{AGENT_IDENTITIES[id]?.name}</span>
            </span>)}
          </div>}
          <p className="mt-1 text-xs text-muted-foreground">You do not need to choose — just send your message to ZENITH.</p>
          <button type="button" onClick={()=>{setSelected(recommendation.target);setShowWriting(false);setShowService(false);}} className="mt-3 min-h-11 rounded-lg border border-border px-4 text-sm font-semibold">View optional specialist workspace</button>
        </div>}
        {authStatus!=="loading" && !user && <p className="text-sm"><Link className="inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fagents">Sign in</Link> to chat with ZENITH.</p>}
        {gateway.status==="loading"&&<p role="status" className="text-sm text-muted-foreground">Checking agent service availability…</p>}
        {gateway.status==="ready"&&<p role="status" className="text-sm text-muted-foreground">{AGENT_LIVE_LABELS[agentLiveState({configured:true,agents:gateway.agents},"nexus")]}. ZENITH and the specialist team behind it are ready.</p>}
        {gateway.status==="unknown"&&<p role="status" className="text-sm text-muted-foreground">{AGENT_LIVE_LABELS.unknown}. You can still submit; the service will report any delivery error.</p>}
        {gateway.status==="unavailable"&&<p role="status" className="text-sm text-muted-foreground">{AGENT_LIVE_LABELS.unavailable}. Your question has not been sent; please try again shortly.</p>}
        {aiPermission.status==="loading"&&<p role="status" className="text-sm text-muted-foreground">Checking your AI permissions…</p>}
        {aiPermission.status==="unavailable"&&<p role="status" className="text-sm text-muted-foreground">AI permission check unavailable; retry once your session is verified.</p>}
        {aiPermission.status==="ready"&&!aiPermissionGranted&&<div className="space-y-3">
          <p role="status" className="text-sm">AI help is switched off for your account. Turn it on right here to chat with ZENITH — one permission covers the whole specialist team, and a subscription is not required.</p>
          <AIPermissionPreferences/>
        </div>}
        {questionError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{questionError}</p>}
        {/* The permission gate is enforced in submitAgentQuestion, which
            explains itself. Keeping it out of the disabled condition means
            clicking Ask with help switched off surfaces that explanation
            instead of a silently dead button. */}
        <button type="submit" disabled={questionBusy || !user || gateway.status==="unavailable" || agentQuestion.trim().length<1}
          className="ifund-agents-submit">
          {questionBusy ? "ZENITH and your team are working…" : "Ask ZENITH"}
        </button>
      </form>
      {agentReply && <article className="ifund-agents-reply mt-6 space-y-3" aria-live="polite">
        <div className="flex items-center gap-3">
          <AgentIdentityIcon decorative identity={agentReply.agent} size={48}/>
          <div><h3 className="font-semibold">{AGENT_IDENTITIES[agentReply.agent]?.name} answered</h3>
            <p className="text-xs text-muted-foreground">{AGENT_IDENTITIES[agentReply.agent]?.role} · {agentReply.actions_performed ? "Finished work with receipt" : "Live response"}</p></div>
        </div>
        <p className="text-xs text-muted-foreground">Your question: {agentReply.question}</p>
        <AgentConsultationTrail consultations={agentReply.consultations}/>
        <AgentDispatchCard dispatch={agentReply.dispatch}/>
        <GoalKnowledgeCard goalKnowledge={agentReply.goal_knowledge}/>
        <AgentActionReceiptCard action={agentReply.action}/>
        <p className="ifund-agents-reply-body text-sm">{agentReply.answer}</p>
        <button type="button" onClick={reviewAnswerInCampaign} className="ifund-agents-action">Review this answer in a campaign editor</button>
        <p className="text-xs text-muted-foreground">Nothing here sends messages, moves money or publishes content without your go-ahead; saved drafts carry their receipt above.</p>
      </article>}
      <details className="ifund-stage-card mt-3 rounded-xl border border-border p-4"><summary className="font-semibold">About permission &amp; free access</summary><p className="mt-2 text-xs text-muted-foreground">Chat with ZENITH is available to signed-in members, including free accounts. One AI permission covers ZENITH and every specialist on your team; inside the team each specialist only gets the tools its job needs, and changing a preference never authorizes outside posting or financial actions.</p></details>
      <div className="mt-2 flex flex-wrap gap-4 text-sm"><Link to="/subscriptions" className="inline-flex min-h-11 items-center text-primary underline">Optional premium features</Link><Link to="/permissions?section=ai" className="inline-flex min-h-11 items-center text-primary underline">Manage AI permission</Link><Link to="/connections" className="inline-flex min-h-11 items-center text-primary underline">Connect your accounts</Link></div>
      <p className="mt-2 text-xs text-muted-foreground">Specialty directory: {TRAINING_VERSION}.</p>
    </section>
    {selection.invalidCampaign&&<p role="alert">The campaign link is invalid. Choose a saved campaign in the workspace.</p>}
    {selected && <section aria-live="polite" className="ifund-agents-detail space-y-3">
      <div className="flex items-center gap-3">
        <AgentIdentityIcon decorative identity={selected} size={54}/>
        <div><h2 className="text-xl font-semibold">{AGENT_IDENTITIES[selected].name}</h2><p className="text-sm text-muted-foreground">{AGENT_IDENTITIES[selected].role}</p></div>
      </div>
      <p className="mt-3 text-sm font-medium">Specialty: {TRAINING_ROLES[selected]?.skill}</p>
      <p className="mt-1 text-sm text-muted-foreground">Can help with: {TRAINING_ROLES[selected]?.handles.join(", ")}. Consults: {TRAINING_ROLES[selected]?.consult.map(id => AGENT_IDENTITIES[id]?.name).join(", ")}.</p>
      <p role="status" className="ifund-agents-muted mt-4 text-sm">{workspace?.evidence} This workspace is an optional shortcut — asking ZENITH does the same work in one chat. Viewing it does not send a message or authorize financial or external actions.</p>
      {!user && <p className="mt-3 text-sm"><Link className="inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fagents">Sign in</Link> to open private agent workspaces. Agent identities and specialties are public.</p>}
      {user && selected === "nexus" && <div className="mt-4"><NexusBrief /></div>}
      {user && ["polaris", "forge", "echo", "link"].includes(selected) && <div className="mt-4 space-y-4">
        <button type="button" className="min-h-11 rounded-xl border border-border px-4 font-semibold" aria-expanded={showService} aria-controls="agents-specialist-workspace"
          onClick={() => setShowService(value => !value)}>{showService ? "Close saved specialist workspace" : "Open saved specialist workspace"}</button>
        {showService && <div id="agents-specialist-workspace"><SpecialistServiceWorkspace key={selected+":"+(selection.campaignId||"account")} identity={selected} initialCampaignId={selection.campaignId}/></div>}
      </div>}
      {user && workspace && <div className="mt-4">
        {selected === "story" ?
          <button type="button" className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground" aria-expanded={showWriting} aria-controls="agents-writing-workspace" onClick={() => setShowWriting(true)}>Open Story writing assistant</button> :
          <Link className="ifund-agents-action" to={agentToolHref(selected,selection.campaignId)}>Open related tool: {workspace.tool}</Link>}
      </div>}
      {user && <Link className="ifund-agents-action mt-3 inline-flex min-h-11 items-center" to={messagingHref(selected, selection.campaignId)}>Continue the conversation with ZENITH in Messaging</Link>}
      <button type="button" className="mt-4 min-h-11 rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => {setSelected(null);setShowService(false);}}>Return to team</button>
    </section>}
    {user && <details className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">3. Prepublication review queue</summary><div className="mt-3"><EditorialAgentQueue /></div></details>}
    {savedWorkId && !user && authStatus!=="loading" && <section id="saved-work" className="rounded-2xl border border-border bg-card p-5" aria-label="Sign in to view your saved work">
      <h2 className="text-lg font-semibold">Your saved work is private</h2>
      <p className="mt-2 text-sm text-muted-foreground">Sign in to open the exact draft ZENITH saved for you.</p>
      <Link className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-primary px-5 font-semibold text-primary-foreground" to={`/login?returnTo=${encodeURIComponent(`/agents?saved=${savedWorkId}#saved-work`)}`}>Sign in to open saved work</Link>
    </section>}
    {user && <details id="saved-work" open={Boolean(savedWorkId)} className="ifund-stage-card rounded-2xl border border-border bg-card p-4"><summary className="font-semibold">4. Shared team history</summary><div className="mt-3"><TeamConversationHistory highlightId={savedWorkId} /></div></details>}
    <CollapsibleSection title="5. Campaign writing studio" accent="fuchsia" ariaLabel="Campaign writing studio" defaultOpen={false}>
      <p className="mt-2 text-sm text-muted-foreground">The Story Agent can prepare private campaign writing suggestions. ZENITH and STORY require sign-in and the one team AI permission; a paid plan is not required — AI writing comes with the free AI allowance, a trial, or an eligible plan.</p>
      <button type="button" disabled={!user} className="mt-3 min-h-11 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50" aria-expanded={showWriting} aria-controls="agents-writing-workspace" onClick={() => setShowWriting(v => !v)}>{showWriting ? "Close writing workspace" : "Open writing workspace"}</button>
      {!user && <p className="mt-2 text-sm"><Link className="inline-flex min-h-11 items-center text-primary underline" to="/login?returnTo=%2Fagents">Sign in</Link> to use private writing tools.</p>}
      {user && showWriting && <div id="agents-writing-workspace" className="mt-4"><StoryAgent key={selection.campaignId||"account"} initialCampaignId={selection.campaignId}/></div>}
    </CollapsibleSection>
    </div>)}
    {tab === "analytics" && (
      <div role="tabpanel" id="agents-panel-analytics" aria-labelledby="agents-tab-analytics">
        {memberTabPanel("analytics", <AnalyticsCenter />)}
      </div>
    )}
    {tab === "strategy" && (
      <div role="tabpanel" id="agents-panel-strategy" aria-labelledby="agents-tab-strategy">
        {memberTabPanel("strategy", <CampaignStrategy />)}
      </div>
    )}
    {tab === "recommendations" && (
      <div role="tabpanel" id="agents-panel-recommendations" aria-labelledby="agents-tab-recommendations" className="space-y-5">
        <CollapsibleSection title="Recommendations" accent="violet" ariaLabel="Agent recommendations" defaultOpen={false}>
          <p className="text-sm text-muted-foreground">Agent analysis and recommendations, built only from your own saved campaigns and verified records. Nothing here is invented: where a capability is not yet verified, this page says so instead of showing a fabricated result.</p>
          <p className="text-sm text-muted-foreground">Chat with ZENITH is live on the Overview tab and in Messaging; the specialist team works behind ZENITH. The ZENITH brief below is a read-only checklist from your verified campaign records; the detailed checks live in the Strategy and Analytics tabs.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-border px-4 py-2 font-semibold" onClick={() => setTab("strategy")}>See campaign readiness in Strategy</button>
            <button type="button" className="ifund-interactive min-h-11 rounded-xl border border-border px-4 py-2 font-semibold" onClick={() => setTab("analytics")}>See AI analysis in Analytics</button>
            <Link className="ifund-agents-action inline-flex min-h-11 items-center" to="/messaging">Continue in Messaging</Link>
          </div>
        </CollapsibleSection>
        {memberTabPanel("recommendations", <NexusBrief />)}
      </div>
    )}
    {tab === "communications" && (
      <div role="tabpanel" id="agents-panel-communications" aria-labelledby="agents-tab-communications">
        {memberTabPanel("communications", <CommunicationsWorkspace />)}
      </div>
    )}
  </main>;
}
