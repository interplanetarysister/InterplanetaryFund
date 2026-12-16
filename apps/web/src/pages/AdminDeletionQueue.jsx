import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { authClient } from "@/api/auth";
import { createAdminReviewSession, runAdminReview } from "@/lib/adminReviewSession";
import { plural } from "@/lib/plural.mjs";

// Route is guarded by MemberAccess + SuperAdminAccess. RPC separately verifies
// the server-side super-admin role; this view cannot mark deletion completed.
export default function AdminDeletionQueue(){
  const [rows,setRows]=useState([]);
  const [dependencySnapshot,setDependencySnapshot]=useState({});
  const [dependencyBusy,setDependencyBusy]=useState("");
  const [dependencyIssue,setDependencyIssue]=useState({});
  const [reviewed,setReviewed]=useState({});
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [refresh,setRefresh]=useState(0);
  const [selected,setSelected]=useState("");
  const [reviewNote,setReviewNote]=useState("");
  const [processing,setProcessing]=useState("");
  const [notice,setNotice]=useState("");
  const reviewScope=useRef(null);
  const actionLock=useRef(false);
  useEffect(()=>{
    let alive=true;
    const scope=createAdminReviewSession(()=>{
      if(!alive)return;
      setRows([]);setReviewed({});setDependencySnapshot({});setDependencyIssue({});
      setSelected("");setReviewNote("");setNotice("");setDependencyBusy("");setProcessing("");
      setError("The administrative session changed. Reload to verify access.");setLoading(false);
    });
    reviewScope.current=scope;
    setLoading(true);setError("");setRows([]);setReviewed({});setDependencySnapshot({});setDependencyIssue({});setSelected("");setReviewNote("");setNotice("");setDependencyBusy("");setProcessing("");
    let client;
    try{client=authClient();}
    catch{setError("Unable to initialize the verified administrative session.");setLoading(false);return;}
    const {data:subscription}=client.auth.onAuthStateChange((_event,session)=>{
      if(!alive)return;
      scope.observe(session?.user?.id);
    });
    (async()=>{
      const {data:before,error:beforeError}=await client.auth.getUser();
      if(beforeError||!before?.user?.id)throw Error("Verified administrator required.");
      scope.bind(before.user.id);
      const [queue,approvals]=await Promise.all([
        client.rpc("ifund_super_admin_account_deletion_queue",{p_limit:100}),
        client.rpc("ifund_super_admin_private_document_reviewed_queue",{}),
      ]);
      if(queue.error||!Array.isArray(queue.data)||
         approvals.error||!Array.isArray(approvals.data))
        throw Error("The protected account-deletion review queue is unavailable.");
      const {data:after,error:afterError}=await client.auth.getUser();
      if(!scope.active||afterError||after?.user?.id!==scope.ownerId)
        throw Error("The administrative session changed during review.");
      if(!alive)return;
      const ids=new Set(queue.data.map(item=>item.request_id));
      const status={};
      for(const item of approvals.data){
        if(ids.has(item.request_id)&&typeof item.review_ready==="boolean")
          status[item.request_id]=item.review_ready;
      }
      setReviewed(status);
      setRows(queue.data);
      setLoading(false);
    })().catch(cause=>{
      if(alive&&scope.active){setRows([]);setReviewed({});setDependencySnapshot({});setDependencyIssue({});setError(cause.message||"Queue unavailable.");setLoading(false);}
    });
    return()=>{alive=false;scope.invalidate();subscription?.subscription?.unsubscribe();};
  },[refresh]);

  async function inspectDependencies(row){
    const scope=reviewScope.current;
    if(!scope?.active||!scope.ownerId)return;
    setDependencyBusy(row.request_id);
    setDependencyIssue(current=>({...current,[row.request_id]:""}));
    try {
      const client=authClient();
      const [dependencyResult,financialResult]=await runAdminReview(scope,client,()=>Promise.all([
        client.rpc("ifund_admin_account_erasure_preflight",{p_request_id:row.request_id}),
        client.rpc("ifund_admin_account_financial_evidence",{p_request_id:row.request_id}),
      ]));
      const {data,error:issue}=dependencyResult;
      const {data:financial,error:financeIssue}=financialResult;
      scope.assertActive();
      if(issue||data?.open_request!==true||data?.safe_to_erase!==false||
         financeIssue||financial?.request_id!==row.request_id||financial?.safe_to_erase!==false||
         financial?.zero_activity_verified!==false)
        throw Error(issue?.message||financeIssue?.message||"Verified dependency and financial evidence unavailable.");
      setDependencySnapshot(current=>({...current,[row.request_id]:{...data,financialEvidence:financial}}));
    }catch(cause){
      if(!scope.active)return;
      setDependencySnapshot(current=>{const next={...current};delete next[row.request_id];return next;});
      setDependencyIssue(current=>({...current,[row.request_id]:cause.message||"Dependency review unavailable."}));
    }finally{if(scope.active)setDependencyBusy("");}
  }
  async function act(row,reviewOnly=false){
    const scope=reviewScope.current;
    if(processing||actionLock.current||!scope?.active||!scope.ownerId)return;
    if(!reviewOnly&&!window.confirm("Permanently remove this reviewed account's private campaign document files? This is irreversible and does not complete financial or account deletion."))return;
    // Bind review evidence to the selected request before any asynchronous verification.
    // A changed textarea/selection must never authorize a different request.
    const evidence=reviewOnly&&selected===row.request_id?reviewNote.trim():"";
    if(reviewOnly&&(selected!==row.request_id||evidence.length<30||evidence.length>1000)){
      setError("Select this request and record 30–1,000 characters of review evidence.");
      return;
    }
    actionLock.current=true;
    setProcessing(row.request_id);setError("");setNotice("");
    try{
      const client=authClient();
      await scope.verify(client);
      if(reviewOnly){
        const {data,error:approvalError}=await runAdminReview(scope,client,()=>client.rpc("ifund_super_admin_review_private_document_cleanup",{
          p_request_id:row.request_id,p_review_note:evidence
        }));
        scope.assertActive();
        if(approvalError||data!==true)throw Error("Administrative file-cleanup review was not accepted.");
        setNotice("Review recorded. This does not complete the account deletion.");
        setReviewNote("");
      }else{
        const {data:session,error:sessionError}=await client.auth.getSession();
        if(!scope.active||sessionError||session?.session?.user?.id!==scope.ownerId||!session.session.access_token){
          scope.invalidate();
          throw Error("Administrator session changed.");
        }
        const reply=await fetch("/api/services/admin/private-document-erasure",{
          method:"POST",
          headers:{authorization:"Bearer "+session.session.access_token,"content-type":"application/json"},
          body:JSON.stringify({request_id:row.request_id}),
          signal:AbortSignal.timeout(90000)
        });
        const result=await reply.json().catch(()=>null);
        if(!reply.ok||typeof result?.verified!=="boolean"||
           !Number.isInteger(result.documents_removed)||result.documents_removed<0||
           result.account_deleted!==false||
           (result.verified===false&&result.more_documents!==true))
          throw Error("Private document cleanup is not verified. Review the restricted service and retry.");
        await scope.verify(client);
        scope.assertActive();
        setNotice(result.documents_removed+" private campaign documents removed. "+(result.verified
          ? "Private document cleanup is verified complete."
          : "More private documents remain; repeat the reviewed cleanup.")+
          " Financial and account erasure remain separately pending.");
      }
      setRefresh(value=>value+1);
    }catch(cause){
      if(!scope.active)return;
      setError(cause?.message||"The operation was not completed.");
    }finally{actionLock.current=false;if(scope.active)setProcessing("");}
  }
  return <section className="mx-auto max-w-5xl space-y-6 px-4 py-10">
    <header className="space-y-3">
      <Link to="/admin" className="inline-flex min-h-11 items-center text-sm text-primary underline">Administration</Link>
      <h2 className="flex items-center gap-3 text-3xl font-bold"><ShieldCheck aria-hidden="true" className="h-7 w-7"/> Account deletion requests</h2>
      <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
        Authorized account-erasure queue. Confirm a requester's eligibility, dependent content,
        third-party records, outstanding transactions and applicable retention obligations before
        taking independently audited erasure action. This view cannot delete users or financial records.
      </p>
      <button type="button" disabled={Boolean(processing)} onClick={()=>setRefresh(n=>n+1)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4">
        <RefreshCw aria-hidden="true" className="h-4 w-4"/> Refresh queue
      </button>
    </header>
    {loading&&<p role="status">Checking authorized deletion requests…</p>}
    {error&&<p role="alert" className="rounded-lg border border-destructive p-4 text-sm">{error}</p>}
    {notice&&<p role="status" className="rounded-lg border border-border p-4 text-sm">{notice}</p>}
    {!loading&&!error&&<section aria-label="Pending account-deletion requests" className="space-y-4">
      <p className="text-sm text-muted-foreground">{plural(rows.length, "request")} returned (up to 100 oldest)</p>
      {!rows.length&&<p className="rounded-xl border border-border p-5">No outstanding deletion requests.</p>}
      <div className="space-y-3">{rows.map(row=><article key={row.request_id} className="space-y-2 rounded-xl border border-border bg-card p-5">
        <h3 className="break-all text-sm font-semibold">Reference: {row.request_id}</h3>
        <p className="break-all text-xs">User reference: {row.requested_user_id||"Account identity already removed"}</p>
        <p className="text-sm">Current status: <strong>{row.request_status}</strong></p>
        <p className="text-xs text-muted-foreground">Private-file cleanup authorization: {reviewed[row.request_id]===true?"Reviewed and authorized":"Not yet reviewed for document erasure"}</p>
        <p className="text-xs text-muted-foreground">Submitted: {row.submitted_at?new Date(row.submitted_at).toLocaleString():"Unknown"}</p>
        <p className="text-xs text-muted-foreground">Updated: {row.updated_at?new Date(row.updated_at).toLocaleString():"Unknown"}</p>
        <button type="button" disabled={dependencyBusy===row.request_id} onClick={()=>inspectDependencies(row)} className="min-h-11 rounded-xl border border-border px-4 text-sm disabled:opacity-50">
          {dependencyBusy===row.request_id?"Inspecting…":"Review dependent data"}
        </button>
        {dependencyIssue[row.request_id]&&<p role="alert" className="text-sm text-destructive">{dependencyIssue[row.request_id]}</p>}
        {dependencySnapshot[row.request_id]&&<section aria-label="Partial account erasure dependency review" className="space-y-2 rounded-lg border border-border p-4 text-sm">
          <p className="font-semibold">Read-only dependency snapshot (not clearance to erase)</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Campaigns: {dependencySnapshot[row.request_id].campaigns}</li>
            <li>Connected providers: {dependencySnapshot[row.request_id].connections}</li>
            <li>Notifications: {dependencySnapshot[row.request_id].notifications}</li>
            <li>Supabase Storage objects: {dependencySnapshot[row.request_id].storage_objects}</li>
          </ul>
          <p className="font-semibold">Read-only financial trace: {dependencySnapshot[row.request_id].financialEvidence?.source_rows_found??"Unknown"} overlapping source records</p>
          <p>Potential financial history: {dependencySnapshot[row.request_id].financialEvidence?.possible_financial_history?"Evidence found":"Not ruled out — full review required"}</p>
          <p className="text-muted-foreground">The ledger traces include donations, payment intents, subscriptions, withdrawals and migrated financial sources. Zero matches never proves there was no financial activity. External providers, legacy identities, disputes and statutory retention require independent verification.</p>
          <p className="text-muted-foreground">Financial records, other schemas, R2 and external providers require independent review; this snapshot never authorizes erasure.</p>
        </section>}
        {["requested","reviewing"].includes(row.request_status)&&reviewed[row.request_id]!==true&&<div className="rounded-xl border border-border p-3 space-y-2">
          <label className="block text-sm font-semibold" htmlFor={"review-"+row.request_id}>Private-document cleanup review evidence</label>
          <textarea id={"review-"+row.request_id} disabled={Boolean(processing)} value={selected===row.request_id?reviewNote:""}
            onFocus={()=>{if(selected!==row.request_id){setSelected(row.request_id);setReviewNote("");}}}
            onChange={event=>{setSelected(row.request_id);setReviewNote(event.target.value);}}
            maxLength={1000} rows={3} className="w-full rounded-lg border border-border bg-background p-3 text-sm"
            placeholder="Record the completed authorization, retention and financial dependency checks; this only approves document-file cleanup." />
          <button type="button" disabled={Boolean(processing)||selected!==row.request_id||reviewNote.trim().length<30}
            onClick={()=>act(row,true)} className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">
            Record reviewed file-cleanup authorization
          </button>
        </div>}
        {row.request_status==="reviewing"&&reviewed[row.request_id]===true&&<button type="button" disabled={Boolean(processing)}
          onClick={()=>act(row,false)}
          className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold">
          Remove reviewed account's private campaign documents
        </button>}

      </article>)}</div>
    </section>}
    <p className="border-t border-border pt-5 text-xs text-muted-foreground">
      Do not label an account deletion completed until eligibility, erasure, legally required retention,
      notifications and evidence have been independently verified. Private-file cleanup is a separate irreversible action; this screen never completes identity or financial-record deletion.
    </p>
  </section>;
}
