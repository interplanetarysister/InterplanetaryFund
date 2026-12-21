import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { authClient } from "@/api/auth";
import { listPublishTargets, publishPost } from "@/lib/publishClient";
import { AGENT_IDENTITIES, AgentIdentityIcon } from "@/components/agents/AgentIdentityIcon";

const LABELS = {
  story:"SAGA", polaris:"MERIDIAN", echo:"RESONANCE", orbit:"PERIGEE", nexus:"ZENITH", owner:"You",
};
function AgentLabel({ agent, children }) {
  const identity = Object.hasOwn(AGENT_IDENTITIES, agent) ? agent : null;
  return <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
    {identity && <AgentIdentityIcon decorative identity={identity} size={22}/>}
    <span className="break-words">{children}</span>
  </span>;
}
/** Displays rule-based suggestions persisted in the account's private editorial queue.
 * This does not claim that any model has independently deliberated or executed a task.
 */
export default function EditorialAgentQueue() {
  const [open,setOpen] = useState(false);
  const reviewsPanelId = useId();
  const [refresh,setRefresh] = useState(0);
  const [state,setState] = useState({phase:"idle",rows:[],error:""});
  const [acknowledging,setAcknowledging] = useState("");
  const [notice,setNotice] = useState("");
  const [drafts,setDrafts] = useState({});
  const [posting,setPosting] = useState("");
  const [postingDraft,setPostingDraft] = useState("");
  const [draftTargets,setDraftTargets] = useState({});
  const [draftTargetIds,setDraftTargetIds] = useState({});
  async function acknowledge(item) {
    if(acknowledging)return;
    setAcknowledging(item.review_id);setNotice("");
    try {
      const {data,error}=await authClient().rpc("ifund_acknowledge_editorial_review",{
        p_review_id:item.review_id,
      });
      if(error||data!==true)throw new Error(error?.message||"Review acknowledgment was not confirmed.");
      setNotice("Your review acknowledgment was recorded. This does not certify an agent action.");
      setRefresh(v=>v+1);
    }catch(e){setNotice(e.message||"Unable to update review.");}
    finally{setAcknowledging("")}
  }
  async function comment(item) {
    if (posting) return;
    const body=String(drafts[item.review_id]||"").trim();
    if(body.length<8||body.length>1200){setNotice("Comments must contain 8–1,200 characters.");return;}
    setPosting(item.review_id);setNotice("");
    try {
      const {data,error}=await authClient().rpc("ifund_add_editorial_review_comment",{
        p_review_id:item.review_id,p_comment:body,
      });
      if(error||!Array.isArray(data)||data.length!==1||data[0]?.review_id!==item.review_id)
        throw new Error(error?.message||"Discussion comment was not confirmed.");
      setDrafts(previous=>({...previous,[item.review_id]:""}));
      setNotice("Your feedback was saved to the private review thread. Agent execution has not been verified.");
      setRefresh(v=>v+1);
    }catch(e){setNotice(e.message||"Unable to save discussion comment.");}
    finally{setPosting("");}
  }
  function draftNoteFor(item) {
    return Array.isArray(item.discussion)
      ? item.discussion.find((note) => note?.kind === "post_draft") || null
      : null;
  }
  async function postDraftNow(item, draftNote, targetId) {
    await publishPost({
      provider: draftNote.provider,
      target_id: targetId,
      text: draftNote.text,
      link: draftNote.link || null,
      campaign_id: item.campaign_id,
      draft_id: item.review_id,
    });
    setNotice("Posted to " + (draftNote.provider === "facebook_pages" ? "Facebook Pages" : draftNote.provider) + ".");
    setRefresh((v) => v + 1);
  }
  // A queued post draft is posted only by the member's explicit press, after
  // they pick the Page. One target posts straight away; several targets ask
  // the member to choose first. The publish worker marks the draft
  // acknowledged only after the provider accepts the post.
  async function loadDraftTargets(item, draftNote) {
    if (postingDraft) return;
    setPostingDraft(item.review_id); setNotice("");
    try {
      const list = await listPublishTargets(draftNote.provider);
      if (list.length === 0) throw new Error("No Pages with posting access were found on this account.");
      setDraftTargets((previous) => ({ ...previous, [item.review_id]: list }));
      if (list.length === 1) {
        setDraftTargetIds((previous) => ({ ...previous, [item.review_id]: list[0].id }));
        await postDraftNow(item, draftNote, list[0].id);
      }
    } catch (e) { setNotice(e.message || "This draft could not be posted."); }
    finally { setPostingDraft(""); }
  }
  async function confirmPostDraft(item, draftNote) {
    const targetId = draftTargetIds[item.review_id];
    if (!targetId || postingDraft) return;
    setPostingDraft(item.review_id); setNotice("");
    try { await postDraftNow(item, draftNote, targetId); }
    catch (e) { setNotice(e.message || "This draft could not be posted."); }
    finally { setPostingDraft(""); }
  }
  useEffect(()=>{
    if(!open)return;
    let active=true;
    setState({phase:"loading",rows:[],error:""});
    authClient().rpc("ifund_my_editorial_agent_reviews").then(({data,error})=>{
      if(!active)return;
      if(error||!Array.isArray(data))throw new Error("Private editorial reviews could not be verified.");
      setState({phase:"ready",rows:data,error:""});
    }).catch(e=>{if(active)setState({phase:"error",rows:[],error:e.message||"Unavailable"});});
    return ()=>{active=false};
  },[open,refresh]);
  return <section className="rounded-2xl border border-border bg-card p-5 space-y-3" aria-label="Cross-agent editorial review queue">
    <h2 className="text-xl font-semibold">Prepublication agent review queue</h2>
    <p className="text-sm text-muted-foreground">
      Owner-submitted improvement proposals are organized by specialist role.
      Perspectives here are free deterministic editorial prompts, not an independent AI conversation.
      Your story text is not copied into these queue records.
    </p>
    <div className="flex flex-wrap gap-2">
      <button type="button" aria-expanded={open} aria-controls={reviewsPanelId} onClick={()=>setOpen(v=>!v)} className="min-h-11 rounded-xl border px-4 font-semibold">
        {open?"Hide":"Open"} private editorial reviews
      </button>
      {open && <button type="button" onClick={()=>setRefresh(n=>n+1)} className="min-h-11 rounded-xl border px-4">Refresh</button>}
    </div>
    {open && <div id={reviewsPanelId}>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {state.phase==="loading" && <p role="status">Loading authorized reviews…</p>}
      {state.phase==="error" && <p role="alert" className="text-red-600">{state.error}</p>}
      {state.phase==="ready" && (state.rows.length===0
        ? <p className="text-sm text-muted-foreground">No editorial proposals recorded yet. Save a draft and use its Prepublication quality review.</p>
        : <ul className="space-y-4">{state.rows.map(item=><li key={item.review_id} className="rounded-xl border p-4 space-y-2">
          <p className="text-sm uppercase tracking-wide text-muted-foreground"><AgentLabel agent={item.lead_agent}>{LABELS[item.lead_agent]||"Agent"} · {item.review_status||"Queued"}</AgentLabel></p>
          <h3 className="font-semibold">{item.task_title}</h3>
          <p className="text-sm">{item.suggested_action}</p>
          {Array.isArray(item.discussion) && item.discussion.length>0 &&
            <ol className="space-y-2">{item.discussion.map((note,i)=><li key={i} className="rounded-lg bg-muted/50 p-3 text-sm">
              <strong><AgentLabel agent={note.agent}>{LABELS[note.agent]||"Agent"} — {note.kind==="owner_comment"?"Your feedback":note.kind==="rule_based_proposal"?"Rule-based proposal":note.kind==="post_draft"?"Post draft":note.kind==="rule_based_next_step"?"Suggested follow-up":note.kind==="agent_analysis"?"Worker-reported analysis":note.kind==="agent_critique"?"Worker-reported critique":note.kind==="agent_synthesis"?"Worker-reported synthesis":"Rule-based cross-review"}</AgentLabel></strong>
              <p className="mt-1">{note.text}</p>
              {note.provenance==="service_worker_report"&&<p className="mt-1 text-xs text-muted-foreground">Reported by a specialist worker; independent AI/provider execution proof is not provided by this record alone.</p>}
            </li>)}</ol>}
          {String(item.finding_id || "").startsWith("post_draft_") && draftNoteFor(item) && <div className="space-y-2 rounded-lg border border-border p-3">
            <p className="text-sm font-semibold">Draft post for {draftNoteFor(item).provider === "facebook_pages" ? "Facebook Pages" : draftNoteFor(item).provider}</p>
            <p className="whitespace-pre-wrap text-sm">{draftNoteFor(item).text}</p>
            {draftNoteFor(item).link && <p className="break-words text-sm text-muted-foreground">{draftNoteFor(item).link}</p>}
            {item.review_status === "queued" && <>
              {Array.isArray(draftTargets[item.review_id]) ? <>
                <label className="block text-sm font-semibold" htmlFor={"draft-target-" + item.review_id}>Post to
                  <select id={"draft-target-" + item.review_id} className="mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3"
                    value={draftTargetIds[item.review_id] || ""}
                    onChange={(event) => setDraftTargetIds((previous) => ({ ...previous, [item.review_id]: event.target.value }))}>
                    <option value="">Choose a Page…</option>
                    {draftTargets[item.review_id].map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
                  </select>
                </label>
                <button type="button" disabled={!draftTargetIds[item.review_id] || Boolean(postingDraft)}
                  onClick={() => confirmPostDraft(item, draftNoteFor(item))}
                  className="min-h-11 rounded-lg border border-cyan-500 px-4 font-semibold disabled:opacity-50">
                  {postingDraft === item.review_id ? "Posting…" : "Post this draft now"}
                </button>
              </> : <button type="button" disabled={Boolean(postingDraft)}
                onClick={() => loadDraftTargets(item, draftNoteFor(item))}
                className="min-h-11 rounded-lg border border-cyan-500 px-4 font-semibold disabled:opacity-50">
                {postingDraft === item.review_id ? "Loading Pages…" : "Post this draft"}
              </button>}
              <p className="text-xs text-muted-foreground">Posting publishes to the Page you choose. Nothing is posted until you press Post.</p>
            </>}
          </div>}
          {item.review_status!=="acknowledged" && <div className="space-y-2 rounded-lg border border-border p-3">
            <label className="block text-sm font-semibold" htmlFor={"editorial-response-"+item.review_id}>
              Add feedback for the agent team
            </label>
            <textarea id={"editorial-response-"+item.review_id} value={drafts[item.review_id]||""}
              onChange={event=>setDrafts(previous=>({...previous,[item.review_id]:event.target.value}))}
              maxLength={1200} rows={3} className="w-full rounded-lg border border-input bg-background p-3 text-sm"
              placeholder="Explain the facts, tone or context you want the reviewers to consider. Do not include account credentials." />
            <p className="text-xs text-muted-foreground">This feedback stays in your private campaign review thread. Rule-based specialist prompts are not proof of live agent discussion.</p>
            <button type="button" disabled={Boolean(posting)||String(drafts[item.review_id]||"").trim().length<8}
              onClick={()=>comment(item)} className="min-h-11 rounded-lg border border-cyan-500 px-4 font-semibold disabled:opacity-50">
              {posting===item.review_id?"Saving feedback…":"Submit feedback for cross-review"}
            </button>
          </div>}
          <Link className="inline-flex min-h-11 items-center underline" to={`/campaigns/${encodeURIComponent(item.campaign_id)}/edit`}>Review and improve campaign</Link>
          {item.review_status!=="acknowledged" &&
            <button type="button" disabled={Boolean(acknowledging)}
              onClick={()=>acknowledge(item)} className="ml-3 min-h-11 rounded-xl border px-3 text-sm disabled:opacity-50">
              {acknowledging===item.review_id?"Recording…":"I reviewed this suggestion"}
            </button>}
        </li>)}</ul>)}
    </div>}
  </section>;
}
