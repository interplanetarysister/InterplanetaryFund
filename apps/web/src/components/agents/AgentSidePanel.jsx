import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { interpretVoiceSiteCommand, voiceSiteGuidance, goalPromptFromVoice } from "@/lib/voiceSiteIntents.mjs";
import { X, Send, ExternalLink, Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { useAuthSession } from "@/hooks/useAuthSession";
import { authClient } from "@/api/auth";
import { askIFundAgent } from "@/lib/agentQuestions";
import { loadTeamHistory } from "@/api/teamContext";
import { groupMemberAgentHistory } from "@/lib/memberAgentHistory.mjs";
import { mergePanelHistory } from "@/lib/agentSidePanelHistory.mjs";
import { canAskAgentWithSavedPermission } from "@/lib/agentAdvisoryPermission.mjs";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";
import { makeRecognition, speakAgent, stopSpeaking, canSpeak } from "@/lib/agentSpeech.mjs";
import AgentConsultationTrail from "@/components/agents/AgentConsultationTrail";
import AgentDispatchCard from "@/components/agents/AgentDispatchCard";
import AgentActionReceiptCard from "@/components/agents/AgentActionReceiptCard";
import GoalKnowledgeCard from "@/components/agents/GoalKnowledgeCard";

import { agentLiveState, fetchAgentServiceStatus, AGENT_LIVE_LABELS } from "@/lib/agentRoster.mjs";
import AgentTeamRoster from "@/components/agents/AgentTeamRoster";
import { useChatScroll } from "@/hooks/useChatScroll";
import { chatGrowthCount } from "@/lib/chatScroll.mjs";
import ChatNewMessagePill from "@/components/chat/ChatNewMessagePill";
import HubbleArt from "@/components/cosmic/HubbleArt";

// Single-agent chat (owner directive 2026-12-15): this panel is always
// NEXUS. Specialists are the team behind NEXUS, shown in the roster and
// named in receipts; there is no agent switcher. Their workspaces stay
// reachable from the roster as optional shortcuts.
/** A non-modal workspace companion: route changes must never reset a conversation. */
export default function AgentSidePanel({ agent, onSelect, onClose, voiceSuggestion }) {
  const { user } = useAuthSession();
  const navigate=useNavigate();
  const location=useLocation();
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [availability, setAvailability] = useState({ loading: true, enabled: false, reason: "" });
  const [consentRevision, setConsentRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [historyState, setHistoryState] = useState({ status: "idle" });
  const [error, setError] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [handsFree,setHandsFree]=useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [compact, setCompact] = useState(false);
  const speechRef = useRef(null);
  const dictationBase = useRef("");
  const speechToken = useRef(0);
  const consumedSuggestion=useRef(null);
  const active = useRef(null);
  const panel = useRef(null);
  const previousOwner = useRef(user?.id || null);
  const historyGeneration = useRef(0);
  const historyLoadedOwnerRef = useRef(null);
  const historyOwnerRef = useRef(user?.id || null);
  historyOwnerRef.current = user?.id || null;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const identity = "nexus";
  const [serviceStatus,setServiceStatus]=useState(undefined);
  useEffect(()=>{const c=new AbortController();
    fetchAgentServiceStatus(fetch,c.signal).then(s=>{if(!c.signal.aborted)setServiceStatus(s);});
    return()=>c.abort();},[]);
  const liveState=serviceStatus===undefined?"unknown":agentLiveState(serviceStatus,identity);
  // Start at the newest message on open/agent switch; follow new
  // messages only while pinned, otherwise offer the "↓ New" pill.
  const chat = useChatScroll({ resetKey: agent ? identity : "closed", itemCount: chatGrowthCount(messages.length + (error ? 1 : 0) + (voiceError ? 1 : 0), busy),
    growthKey: (messages[messages.length - 1]?.id || "empty") + "|" + busy + "|" + (error ? 1 : 0) + "|" + (voiceError ? 1 : 0) });
  useEffect(() => {
    if(!voiceSuggestion?.text || !agent || consumedSuggestion.current===voiceSuggestion.id)return;
    consumedSuggestion.current=voiceSuggestion.id;
    setQuestion(value=>[value,voiceSuggestion.text].filter(Boolean).join(" ").slice(0,2000));
    // Voice stays opt-in: prefill never enables spoken answers.
  },[voiceSuggestion,agent]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!agent || !compact || !panel.current) return;
    const previousFocus = document.activeElement;
    const node = panel.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.focus({ preventScroll: true });
    const selector = 'a[href], button:not([disabled]), textarea:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...node.querySelectorAll(selector)].filter(element => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
    };
  }, [agent, compact]);
  function stopListening() {
    speechToken.current += 1;
    const current = speechRef.current;
    speechRef.current = null;
    if (current) { current.onend = null; current.onerror = null; current.onresult = null; current.abort(); }
    setListening(false);
  }
  function stopAudio() {
    stopSpeaking();
    setSpeaking(false);
  }
  function toggleDictation() {
    if (listening) { stopListening(); return; }
    if (busy) return;
    const token = ++speechToken.current;
    dictationBase.current = question.trim();
    setVoiceError("");
    stopAudio();
    const recognition = makeRecognition({
      onText: ({ final, interim }) => {
        if (speechToken.current !== token) return;
        if (final) {
          const action=interpretVoiceSiteCommand(final,{authenticated:Boolean(user?.id&&!user.is_anonymous&&user.email_confirmed_at)});
          if(action){
            const feedback=voiceSiteGuidance(action);
            setVoiceError("NEXUS · "+feedback);
            setQuestion("");
            dictationBase.current="";
            stopListening();
            if(voiceEnabled && canSpeak())speakAgent(feedback,"nexus");
            navigate(action.route);
            return;
          }
        }
        if(final && !availability.enabled){
          const goal=goalPromptFromVoice(final);
          if(goal){
            const narration="Let's explore possible funding, supplies, skills, and other support for your goal. Nothing is being published.";
            if(voiceEnabled && canSpeak())speakAgent(narration,"nexus");
            stopListening();
            navigate("/what-if",{state:{prompt:goal,source:"nexus-voice"}});
            return;
          }
        }
        const combined=[dictationBase.current,final||interim].filter(Boolean).join(" ").slice(0,2000);
        setQuestion(combined);
        if(final)dictationBase.current=combined;
        if(final && handsFree && availability.enabled){void sendAgentQuestion(combined);}
      },
      onError: message => { if (speechToken.current === token) { setVoiceError(message); setListening(false); } },
      onEnd: () => { if (speechToken.current === token) { speechRef.current = null; setListening(false); } }
    });
    if (!recognition) { setVoiceError("Speech recognition is unsupported in this browser. You can type instead."); return; }
    speechRef.current = recognition;
    try { recognition.start(); setListening(true); }
    catch { speechRef.current = null; setListening(false); setVoiceError("Microphone access could not start. You can type instead."); }
  }

  useEffect(() => {
    if (previousOwner.current !== (user?.id || null)) {
      previousOwner.current = user?.id || null;
      active.current?.abort();
      stopListening();
      stopAudio();
      setVoiceEnabled(false);
      historyGeneration.current += 1;
      historyLoadedOwnerRef.current = null;
      setHistoryState({ status: "idle" });
      setMessages([]);
      setQuestion("");
      setError("");
    }
  }, [user?.id]);
  useEffect(() => {
    if (!agent) { active.current?.abort(); stopListening(); stopAudio(); }
  }, [agent]);
  useEffect(() => {
    const refresh = event => {
      if (event.detail?.ownerId !== user?.id) return;
      active.current?.abort();
      stopListening();
      stopAudio();
      setAvailability({loading:true,enabled:false,reason:""});
      setConsentRevision(value => value + 1);
    };
    window.addEventListener("ifund-ai-consent-changed",refresh);
    return () => window.removeEventListener("ifund-ai-consent-changed",refresh);
  }, [user?.id]);
  useEffect(() => {
    const controller = new AbortController();
    const owner = user?.id;
    setAvailability({ loading: true, enabled: false, reason: "" });
    if (!owner) {
      setAvailability({ loading: false, enabled: false, reason: "Sign in to chat with NEXUS." });
      return () => controller.abort();
    }
    (async () => {
      try {
        const client = authClient();
        // Advisory status and paid subscriptions are not chat entitlements.
        // A verified member with saved AI consent can send on every IFund page.
        const [preferences, identityResponse] = await Promise.all([
          client.from("ifund_ai_permission_preferences").select("owner_id,allow_ai_campaign_drafts,allow_ai_outreach_drafts,allow_future_internal_ai_assistance").eq("owner_id", owner).maybeSingle(),
          client.auth.getUser(),
        ]);
        const verified = identityResponse.data?.user;
        const permitted = !preferences.error && canAskAgentWithSavedPermission({ user: verified, ownerId: owner, preferences: preferences.data });
        if (controller.signal.aborted) return;
        setAvailability({
          loading: false, enabled: permitted && verified?.id === owner,
          reason: !permitted ? "Enable AI assistance in your permissions to chat with NEXUS. One permission covers the whole team." : "",
        });
      } catch {
        if (!controller.signal.aborted) setAvailability({ loading: false, enabled: false, reason: "Agent access could not be verified." });
      }
    })();
    return () => controller.abort();
  }, [user?.id, consentRevision]);

  // Saved conversation (2026-12-17 round 2): the panel used to start
  // empty on every page load, so a signed-in member opening Ask NEXUS
  // saw only the intro instead of their history at the newest message.
  // Load the same owner-scoped team history inline Messaging uses:
  // prefetch once sign-in resolves so the first open already shows it,
  // and refresh on every open so exchanges from Messaging appear.
  // Reading saved history is not gated on AI-assistance permission.
  // A failed read keeps any in-session messages and never blocks sending.
  useEffect(() => {
    const owner = user?.id || null;
    if (!owner) {
      setHistoryState({ status: "idle" });
      return;
    }
    if (!agent && historyLoadedOwnerRef.current === owner) return;
    const generation = ++historyGeneration.current;
    setHistoryState({ status: "loading" });
    (async () => {
      try {
        const saved = await loadTeamHistory(authClient(), { limit: 60 });
        if (generation !== historyGeneration.current || historyOwnerRef.current !== owner) return;
        historyLoadedOwnerRef.current = owner;
        const history = groupMemberAgentHistory(saved).nexus || [];
        setMessages(current => mergePanelHistory(history, current));
        setHistoryState({ status: "ready" });
      } catch {
        if (generation !== historyGeneration.current || historyOwnerRef.current !== owner) return;
        setHistoryState({ status: "error" });
      }
    })();
  }, [agent, user?.id]);

  useEffect(() => () => { speechRef.current?.abort(); stopSpeaking(); }, []);
  async function sendAgentQuestion(raw) {
    const text = String(raw||"").trim();
    if(/(?:password|verification code|one.time code|secret code|security code)\s*(?:is|:)?\s*[\w-]+/i.test(text)){
      setVoiceError("For your security, do not speak passwords or account codes. Use the secure sign-in form.");
      setQuestion("");return;
    }
    if (!availability.enabled || liveState==="unavailable" || busy || text.length < 1 || text.length > 2000 || !user?.id) return;
    stopListening();
    stopAudio();
    setQuestion("");
    setError("");
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setBusy(true);
    chat.pinToBottom();
    const userMessageId = crypto.randomUUID();
    setMessages(items => [...items, { id: userMessageId, agent: identity, kind: "user", text }]);
    try {
      const response = await askIFundAgent(authClient(), { question: text, agent: identity, ownerId: user.id, signal: controller.signal });
      if (!controller.signal.aborted) {
        // The server saved this exchange: on the next history refresh the
        // saved rendering replaces these local copies (no duplicates).
        setMessages(items => [...items.map(item => item.id === userMessageId ? { ...item, recorded: true } : item),
          { id: crypto.randomUUID(), agent: response.agent, kind: "answer", text: response.answer, consultations:response.consultations, dispatch:response.dispatch, goalKnowledge:response.goal_knowledge, action:response.action, recorded: true }]);
        if (voiceEnabled && speakAgent(response.answer, response.agent, {onEnd: () => setSpeaking(false)})) setSpeaking(true);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setQuestion(text);
        setError(cause?.message || "The agent could not answer. Your message is ready to retry.");
      }
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }

  function submit(event){event.preventDefault();void sendAgentQuestion(question);}
  if (!agent) return null;
  return <aside ref={panel} className="ifund-agent-side-panel" aria-label="Chat with NEXUS" aria-live="off"
    role={compact ? "dialog" : undefined} aria-modal={compact ? "true" : undefined} tabIndex={compact ? -1 : undefined}>
    <header className="ifund-agent-panel-header shrink-0">
      <div className="flex items-center gap-3 min-w-0"><AgentIdentityIcon identity={identity} size={42}/>
        <div><h2 className="font-bold tracking-wide">{AGENT_IDENTITIES[identity].name}</h2><p className="text-sm text-slate-300">{AGENT_IDENTITIES[identity].role}</p></div>
      </div>
      <button type="button" onClick={() => { stopListening(); stopAudio(); onClose(); }} className="ifund-agent-panel-close inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-white/10" aria-label="Close agent panel"><X size={22}/></button>
    </header>
    <div className="ifund-art-integrated shrink-0 px-4 pb-2"><HubbleArt surface="nexusPopout" decorative creditClassName="ifund-hubble-credit-on-art"><p className="ifund-art-overlay ifund-art-overlay-dark ifund-agent-panel-intro text-sm leading-relaxed">One chat with NEXUS while you browse — the specialist team works behind NEXUS and finished drafts come back here with a receipt.</p></HubbleArt></div>
    <p role="status" className="shrink-0 px-4 pb-2 text-xs text-slate-400">{serviceStatus===undefined?"Checking agent connection…":AGENT_LIVE_LABELS[liveState]}</p>
    <div className="shrink-0 px-4 pb-2"><AgentTeamRoster compact onDark/></div>
    {historyState.status === "error" && <p role="status" className="px-4 pb-2 text-xs text-amber-300">Saved history could not be loaded. You can still send a new message.</p>}
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={chat.scrollRef} {...chat.scrollProps} className="ifund-agent-panel-messages" role="log" aria-label="Agent messages" aria-live="polite">
      {messages.length === 0 && historyState.status === "loading" && <div className="ifund-agent-panel-welcome" role="status">
        Loading your conversation…
      </div>}
      {messages.length === 0 && historyState.status !== "loading" && <div className="ifund-agent-panel-welcome">
        Ask NEXUS anything, or request finished work. The right specialist does it; NEXUS verifies and returns the receipt.
      </div>}
      {messages.map((message) => <div key={message.id} className={"ifund-agent-message " + message.kind}>
        {message.kind === "answer" && <div className="mb-1 flex min-w-0 items-center gap-2">
          <AgentIdentityIcon identity={message.agent} size={24}/>
          <strong className="min-w-0 break-words">{AGENT_IDENTITIES[message.agent]?.name || "Agent"}</strong>
        </div>}
        {message.kind==="answer" && <AgentConsultationTrail consultations={message.consultations}/>}
        {message.kind==="answer" && <AgentDispatchCard dispatch={message.dispatch} onDark/>}
        {message.kind==="answer" && <GoalKnowledgeCard goalKnowledge={message.goalKnowledge} onDark/>}
        <p className="whitespace-pre-wrap break-words">{message.text}</p>
        {message.kind==="answer" && <AgentActionReceiptCard action={message.action}/>}
      </div>)}
      {busy && <p role="status" className="text-sm text-slate-400">Checking your question…</p>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {voiceError && <p role="alert" className="text-sm text-amber-300">{voiceError}</p>}
    </div>
    <ChatNewMessagePill show={chat.showNew} onClick={chat.jumpToBottom}/>
    </div>
    <div className="ifund-agent-panel-compose">

      {!availability.enabled && <p role="status" className="mb-2 text-sm text-slate-200">{availability.loading ? "Checking agent access…" : availability.reason}{" "}
        {!user ? <Link className="underline" to={"/login?returnTo=" + encodeURIComponent(location.pathname)}>Sign in</Link> :
          <Link className="underline" to="/permissions?section=ai">Turn on AI assistance in Permissions</Link>}
      </p>}
      <details className="ifund-agent-composer-options">
        <summary>Voice controls and shortcuts{listening ? " · Listening" : speaking ? " · Speaking" : ""}</summary>
        <div className="ifund-agent-composer-options-body">
          <nav aria-label="Quick site navigation" className="mb-3 flex flex-wrap gap-2 text-xs">
            <Link to="/help" className="inline-flex min-h-11 items-center rounded-xl border border-slate-600 px-3 text-cyan-200">Site help</Link>
            <Link to="/create?manual=1" className="inline-flex min-h-11 items-center rounded-xl border border-slate-600 px-3 text-cyan-200">Create a campaign</Link>
            <Link to="/discover" className="inline-flex min-h-11 items-center rounded-xl border border-slate-600 px-3 text-cyan-200">Discover</Link>
            {user && <Link to="/dashboard" className="inline-flex min-h-11 items-center rounded-xl border border-slate-600 px-3 text-cyan-200">Dashboard</Link>}
          </nav>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <button type="button" aria-label={listening ? "Stop dictation" : "Dictate a message"} aria-pressed={listening}
              disabled={busy} onClick={toggleDictation}
              className="ifund-agent-panel-tool inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-600 px-3 py-2 text-sm text-white disabled:opacity-40">
              {listening ? <MicOff size={16}/> : <Mic size={16}/>}
              {listening ? "Stop listening" : "Speak"}
            </button>
            <button type="button" aria-label={voiceEnabled ? "Turn off spoken answers" : "Turn on spoken answers"}
              aria-pressed={voiceEnabled} disabled={!canSpeak()}
              onClick={() => { if (voiceEnabled) stopAudio(); setVoiceEnabled(value => !value); }}
              className="ifund-agent-panel-tool inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-600 px-3 py-2 text-sm text-white disabled:opacity-40">
              {voiceEnabled ? <Volume2 size={16}/> : <VolumeX size={16}/>}
              {voiceEnabled ? "Voice on" : "Voice off"}
            </button>
            <button type="button" aria-label={handsFree?"Disable hands-free voice questions":"Enable hands-free voice questions"} aria-pressed={handsFree}
              onClick={()=>{const next=!handsFree;setHandsFree(next);if(next)setVoiceEnabled(true);}}
              className="ifund-agent-panel-tool min-h-11 rounded-lg border border-slate-600 px-3 py-2 text-sm text-white">
              {handsFree?"Hands-free on":"Hands-free questions"}
            </button>
            {speaking && <button type="button" onClick={stopAudio} className="ifund-agent-panel-tool min-h-11 rounded-lg border border-slate-600 px-3 py-2 text-sm text-white">Stop audio</button>}
            {listening && <span role="status" className="text-xs text-cyan-300">Listening… you can say “open signup”, “create a campaign”, or “publish my update”.</span>}
          </div>
          <p className="mb-2 text-xs text-slate-400">Voice is opt-in and off by default. Dictation uses your browser&rsquo;s speech service, which may process audio on the provider&rsquo;s servers. Never speak passwords or codes.</p>
        </div>
      </details>
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor="ifund-side-agent-question" className="sr-only">Message NEXUS</label>
        <textarea id="ifund-side-agent-question" rows={2} maxLength={2000}
          value={question} onChange={event => setQuestion(event.target.value)} placeholder="Message NEXUS…"
          className="min-w-0 flex-1 resize-none rounded-xl border border-slate-500 bg-slate-950 p-3 text-sm text-white placeholder:text-slate-400"/>
        <button type="submit" aria-label="Send message to NEXUS" disabled={!availability.enabled || busy || liveState==="unavailable" || question.trim().length < 1}
          className="ifund-agent-panel-send inline-flex min-h-11 min-w-11 items-center justify-center self-end rounded-xl bg-cyan-700 p-3 text-white disabled:opacity-40"><Send size={18} aria-hidden="true"/></button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link to="/agents" className="ifund-agent-panel-tool inline-flex min-h-11 items-center gap-1 text-sm text-cyan-300">Meet the team <ExternalLink size={12}/></Link>
        <Link to="/messaging" className="ifund-agent-panel-tool inline-flex min-h-11 items-center gap-1 text-sm text-cyan-300">Open in Messaging <ExternalLink size={12}/></Link>
      </div>
    </div>
  </aside>;
}
