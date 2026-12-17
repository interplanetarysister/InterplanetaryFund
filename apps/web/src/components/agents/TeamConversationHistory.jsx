import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { authClient } from "@/api/auth";
import { loadTeamHistory, eraseTeamEvent, correctTeamStatement } from "@/api/teamContext";
import { displayTeamHistoryContent } from "@/lib/teamHistoryContent.mjs";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "./AgentIdentityIcon";
import { useChatScroll } from "@/hooks/useChatScroll";

/** Member-only, read-only by default. No claim all agents have migrated yet. */
export default function TeamConversationHistory({highlightId=null}){
  const [state,setState]=useState({status:"loading",items:[],message:""});
  const [removing,setRemoving]=useState("");
  const [editing,setEditing]=useState("");
  const [correction,setCorrection]=useState("");
  const [loadingMore,setLoadingMore]=useState(false);
  const [hasMore,setHasMore]=useState(false);
  const requestGeneration=useRef(0);
  const pendingRestore=useRef(null);
  // The RPC returns newest first; display chronological order inside a
  // bounded scroll box that opens at the newest entry (bottom). Growth
  // here is older entries prepended at the top, so no follow/pill —
  // the reader's position is restored after a prepend instead.
  const chat=useChatScroll({resetKey:state.items[0]?.id||state.status,itemCount:state.items.length,followGrowth:false});
  useLayoutEffect(()=>{
    const pending=pendingRestore.current;
    const element=chat.scrollRef.current;
    if(pending&&element){
      element.scrollTop=pending.top+(element.scrollHeight-pending.height);
      pendingRestore.current=null;
    }
  },[state.items.length,chat.scrollRef]);
  const mounted=useRef(true);
  const highlightedRef=useRef(null);
  const isHighlighted=item=>Boolean(highlightId)&&
    (item.id===highlightId||item.event_key===highlightId);
  const highlightFound=state.items.some(isHighlighted);
  // Saved-work receipt: bring the exact saved entry into view once loaded.
  useEffect(()=>{
    if(highlightFound) highlightedRef.current?.scrollIntoView({block:"center"});
  },[highlightFound,state.items.length]);
  async function refresh(){
    const generation=++requestGeneration.current;
    setState(prev=>({...prev,status:"loading",message:""}));
    try {
      const items=await loadTeamHistory(authClient());
      if(mounted.current && generation===requestGeneration.current){setState({status:"ready",items,message:""});setHasMore(items.length===30);setLoadingMore(false);}
    }catch(e){if(mounted.current && generation===requestGeneration.current){setState({status:"error",items:[],message:e.message||"History unavailable."});setLoadingMore(false);}}
  }
  // Clear account-owned records immediately when auth changes in another tab.
  // A pending read cannot repopulate the prior owner's conversation after reset.
  useEffect(()=>{
    const client=authClient();
    const {data}=client.auth.onAuthStateChange((event)=>{
      if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="USER_UPDATED"){
        requestGeneration.current++;
        setState({status:"error",items:[],message:"Account session changed. Refresh to verify your private history."});
        setHasMore(false);
        setEditing("");setCorrection("");setRemoving("");setLoadingMore(false);
      }
    });
    return ()=>data?.subscription?.unsubscribe();
  },[]);
  useEffect(()=>{let alive=true;mounted.current=true;const generation=++requestGeneration.current;(async()=>{
    try{const items=await loadTeamHistory(authClient());if(alive && generation===requestGeneration.current){setState({status:"ready",items,message:""});setHasMore(items.length===30);}}
    catch(e){if(alive && generation===requestGeneration.current)setState({status:"error",items:[],message:e.message||"History unavailable."});}
  })();return()=>{alive=false;mounted.current=false;requestGeneration.current++;};},[]);
  async function loadMore(){
    if(loadingMore||state.status!=="ready"||!state.items.length)return;
    const last=state.items[state.items.length-1];
    const generation=requestGeneration.current;
    const element=chat.scrollRef.current;
    if(element)pendingRestore.current={height:element.scrollHeight,top:element.scrollTop};
    setLoadingMore(true);
    try{
      const next=await loadTeamHistory(authClient(),{beforeAt:last.recorded_at,beforeId:last.id});
      if(mounted.current && generation===requestGeneration.current){
        setState(prev=>({...prev,items:[...prev.items,...next.filter(item=>!prev.items.some(saved=>saved.id===item.id))],message:""}));
        setHasMore(next.length===30);
      }
    }catch(e){if(mounted.current && generation===requestGeneration.current)setState(prev=>({...prev,message:e.message||"Older history could not be loaded."}));}
    finally{
      if(mounted.current && generation===requestGeneration.current)setLoadingMore(false);
      // If nothing was prepended, do not let a stale restore fire later.
      setTimeout(()=>{pendingRestore.current=null;},0);
    }
  }
  async function remove(row){
    if(removing||editing)return;
    const generation=requestGeneration.current;
    setRemoving(row.id);
    try{
      await eraseTeamEvent(authClient(),row.event_key);
      if(mounted.current && generation===requestGeneration.current)
        setState(prev=>({...prev,items:prev.items.filter(item=>item.id!==row.id),message:"Entry removed from shared team history."}));
    }catch(e){if(mounted.current && generation===requestGeneration.current)setState(prev=>({...prev,message:e.message||"Removal failed."}));}
    finally{if(mounted.current && generation===requestGeneration.current)setRemoving("");}
  }
  async function saveCorrection(row){
    if(removing||editing!==row.id)return;
    const generation=requestGeneration.current;
    setRemoving(row.id);
    try{
      await correctTeamStatement(authClient(),row.event_key,correction);
      if(mounted.current && generation===requestGeneration.current){
        setEditing("");setCorrection("");
        await refresh();
      }
    }catch(e){if(mounted.current && generation===requestGeneration.current)setState(prev=>({...prev,message:e.message||"Correction was not saved."}));}
    finally{if(mounted.current && generation===requestGeneration.current)setRemoving("");}
  }
  return <section className="rounded-2xl border border-border bg-card p-5" aria-label="Your shared team history">
    <h2 className="text-lg font-semibold">Your shared team history</h2>
    <p className="mt-2 text-sm text-muted-foreground">Your private shared team context is on. Saved exchanges appear here; a missing entry does not prove a conversation never happened.</p>
    <button type="button" className="mt-3 min-h-11 rounded-xl border border-border px-4 text-sm font-semibold" onClick={refresh} disabled={state.status==="loading"}>Refresh history</button>
    {state.status==="loading"&&<p className="mt-3 text-sm" role="status">{state.message||"Loading private team records…"}</p>}
    {state.status==="error"&&<p className="mt-3 text-sm text-red-700" role="alert">{state.message}</p>}
    {state.status==="ready"&&<div className="mt-4 space-y-3">
      {state.message&&<p className="text-sm" role="status">{state.message}</p>}
      {state.items.length===0 ? <p className="text-sm text-muted-foreground">No recorded team exchanges yet.</p> : <>
      {hasMore&&<button type="button" onClick={loadMore} disabled={loadingMore||Boolean(removing)||Boolean(editing)} className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">{loadingMore?"Loading…":"Load older conversations"}</button>}
      <div ref={chat.scrollRef} {...chat.scrollProps} role="log" aria-label="Saved team exchanges, oldest first" className="max-h-[32rem] space-y-3 overflow-y-auto rounded-xl border border-border bg-background/70 p-3">
      {highlightId&&!highlightFound&&<p className="text-sm" role="status">Your saved entry is not in the newest records shown{hasMore?" — load older conversations to reach it":""}. It stays private to your account.</p>}
      {[...state.items].reverse().map(item=><article key={item.id} ref={isHighlighted(item)?highlightedRef:null} aria-label={isHighlighted(item)?"Your saved work":""} className={"rounded-xl border bg-card p-3 "+(isHighlighted(item)?"border-emerald-400 ring-2 ring-emerald-400/60":"border-border")}>
        {isHighlighted(item)&&<p className="mb-2 text-xs font-semibold text-emerald-600">Your saved work</p>}
        <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <strong className="inline-flex min-w-0 items-center gap-2">
            {Object.hasOwn(AGENT_IDENTITIES, item.agent_id) && <AgentIdentityIcon identity={item.agent_id} size={22}/>}
            <span className="break-words">{AGENT_IDENTITIES[item.agent_id]?.name||"IFund agent"} · {item.speaker==="user"?"You":"Agent"}</span>
          </strong>
          <time dateTime={item.recorded_at}>{new Date(item.recorded_at).toLocaleString()}</time>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.speaker==="agent"?displayTeamHistoryContent(item.content):item.content}</p>
        {item.speaker==="user" && <button type="button" disabled={Boolean(removing)||loadingMore} className="mt-2 mr-2 min-h-11 rounded-lg border border-border px-3 text-xs" onClick={()=>{setEditing(item.id);setCorrection(item.content);}}>Correct statement</button>}
                <button type="button" className="mt-2 min-h-11 rounded-lg border border-border px-3 text-xs" disabled={Boolean(removing)||Boolean(editing)||loadingMore} onClick={()=>remove(item)}>Remove from team history</button>
        {editing===item.id&&<div className="mt-3 space-y-2">
          <label htmlFor={"correct-"+item.id} className="text-xs font-medium">Correct your saved statement</label>
          <textarea id={"correct-"+item.id} value={correction} onChange={e=>setCorrection(e.target.value)} maxLength={4000} rows={3}
            className="w-full rounded-lg border border-input bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex gap-2">
            <button type="button" onClick={()=>saveCorrection(item)} disabled={Boolean(removing)||!correction.trim()} className="min-h-11 rounded-lg bg-primary px-3 text-sm text-primary-foreground">Save correction</button>
            <button type="button" onClick={()=>{setEditing("");setCorrection("");}} className="min-h-11 rounded-lg border border-border px-3 text-sm">Cancel</button>
          </div>
        </div>}
      </article>)}
      </div>
      </>}
    </div>}
  </section>;
}
