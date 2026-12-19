import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Send, Sparkles } from "lucide-react";
import { authClient } from "@/api/auth";
import { askIFundAgent } from "@/lib/agentQuestions";
import { loadTeamHistory } from "@/api/teamContext";
import { groupMemberAgentHistory } from "@/lib/memberAgentHistory.mjs";
import { canAskAgentWithSavedPermission } from "@/lib/agentAdvisoryPermission.mjs";
import AIPermissionPreferences from "@/components/permissions/AIPermissionPreferences";
import AgentConsultationTrail from "@/components/agents/AgentConsultationTrail";
import AgentDispatchCard from "@/components/agents/AgentDispatchCard";
import NexusCampaignActionPanel from "@/components/agents/NexusCampaignActionPanel";
import AgentActionReceiptCard from "@/components/agents/AgentActionReceiptCard";
import GoalKnowledgeCard from "@/components/agents/GoalKnowledgeCard";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";
import { agentLiveState, fetchAgentServiceStatus, AGENT_LIVE_LABELS } from "@/lib/agentRoster.mjs";
import AgentTeamRoster from "@/components/agents/AgentTeamRoster";
import { useChatScroll } from "@/hooks/useChatScroll";
import { chatGrowthCount } from "@/lib/chatScroll.mjs";
import ChatNewMessagePill from "@/components/chat/ChatNewMessagePill";
import FoldedText from "@/components/chat/FoldedText";

const MAX_MESSAGE_LENGTH = 2000;
const ANALYSIS_PREFIX = "Please analyze my situation and suggest specific, realistic next steps, potential risks, and ways to measure progress. My request: ";
const emptyThreads = () => ({});

export default function MemberAgentChat({ user, agent, campaignId = null }) {
  const ownerId = user?.id || null;
  const [drafts, setDrafts] = useState({});
  const [threads, setThreads] = useState(emptyThreads);
  const [permission, setPermission] = useState({ status: "loading", allowed: false });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [consentRevision, setConsentRevision] = useState(0);
  const [historyState, setHistoryState] = useState({status:"idle",error:""});
  const inFlight = useRef(null);
  const ownerGuard = useRef(ownerId);
  ownerGuard.current = ownerId;

  // Single-agent chat (owner directive 2026-12-15): NEXUS is the chat,
  // whatever legacy ?agent= link brought the member here. Specialists
  // work behind NEXUS and are named in receipts, never selected.
  const selected = "nexus";
  const [serviceStatus,setServiceStatus]=useState(undefined);
  useEffect(()=>{const c=new AbortController();
    fetchAgentServiceStatus(fetch,c.signal).then(s=>{if(!c.signal.aborted)setServiceStatus(s);});
    return()=>c.abort();},[]);
  const liveState=serviceStatus===undefined?"unknown":agentLiveState(serviceStatus,selected);
  const draft = drafts[selected] || "";
  const messages = threads[selected] || [];
  // Start at the newest message on load/agent switch; follow new
  // messages only while pinned, otherwise offer the "↓ New" pill.
  // Count the busy row and the answer replacing it, not just messages:
  // otherwise scrolling up during the reply wait could miss the pill.
  const chat = useChatScroll({ resetKey: selected, itemCount: chatGrowthCount(messages.length, busy),
    // Newest-entry identity: an answer/error landing without a count
    // change must still follow while pinned or offer the pill.
    growthKey: (messages[messages.length - 1]?.id || "empty") + "|" + busy + "|" + (error ? 1 : 0) });

  useEffect(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    setDrafts({});
    setThreads(emptyThreads());
    setError("");
    setBusy(false);
    setPermission({ status: "loading", allowed: false });
    setHistoryState({status:"idle",error:""});
    return () => inFlight.current?.abort();
  }, [ownerId]);

  useEffect(() => {
    function changed(event) {
      if (event.detail?.ownerId === ownerId) {
        setConsentRevision(value => value + 1);
      }
    }
    window.addEventListener("ifund-ai-consent-changed", changed);
    return () => window.removeEventListener("ifund-ai-consent-changed", changed);
  }, [ownerId]);

  const checkPermission = useCallback(async (signal) => {
    if (!ownerId) return { status: "signed-out", allowed: false };
    const client = authClient();
    const [identity, saved] = await Promise.all([
      client.auth.getUser(),
      client.from("ifund_ai_permission_preferences")
        .select("owner_id,allow_ai_campaign_drafts,allow_ai_outreach_drafts,allow_future_internal_ai_assistance")
        .eq("owner_id", ownerId).maybeSingle()
    ]);
    if (signal?.aborted || ownerGuard.current !== ownerId) return null;
    if (identity.error || saved.error || identity.data?.user?.id !== ownerId)
      return {status:"unavailable", allowed:false};
    const allowed = canAskAgentWithSavedPermission({
      user: identity.data.user, ownerId, preferences: saved.data
    });
    return {status:"ready",allowed};
  }, [ownerId]);

  useEffect(() => {
    const controller = new AbortController();
    setPermission({status:"loading",allowed:false});
    checkPermission(controller.signal).then(value => {
      if (!controller.signal.aborted && value) setPermission(value);
    }).catch(() => {
      if (!controller.signal.aborted) setPermission({status:"unavailable",allowed:false});
    });
    return () => controller.abort();
  }, [checkPermission, consentRevision]);

  // The server has already saved owner-scoped team exchanges. Rehydrate the
  // member composer when re-entering Messaging rather than losing all replies
  // on refresh. A failed history read never blocks sending a new question.
  const refreshSavedHistory = useCallback(async (signal) => {
    if (!ownerId) return;
    setHistoryState({status:"loading",error:""});
    try {
      const saved = await loadTeamHistory(authClient(),{limit:60});
      if (signal?.aborted || ownerGuard.current!==ownerId) return;
      const grouped = groupMemberAgentHistory(saved);
      // Do not erase a pending or unsaved response while a request is underway.
      if (!inFlight.current) setThreads(grouped);
      setHistoryState({status:"ready",error:""});
    } catch (cause) {
      if (!signal?.aborted && ownerGuard.current===ownerId)
        setHistoryState({status:"error",error:cause?.message || "Private history could not be loaded."});
    }
  },[ownerId]);

  useEffect(() => {
    if (!ownerId || permission.status==="loading") return;
    const controller=new AbortController();
    void refreshSavedHistory(controller.signal);
    return () => controller.abort();
  },[ownerId,permission.status,refreshSavedHistory]);

  async function submit(event, analyze = false, prepared = null) {
    event?.preventDefault?.();
    if (inFlight.current || busy || !ownerId || !permission.allowed || liveState==="unavailable") return;
    const input = prepared?.summary || draft.trim();
    if (!input || input.length > MAX_MESSAGE_LENGTH) return;
    const question = prepared?.command || (analyze ? ANALYSIS_PREFIX + input : input);
    if (question.length > MAX_MESSAGE_LENGTH) {
      setError("For analysis, shorten your request to " + (MAX_MESSAGE_LENGTH - ANALYSIS_PREFIX.length) + " characters.");
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    const requestOwner = ownerId;
    const requestAgent = selected;
    const requestId = prepared?.requestId || crypto.randomUUID();
    setBusy(true);
    chat.pinToBottom();
    setError("");
    if (!prepared) setDrafts(previous => ({...previous,[requestAgent]:""}));
    setThreads(previous => ({
      ...previous,
      [requestAgent]:[...(previous[requestAgent] || []).filter(item=>item.id!==requestId),{
        id:requestId,kind:"user",text:input,analysis:analyze,structured:Boolean(prepared)
      }]
    }));
    try {
      const result = await askIFundAgent(authClient(), {
        question, agent:requestAgent, ownerId:requestOwner, campaignId:prepared ? prepared.campaignId : campaignId, signal:controller.signal, requestId
      });
      if (controller.signal.aborted || ownerGuard.current !== requestOwner) return;
      setThreads(previous => ({
        ...previous,
        [requestAgent]:[...(previous[requestAgent] || []),{
          id:crypto.randomUUID(),kind:"answer",agent:result.agent,
          text:result.answer,consultations:result.consultations,dispatch:result.dispatch,goalKnowledge:result.goal_knowledge,action:result.action,mcp:result.mcp,analysis:result.analysis
        }]
      }));
      return result;
    } catch (cause) {
      if (controller.signal.aborted || ownerGuard.current !== requestOwner) return;
      if (!prepared) setDrafts(previous => ({...previous,[requestAgent]:input}));
      // Keep the user's action in the feed on failure (owner directive
      // 2026-12-17): mark it not-delivered instead of removing it.
      setThreads(previous => ({
        ...previous,
        [requestAgent]:(previous[requestAgent] || []).map(item => item.id === requestId ? {...item, failed:true} : item)
      }));
      setError(prepared ? "Campaign action completion is unconfirmed. Check the saved receipts before retrying." : cause?.message || "Your message could not be delivered. It is saved in the composer for retry.");
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }

  // Definite shell height (not max-height): with only a max-height the
  // flex log wrapper's height is indefinite and the log can expand to
  // the full history instead of overflowing — distance-from-bottom
  // stays 0, the reader is always "pinned", bottom jumps are no-ops,
  // the view stays at the oldest message and the "↓ New" pill can
  // never appear (2026-12-17 acceptance, round 2). The scroller
  // absolutely fills its relative wrapper so its height is bounded
  // regardless of the flex chain, and the composer stays in flow
  // below the log (never sticky over the log or the pill).
  return <section aria-label="Member AI chat" className="flex h-[calc(100dvh-9rem)] flex-col gap-3 overflow-y-auto rounded-2xl border border-cyan-500/25 bg-card p-3 text-card-foreground sm:h-[calc(100dvh-7rem)] sm:p-5">
    <header className="flex shrink-0 items-center gap-3">
      <AgentIdentityIcon decorative identity={selected} size={44}/>
      <div className="min-w-0">
        <h2 className="text-xl font-semibold">Chat with NEXUS</h2>
        <p className="hidden text-sm text-muted-foreground sm:block">One chat for your whole IFund team · available to free and subscribed members</p>
        <p role="status" className="text-xs text-muted-foreground">{serviceStatus===undefined?"Checking agent connection…":AGENT_LIVE_LABELS[liveState]}</p>
      </div>
    </header>

    <details className="shrink-0 rounded-xl border border-border p-2">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold">Your team &amp; history</summary>
    <AgentTeamRoster/>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">Your recent saved exchanges load from your private IFund team history.</p>
      <button type="button" disabled={busy || historyState.status==="loading"}
        onClick={() => void refreshSavedHistory()}
        className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium disabled:opacity-50">
        {historyState.status==="loading"?"Loading history…":"Refresh history"}
      </button>
    </div>
    {historyState.status==="error"&&<p role="status" className="text-xs text-muted-foreground">
      {historyState.error} You can still send a new message.
    </p>}
    </details>

    <div className="relative min-h-40 flex-1">
    <div ref={chat.scrollRef} {...chat.scrollProps} role="log" aria-label="Your conversation with NEXUS"
      aria-live="polite" className="absolute inset-0 space-y-3 overflow-y-auto rounded-xl border border-border bg-background/70 p-3 sm:p-4">
      {messages.length===0&&<div className="space-y-2 py-6 text-center text-muted-foreground">
        <Sparkles className="mx-auto size-7 text-cyan-500" aria-hidden="true"/>
        <p className="font-semibold">Ask a question or request an analysis.</p>
        <p className="text-sm">Ask anything, or request finished work — “draft my story and save it”.</p>
      </div>}
      {messages.map(message => <article key={message.id}
        className={"max-w-full space-y-2 rounded-xl p-3 text-sm "+
          (message.kind==="user"?"ml-auto bg-cyan-600/15 sm:max-w-[86%]":"mr-auto border border-border bg-card sm:max-w-[95%]")}>
        <div className="flex items-center gap-2 font-semibold">
          {message.kind==="answer"&&<AgentIdentityIcon decorative identity={message.agent} size={28}/>}
          {message.kind==="user"?(message.analysis?"You · Analysis request":"You")+(message.failed?(message.structured?" · completion unconfirmed":" · not delivered — saved in composer for retry"):""):AGENT_IDENTITIES[message.agent]?.name||"AI Agent"}
        </div>
        <FoldedText text={message.text}/>
        {message.kind==="answer"&&message.analysis&&<details className="rounded-lg border border-border p-2 text-xs">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">Analysis basis · {message.analysis.campaign_count===null?"records unavailable":message.analysis.campaign_count+" campaign record(s) checked"} · {message.analysis.sources.length} source{message.analysis.sources.length===1?"":"s"}</summary>
          <p className="text-muted-foreground">{message.analysis.state==="data_unavailable"?"Campaign records could not be verified":message.analysis.state==="no_campaigns"?"No matching owner campaign records returned":"Based on owner-scoped campaign records and editorial checks"}{message.analysis.sources.length?"; live research from:":"; research was unavailable this time."}</p>
          {message.analysis.sources.map((source,index)=><p key={source.url}><a className="inline-flex min-h-11 items-center break-all text-cyan-800 underline dark:text-cyan-300" href={source.url} target="_blank" rel="noopener noreferrer">[{index+1}] {source.url}</a></p>)}
        </details>}
        {message.kind==="answer"&&<AgentConsultationTrail consultations={message.consultations}/>}
        {message.kind==="answer"&&<AgentDispatchCard dispatch={message.dispatch}/>}
        {message.kind==="answer"&&<GoalKnowledgeCard goalKnowledge={message.goalKnowledge}/>}
        {message.kind==="answer"&&<AgentActionReceiptCard action={message.action} mcp={message.mcp}/>}
      </article>)}
      {busy&&<article role="status" aria-label="NEXUS is working" className="mr-auto flex max-w-[95%] items-center gap-2 rounded-xl border border-cyan-500/40 bg-card p-3 text-sm">
        <AgentIdentityIcon decorative identity="nexus" size={28}/>
        <span><strong>NEXUS</strong> is working on it… <span className="text-muted-foreground">your message stays above; the result and receipt will land here in this feed.</span></span>
        <span aria-hidden="true" className="ml-auto inline-flex gap-1"><span className="size-2 animate-pulse rounded-full bg-cyan-500"/><span className="size-2 animate-pulse rounded-full bg-cyan-500 [animation-delay:150ms]"/><span className="size-2 animate-pulse rounded-full bg-cyan-500 [animation-delay:300ms]"/></span>
      </article>}
    </div>
    <ChatNewMessagePill show={chat.showNew} onClick={chat.jumpToBottom}/>
    </div>

    {permission.status==="loading"&&<p role="status" className="text-sm">Checking your private AI permission…</p>}
    {permission.status==="unavailable"&&<div role="alert" className="space-y-2 text-sm">
      <p>AI permissions could not be verified. Your account's private messages have not been sent.</p>
      <button type="button" className="min-h-11 rounded-xl border border-border px-4"
        onClick={() => setConsentRevision(value => value+1)}>Retry permission check</button>
    </div>}
    {permission.status==="ready"&&!permission.allowed&&<div className="space-y-3">
      <p role="status" className="text-sm">Enable AI Assistance to chat with NEXUS. One permission covers NEXUS and the whole specialist team — a subscription is not required.</p>
      <AIPermissionPreferences/>
    </div>}
    {error&&<p role="alert" className="rounded-xl border border-red-500/40 p-3 text-sm text-red-600 dark:text-red-300">{error}</p>}

    <NexusCampaignActionPanel key={ownerId} ownerId={ownerId} campaignId={campaignId} disabled={!permission.allowed||busy||liveState==="unavailable"} onRun={prepared=>submit(null,false,prepared)}/>
    <form onSubmit={event=>submit(event,false)} className="shrink-0 space-y-2 bg-card pb-1">
      <label htmlFor="ifund-member-agent-message" className="block text-sm font-semibold">
        Your message to NEXUS
      </label>
      <textarea id="ifund-member-agent-message" rows={2} required maxLength={MAX_MESSAGE_LENGTH}
        value={draft} onChange={event => setDrafts(previous => ({...previous,[selected]:event.target.value}))}
        onKeyDown={event => {
          if (event.key==="Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            if (draft.trim() && permission.allowed && !busy) void submit(null,false);
          }
        }}
        placeholder="Ask anything, or request finished work — “draft my story and save it”, “check my budget”, “prepare a thank-you email”…"
        className="w-full resize-y rounded-xl border border-input bg-background p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-describedby="ifund-member-ai-help"/>
      <p id="ifund-member-ai-help" className="hidden text-xs text-muted-foreground sm:block">
        Enter to send · Shift+Enter for a new line · Drafts and saves happen here with a receipt; publishing, sending and money always stop for your go-ahead.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!permission.allowed || busy || liveState==="unavailable" || !draft.trim()}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-cyan-700 px-5 font-semibold text-white disabled:opacity-40">
          <Send size={17} aria-hidden="true"/>{busy?"Responding…":"Send message"}
        </button>
        <button type="button" disabled={!permission.allowed || busy || liveState==="unavailable" || !draft.trim()}
          onClick={()=>submit(null,true)}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-cyan-500/50 px-5 font-semibold disabled:opacity-40">
          <Sparkles size={17} aria-hidden="true"/>Analyze my situation
        </button>
        <span className="text-xs text-muted-foreground">{draft.length}/{MAX_MESSAGE_LENGTH}</span>
      </div>
    </form>
    <p className="hidden shrink-0 text-xs text-muted-foreground sm:block">Replies may contain mistakes. Nothing is published, paid, or sent outside IFund without your go-ahead.</p>
    <Link className="hidden min-h-11 shrink-0 items-center text-sm font-medium text-cyan-800 underline sm:inline-flex" to="/agents?tab=recommendations">
      View your analysis and recommendations tools
    </Link>
  </section>;
}
