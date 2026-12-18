import React,{useEffect,useRef,useState,useId} from "react";
import {authClient} from "@/api/auth";
import {listOwnerCampaigns} from "@/api/ownerCampaigns";
import {loadNexusCampaignReceipts,loadNexusTrackedGrants} from "@/api/nexusCampaignReceipts";
import {ACTION_LABELS,GRANT_STATES,prepareCampaignAction} from "@/lib/nexusCampaignActions.mjs";
import {readPendingCampaignRequest,reservePendingCampaignRequest,campaignRequestFingerprint,clearPendingCampaignRequest} from "@/lib/nexusPendingCampaignRequest.mjs";
import AgentActionReceiptCard from "./AgentActionReceiptCard";

const control="w-full min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground";
const empty={};
// This optional structured input uses the same Nexus question endpoint and
// existing chat feed, not a separate agent or a direct mutation route.
export default function NexusCampaignActionPanel({ownerId,campaignId=null,disabled=false,onRun}) {
 const uid=useId(),owner=useRef(ownerId);owner.current=ownerId;
 const [open,setOpen]=useState(false),[tool,setTool]=useState("campaign_create");
 const [campaigns,setCampaigns]=useState([]),[selected,setSelected]=useState("");
 const [grants,setGrants]=useState([]),[grantId,setGrantId]=useState("");
 const [fields,setFields]=useState(empty),[receipts,setReceipts]=useState([]);
 const [loading,setLoading]=useState(false),[grantLoading,setGrantLoading]=useState(false);
 const [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[receiptIssue,setReceiptIssue]=useState("");
 const [recovered,setRecovered]=useState(null),[campaignIssue,setCampaignIssue]=useState("");
 const [receiptLoading,setReceiptLoading]=useState(false),[refresh,setRefresh]=useState(0);
 const pending=useRef(null),running=useRef(false);
 function restorePending(){
  try{pending.current=readPendingCampaignRequest(window.sessionStorage,ownerId);return true;}
  catch{setIssue("Your earlier request reference could not be read. Private writes are paused until browser session storage is available.");return false;}
 }
 function clearPending(requestOwner,requestId){
  clearPendingCampaignRequest(window.sessionStorage,requestOwner,requestId);pending.current=readPendingCampaignRequest(window.sessionStorage,requestOwner);
 }
 useEffect(()=>{
  owner.current=ownerId;
  setOpen(false);setTool("campaign_create");setCampaigns([]);setSelected("");setGrants([]);setGrantId("");setFields(empty);
  setReceipts([]);setRecovered(null);setIssue("");setReceiptIssue("");setCampaignIssue("");setBusy(false);pending.current=null;running.current=false;
  return()=>{owner.current=null;};
 },[ownerId]);
 useEffect(()=>{
  if(!open||!ownerId)return;
  restorePending();
  let retired=false;setLoading(true);setCampaignIssue("");
  listOwnerCampaigns(authClient()).then(rows=>{
   if(retired||owner.current!==ownerId)return;
   if(rows.some(row=>row.owner_id!==ownerId))throw Error("Campaign ownership could not be verified.");
   setCampaigns(rows);
   setSelected(current=>rows.some(row=>row.id===current)?current:rows.some(row=>row.id===campaignId)?campaignId:"");
  }).catch(()=>{if(!retired){setCampaigns([]);setSelected("");setCampaignIssue("Could not load your campaigns. You can still create a private draft.");}})
  .finally(()=>{if(!retired)setLoading(false);});
  return()=>{retired=true;};
 },[open,ownerId,campaignId,refresh]);
 useEffect(()=>{
  setGrants([]);setGrantId("");setGrantLoading(false);if(!open||tool!=="campaign_update_grant"||!selected||!ownerId)return;
  let retired=false;setGrantLoading(true);
  loadNexusTrackedGrants(authClient(),{ownerId,campaignId:selected}).then(rows=>{if(!retired&&owner.current===ownerId)setGrants(rows);})
   .catch(()=>{if(!retired)setIssue("Could not load verified grant records. Reload before updating a grant.");})
   .finally(()=>{if(!retired)setGrantLoading(false);});
  return()=>{retired=true;};
 },[open,tool,selected,ownerId,refresh]);
 useEffect(()=>{
  if(!open||!ownerId)return;let retired=false;setReceiptLoading(true);setReceiptIssue("");
  loadNexusCampaignReceipts(authClient(),{ownerId}).then(rows=>{if(!retired&&owner.current===ownerId)setReceipts(rows);})
   .catch(()=>{if(!retired){setReceipts([]);setReceiptIssue("Saved receipts could not be loaded. Try refreshing before repeating an action.");}})
   .finally(()=>{if(!retired)setReceiptLoading(false);});
  return()=>{retired=true;};
 },[open,ownerId,refresh]);
 function changeTool(value){setTool(value);setFields(empty);setIssue("");setGrantId("");}
 function field(key,label,max,required=false,type="text") {
  const id=uid+"-"+key,props={id,className:control,value:fields[key]??"",maxLength:max,required,disabled:busy||disabled,onChange:e=>setFields(old=>({...old,[key]:e.target.value}))};
  return <label htmlFor={id} className="block min-w-0 text-sm font-medium">{label}{type==="textarea"?<textarea {...props} rows={3}/>:<input {...props} type={type} inputMode={key==="amount"||key==="goal"?"decimal":undefined}/>}</label>;
 }
 async function run(event) {
  event.preventDefault();if(running.current||disabled||!ownerId)return;
  setIssue("");
  let prepared;
  try{prepared=prepareCampaignAction(tool,fields,selected,grants.find(g=>g.id===grantId));}
  catch(cause){setIssue(cause.message);return;}
  // Acquire the local in-flight guard before any asynchronous hash or read.
  // An ambiguous write survives reload and route remount in this tab.
  const requestOwner=ownerId;
  running.current=true;setBusy(true);
  try{
   let requestId,hadPrevious=false;
   if(tool==="campaign_list_grants"){
    requestId=crypto.randomUUID();
   }else{
    if(!restorePending())return;
    const fingerprint=await campaignRequestFingerprint(prepared);
    if(owner.current!==requestOwner)return;
    hadPrevious=Boolean(readPendingCampaignRequest(window.sessionStorage,requestOwner));
    pending.current=reservePendingCampaignRequest(window.sessionStorage,requestOwner,prepared,fingerprint);
    requestId=pending.current.id;
   }
   if(tool!=="campaign_list_grants"){
    const found=await loadNexusCampaignReceipts(authClient(),{ownerId,requestId});
    if(found.length){
     if(found[0].tool!==tool||(prepared.campaignId&&found[0].campaign_id!==prepared.campaignId))throw Error("Saved receipt does not match this request.");
     if(owner.current!==requestOwner)return;
     clearPending(requestOwner,requestId);setRecovered(found[0]);setFields(empty);setIssue("The earlier action was saved. Its verified receipt is below.");setRefresh(x=>x+1);return;
    }
   }
   if(owner.current!==requestOwner)return;
   const result=await onRun({...prepared,requestId});
   if(owner.current!==requestOwner)return;
   if(result?.mcp?.tool===tool&&(result.mcp.status==="receipt_verified"||result.mcp.status==="read_verified")){
    if(tool!=="campaign_list_grants")clearPending(requestOwner,requestId);setFields(empty);setRefresh(x=>x+1);
   }else if(result?.mcp?.status==="not_authorized"){
    if(tool!=="campaign_list_grants"&&!hadPrevious)clearPending(requestOwner,requestId);setIssue(hadPrevious?"This retry is not authorized. Your earlier request remains unconfirmed; check its saved receipt.":"This action is not available to your current account or deployment.");
   }else{
    setIssue(tool==="campaign_list_grants"?"The read could not be confirmed. Try again.":"Completion is unconfirmed. Check your saved receipts before trying again; this request reference will be reused in this tab.");
   }
  }catch(cause){if(owner.current===requestOwner)setIssue(cause?.message==="An earlier request is unconfirmed. Check its receipt before submitting a different action."?cause.message:"Completion could not be confirmed. Refresh your saved receipts before retrying.");}
  finally{if(owner.current===requestOwner){running.current=false;setBusy(false);}}
 }
 async function checkPrevious(){
  if(running.current||!ownerId||!restorePending()||!pending.current)return;
  const previous=pending.current,requestOwner=ownerId;running.current=true;setBusy(true);
  try{
   const found=await loadNexusCampaignReceipts(authClient(),{ownerId,requestId:previous.id});
   if(owner.current!==requestOwner)return;
   if(found.length&&found[0].tool===previous.tool&&(!previous.campaignId||found[0].campaign_id===previous.campaignId)){
    clearPending(requestOwner,previous.id);setRecovered(found[0]);setIssue("The earlier action was saved. Its verified receipt is below.");setRefresh(x=>x+1);
   }else setIssue("No matching saved receipt was returned. Restore the prior action fields to retry the same reference, or check your campaign workspace.");
  }catch{if(owner.current===requestOwner)setIssue("Could not verify the earlier receipt. Your prior request reference is retained.");}
  finally{if(owner.current===requestOwner){running.current=false;setBusy(false);}}
 }
 if(!ownerId)return null;
 return <details className="max-h-[45dvh] shrink-0 overflow-y-auto rounded-xl border border-border bg-card p-3 text-card-foreground" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary className="min-h-11 cursor-pointer py-2 font-semibold">Campaign actions and saved receipts</summary>
  {open&&<div className="space-y-3">
    <p className="text-sm text-muted-foreground">Choose an action for NEXUS. These requests only manage private IFund records; they never process a payment, submit a grant or publish a campaign.</p>
    {campaignIssue&&<p role="status" className="text-sm break-words">{campaignIssue}</p>}
    <form onSubmit={run} className="space-y-3">
     <label className="block text-sm font-medium" htmlFor={uid+"-action"}>Action<select id={uid+"-action"} className={control} value={tool} disabled={busy||disabled} onChange={e=>changeTool(e.target.value)}>{Object.entries(ACTION_LABELS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
     {tool!=="campaign_create"&&<label className="block text-sm font-medium" htmlFor={uid+"-campaign"}>Your campaign<select id={uid+"-campaign"} className={control} value={selected} required disabled={busy||disabled||loading} onChange={e=>{setSelected(e.target.value);setIssue("");}}><option value="">{loading?"Loading your campaigns…":"Choose a campaign"}</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title} · {c.status}</option>)}</select></label>}
     {tool==="campaign_create"&&<>{field("name","Campaign title",100,true)}{field("description","Description",700,true,"textarea")}{field("goal","Funding goal (USD)",14,true)}{field("audience","Who it helps (optional)",300)}{field("location","Private location notes (optional)",200)}{field("impact","Intended impact (optional)",400,false,"textarea")}</>}
     {tool==="campaign_add_grant"&&<>{field("name","Grant name",100,true)}{field("funder","Funder",100,true)}{field("deadline","Deadline (optional)",10,false,"date")}{field("notes","Private notes (optional)",500,false,"textarea")}</>}
     {tool==="campaign_update_grant"&&<><label className="block text-sm font-medium" htmlFor={uid+"-grant"}>Tracked grant<select id={uid+"-grant"} className={control} value={grantId} required disabled={busy||disabled||grantLoading} onChange={e=>{setGrantId(e.target.value);setFields({status:grants.find(g=>g.id===e.target.value)?.status||""});}}><option value="">{grantLoading?"Loading grants…":"Choose a tracked grant"}</option>{grants.map(g=><option key={g.id} value={g.id}>{g.name} — {g.funder} ({g.status})</option>)}</select></label>
     <label className="block text-sm font-medium">New status<select className={control} value={fields.status||""} required disabled={busy||disabled} onChange={e=>setFields(f=>({...f,status:e.target.value}))}><option value="">Choose status</option>{GRANT_STATES.map(s=><option key={s}>{s}</option>)}</select></label>
     {field("notes","Replace private notes (optional; untouched unless edited)",500,false,"textarea")}</>}
     {tool==="campaign_record_funding"&&<>{field("amount","Reported amount (USD)",14,true)}{field("source","Funding source",200,true)}{field("source_reference","Your reference (no credentials)",200,true)}<p className="text-sm">This is an owner-reported record, not a verified donation or a balance adjustment.</p></>}
     {issue&&<p role="status" className="text-sm break-words">{issue}</p>}
     <button className="min-h-11 rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50" type="submit" disabled={busy||disabled||(tool!=="campaign_create"&&!selected)}>{busy?"Checking request…":"Ask NEXUS to "+ACTION_LABELS[tool].toLowerCase()}</button>
    </form>
    {pending.current&&<div className="space-y-2 rounded-lg border border-border p-2"><p className="text-sm">An earlier {ACTION_LABELS[pending.current.tool]?.toLowerCase()} request is unconfirmed. Check its receipt, or re-enter the exact original fields in this tab to retry.</p><button type="button" disabled={busy} className="min-h-11 rounded-lg border border-border px-3 text-sm" onClick={checkPrevious}>Check previous request</button></div>}
    {recovered&&<section aria-label="Recovered action receipt"><AgentActionReceiptCard mcp={recovered}/></section>}
    <section className="space-y-2 border-t border-border pt-3" aria-label="Saved campaign action receipts">
     <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Recent saved receipts</h3><button type="button" className="min-h-11 rounded-lg border border-border px-3 text-sm" disabled={receiptLoading||busy} onClick={()=>setRefresh(x=>x+1)}>Refresh</button></div>
     {receiptLoading?<p role="status" className="text-sm">Checking saved receipts…</p>:receiptIssue?<p role="status" className="text-sm">{receiptIssue}</p>:!receipts.length?<p className="text-sm text-muted-foreground">No saved campaign action receipts returned.</p>:receipts.filter(r=>r.request_id!==recovered?.request_id).map(r=><div key={r.request_id}><AgentActionReceiptCard mcp={r}/><time dateTime={r.recorded_at} className="text-xs text-muted-foreground">{new Date(r.recorded_at).toLocaleString()}</time></div>)}
    </section>
  </div>}
 </details>;
}
