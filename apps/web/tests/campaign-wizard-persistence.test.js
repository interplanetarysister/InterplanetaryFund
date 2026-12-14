import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {emptyWizard,restoreWizard,rememberWizard,forgetWizard,importGuestWizard,withStoryVersion} from "../src/lib/campaignWizard.js";
import {campaignSetupPayload,loadCampaignSetup,saveCampaignSetup} from "../src/api/campaignSetup.js";
import {buildCampaignPayload,TITLE_MAX} from "../src/lib/campaignLifecycle.js";
const owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",campaign="33333333-3333-4333-8333-333333333333";

test("wizard scope permanently blocks a setup write after the final version read",async()=>{
 const h=clientFixture();let active=true;
 const original=h.client.from.bind(h.client);
 h.client.from=table=>{const query=original(table);if(table==='ifund_campaign_creation_state'){
  const read=query.maybeSingle.bind(query);query.maybeSingle=async()=>{const result=await read();active=false;return result;};
 }return query;};
 await assert.rejects(saveCampaignSetup(h.client,campaign,emptyWizard(),2,{ownerId:owner,assertActive(){if(!active)throw Error('Account changed');}}),/Account changed/);
 assert.equal(h.getState(),null);
});
function storage(){const rows=new Map();return {rows,getItem:key=>rows.get(key)||null,setItem:(key,value)=>rows.set(key,value),removeItem:key=>rows.delete(key)};}
function clientFixture(){
  let user={id:owner,email_confirmed_at:"2026-11-15",is_anonymous:false},state=null;
  const calls=[];
  const client={auth:{getUser:async()=>({data:{user},error:null})},from(table){
    const q={table,filters:[],op:"read",payload:null};
    const query={select(){return query;},eq(key,value){q.filters.push([key,value]);return query;},insert(payload){q.op="insert";q.payload=payload;return query;},update(payload){q.op="update";q.payload=payload;return query;},async maybeSingle(){
      calls.push(q);
      if(table==="ifund_profiles")return {data:{account_status:"active",account_deletion_pending:false}};
      if(table==="ifund_campaigns")return {data:user.id===owner?{id:campaign,owner_id:owner,status:"draft"}:null};
      assert.equal(table,"ifund_campaign_creation_state");
      if(q.op==="insert"){if(state)return {error:{message:"conflict"}};state={...q.payload,updated_at:"2026-11-15T00:00:00Z"};}
      if(q.op==="update"){
        if(q.filters.some(([key,value])=>state?.[key]!==value))return {data:null};
        state={...state,...q.payload};
      }
      const result=state&&(q.op!=="read"||q.filters.every(([key,value])=>state[key]===value))?structuredClone(state):null;
      return {data:result,error:null};
    }};return query;
  }};
  return {client,calls,setUser:value=>{user=value;},getState:()=>state,setState:value=>{state=value;}};
}
test("each wizard stage and private context survives reload without crossing account or campaign scope",()=>{
  const s=storage();let wizard=emptyWizard();
  for(let stage=0;stage<3;stage++){
    wizard={...wizard,draft_step:stage,location:"Private organizer note",ai_profile:{tone:"Warm and practical",never_change:"Preserve exact budget",writing_brief:{details:"Pantry needs refrigeration",beneficiary:"Local pantry",need:"Fridge",writingPath:"write"}}};
    assert.equal(rememberWizard(s,owner,campaign,wizard),true);
    assert.equal(restoreWizard(s,owner,campaign).draft_step,stage);
    assert.equal(restoreWizard(s,owner,campaign).ai_profile.never_change,"Preserve exact budget");
  }
  assert.equal(restoreWizard(s,other,campaign).location,"");
  assert.equal(restoreWizard(s,owner,null).location,"");
  assert.equal(restoreWizard(s,null,campaign).location,"");
  assert.equal(forgetWizard(s,other,campaign),true);
  assert.equal(restoreWizard(s,owner,campaign).draft_step,2);
});
test("guest wizard context transfers only after explicit import and never overwrites an owner draft",()=>{
  const s=storage(),wizard={...emptyWizard(),draft_step:2,location:"Guest's private place"};
  rememberWizard(s,null,null,wizard);
  assert.equal(restoreWizard(s,owner).location,"");
  assert.equal(importGuestWizard(s,owner),true);
  assert.equal(restoreWizard(s,owner).location,wizard.location);
  assert.equal(restoreWizard(s,null).location,"");
  rememberWizard(s,null,null,{...wizard,location:"Other guest"});
  assert.equal(importGuestWizard(s,owner),false);
  assert.equal(restoreWizard(s,owner).location,wizard.location);
  assert.equal(restoreWizard(s,null).location,"Other guest");
});
test("corrupt setup and storage failures do not falsely acknowledge saved progress",()=>{
  const s=storage();rememberWizard(s,owner,null,emptyWizard());
  const key=[...s.rows.keys()][0];s.rows.set(key,"broken private bytes");
  assert.equal(rememberWizard(s,owner,null,{...emptyWizard(),draft_step:3}),false);
  assert.equal(s.rows.get(key),"broken private bytes");
  assert.equal(rememberWizard({getItem(){throw Error("private storage blocked");}},owner,null,emptyWizard()),false);
});
test("setup save and reload preserve progress, deadline, instructions and writing brief in existing relation",async()=>{
  const h=clientFixture(),snapshot={...emptyWizard(),end_date:"2026-12-30",location:"Private note",ai_profile:{tone:"Clear",never_change:"Do not invent donors"},writing_brief:{writingPath:"write",details:"Budget details",need:"Fridge",beneficiary:"Pantry"}};
  const written=await saveCampaignSetup(h.client,campaign,snapshot,2);
  assert.equal(written.draft_step,2);
  assert.equal(written.ai_profile.writing_brief.details,"Budget details");
  assert.equal((await loadCampaignSetup(h.client,campaign)).end_date,"2026-12-30");
  await saveCampaignSetup(h.client,campaign,snapshot,3);
  assert.equal((await loadCampaignSetup(h.client,campaign)).draft_step,2);
  assert.ok(h.calls.some(q=>q.op==="update"&&q.filters.some(([key])=>key==="updated_at")),"progress updates compare the version read before saving");
});
test("other owners and anonymous or unconfirmed identities cannot load or save private setup",async()=>{
  const h=clientFixture();
  for(const user of [{id:other,email_confirmed_at:"yes",is_anonymous:false},{id:owner,email_confirmed_at:null,is_anonymous:false},{id:owner,email_confirmed_at:"yes",is_anonymous:true}]){
    h.setUser(user);
    await assert.rejects(loadCampaignSetup(h.client,campaign),/account|confirmed/);
    await assert.rejects(saveCampaignSetup(h.client,campaign,emptyWizard(),3),/account|confirmed/);
  }
  assert.equal(h.getState(),null);
});
test("a read reply from another owner and an account switch during load are rejected",async()=>{
  const h=clientFixture();h.setState({campaign_id:campaign,owner_id:owner,draft_step:2});
  let checks=0;h.client.auth.getUser=async()=>({data:{user:{id:++checks>=3?other:owner,email_confirmed_at:"yes",is_anonymous:false}}});
  await assert.rejects(loadCampaignSetup(h.client,campaign),/account changed/);
});
test("story versions are bounded snapshots and preserve raw user text",()=>{
  let wizard=emptyWizard();
  wizard=withStoryVersion(wizard,"Hello ",()=>"2026-11-15");
  wizard=withStoryVersion(wizard,"Hello ");
  assert.equal(wizard.story_versions.length,1);assert.equal(wizard.story_versions[0].text,"Hello ");
  for(let n=0;n<25;n++)wizard=withStoryVersion(wizard,"Long prior story "+n+"x".repeat(14000));
  assert.ok(wizard.story_versions.length<=20);
  assert.ok(new TextEncoder().encode(JSON.stringify(wizard.story_versions)).length<=180000);
  assert.throws(()=>campaignSetupPayload({end_date:"2026-02-30"}),/valid campaign end date/);
});
const source=readFileSync(new URL("../src/pages/CreateCampaign.jsx",import.meta.url),"utf8");
function stepController({saved=true,blocked=false,form={title:"Owned campaign"},draftDetails=""}={}){
  let wizard={...emptyWizard(),draft_step:1};const notices=[],savedTargets=[],savedCalls=[];
  const names={disabled:blocked,saveLock:{current:false},step:1,form,ownerId:owner,draftId:campaign,
    draftDetails,TITLE_MAX,
    setForm:update=>{names.form=typeof update==="function"?update(names.form):update;},
    wizardSaveStep:{current:null},alive:{current:true},save:async(status,formArg)=>{savedTargets.push(names.wizardSaveStep.current);savedCalls.push({status,form:formArg});return saved;},
    setWizard:update=>{wizard=typeof update==="function"?update(wizard):update;},wizardSnapshot:next=>({...wizard,draft_step:next}),
    sessionStorage:storage(),rememberWizard,setWizardError:message=>notices.push(message),setProgressNotice:message=>notices.push(message)};
  const start=source.indexOf("  async function advanceWizard(next){"),end=source.indexOf("\n  useEffect(()=>{",start);
  const advance=new Function(...Object.keys(names),source.slice(start,end)+";return advanceWizard;")(...Object.values(names));
  return {advance,getWizard:()=>wizard,notices,savedTargets,savedCalls,names};
}
test("actual wizard controller advances only after the campaign and setup save is confirmed",async()=>{
  const good=stepController();await good.advance(2);assert.equal(good.getWizard().draft_step,2);assert.deepEqual(good.savedTargets,[2]);
  const failed=stepController({saved:false});await failed.advance(2);assert.equal(failed.getWizard().draft_step,1);
  const blocked=stepController({blocked:true});await blocked.advance(2);assert.deepEqual(blocked.savedTargets,[]);
  const invalid=stepController();for(const step of [-1,1.5,3])await invalid.advance(step);
  assert.deepEqual(invalid.savedTargets,[],"out-of-range or fractional wizard steps are ignored");
  assert.equal(invalid.getWizard().draft_step,1);
});
test("Continue without a title derives a provisional title from the user's own words and saves the draft",async()=>{
  const controller=stepController({form:{title:""},draftDetails:"Help the pantry buy a fridge. It broke last week."});
  await controller.advance(2);
  assert.equal(controller.getWizard().draft_step,2);
  assert.equal(controller.savedCalls.length,1);
  assert.equal(controller.savedCalls[0].status,"draft");
  assert.equal(controller.savedCalls[0].form.title,"Help the pantry buy a fridge");
  assert.equal(controller.names.form.title,"Help the pantry buy a fridge");
});
test("Continue without a title or details saves nothing to the account",async()=>{
  const controller=stepController({form:{title:""},draftDetails:""});
  await controller.advance(2);
  assert.equal(controller.getWizard().draft_step,2);
  assert.deepEqual(controller.savedCalls,[]);
});
test("a failed Continue save keeps the wizard on the current step",async()=>{
  const controller=stepController({saved:false,form:{title:""},draftDetails:"Help the pantry buy a fridge."});
  await controller.advance(2);
  assert.equal(controller.getWizard().draft_step,1);
  assert.equal(controller.savedCalls[0].form.title,"Help the pantry buy a fridge");
});
test("Continue always saves as a draft, never as published",async()=>{
  const titled=stepController();await titled.advance(2);
  assert.equal(titled.savedCalls[0].status,"draft");
  const derived=stepController({form:{title:""},draftDetails:"Keep the garden watered."});
  await derived.advance(2);
  assert.equal(derived.savedCalls[0].status,"draft");
});
test("campaign save accepts a step-transition form override",()=>{
  const saveBody=source.slice(source.indexOf("  async function save(status"),source.indexOf("  const stepIcons"));
  assert.match(saveBody,/async function save\(status, formOverride, \{ autosave = false \} = \{\}\)/);
  assert.match(saveBody,/const activeForm = \{\.\.\.\(formOverride \?\? form\), support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue\};/);
  assert.match(saveBody,/saveOwnerCampaign\(client, activeForm, \{ id: campaignId\.current, status:"draft"/);
});
test("a draft saved on Continue keeps the selected cover image for reload",()=>{
  const cover="https://interplanetaryfund.com/api/media/campaign/file/33333333-3333-4333-8333-333333333333.jpg";
  const payload=buildCampaignPayload({title:"Owned campaign",category:"community",cover_image_url:cover},"draft");
  assert.equal(payload.cover_image_url,cover);
  assert.equal(payload.status,"draft");
  const ownerSource=readFileSync(new URL("../src/api/ownerCampaigns.js",import.meta.url),"utf8");
  assert.match(ownerSource,/cover_image_url/);
});
test("actual writing preference changes immediately invalidate in-flight proposals",()=>{
  let invalidated=false,wizard=emptyWizard();
  const start=source.indexOf("  function changeWritingPreference(field,value){"),end=source.indexOf("\n  async function advanceWizard",start);
  const change=new Function("invalidateWriting","setSaved","setProgressNotice","setWizard",source.slice(start,end)+";return changeWritingPreference;")(
    clear=>{assert.equal(clear,true);invalidated=true;},()=>{},()=>{},update=>{wizard=update(wizard);});
  change("never_change","Keep original figures");
  assert.equal(invalidated,true);assert.equal(wizard.ai_profile.never_change,"Keep original figures");
});


test("private draft save is available on every creator step including final review and persists the full form plus setup snapshot",()=>{
  const footer=source.slice(source.indexOf("<footer className="),source.indexOf("</footer>"));
  assert.match(footer,/\{step<2&&<button type="button" className=\{btn\} disabled=\{disabled\} onClick=\{\(\)=>save\("draft"\)\}>Save draft<\/button>\}/);
  // Final review (step 2) keeps its own private Save draft next to Publish, so
  // advanced-settings edits made there can be saved without publishing.
  assert.match(footer,/\{step===2&&<button type="button" className=\{btn\} disabled=\{disabled\} onClick=\{\(\)=>save\("draft"\)\}>Save draft<\/button>\}/);
  const saveBody=source.slice(source.indexOf("  async function save("),source.indexOf("  const stepIcons"));
  assert.match(saveBody,/saveOwnerCampaign\(client, activeForm, \{ id: campaignId\.current, status:"draft"/);
  assert.match(saveBody,/const activeForm = \{\.\.\.\(formOverride \?\? form\), support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue\};/);
  assert.match(saveBody,/saveCampaignSetup\(client,data\.id,setupToSave,setupToSave\.draft_step,scope\)/);
  assert.match(saveBody,/const setupToSave=wizardSnapshot\(wizardSaveStep\.current\?\?step\)/);
});
;

test("campaign draft setup preserves the selected illustration style and exact caption",()=>{
  const payload=campaignSetupPayload({...emptyWizard(),ai_profile:{image_style:"cyberpunk",image_caption:"Help our neighborhood garden"}});
  assert.equal(payload.ai_profile.image_style,"cyberpunk");
  assert.equal(payload.ai_profile.image_caption,"Help our neighborhood garden");
  const bounded=campaignSetupPayload({...emptyWizard(),ai_profile:{image_style:"unknown",image_caption:"x".repeat(140)}});
  assert.equal(bounded.ai_profile.image_style,"interstellar");
  assert.equal(bounded.ai_profile.image_caption.length,100);
});

test("editor keeps the chosen look, support and parameters across reloads and imports", () => {
  const editor = readFileSync(new URL("../src/pages/CreateCampaign.jsx", import.meta.url), "utf8");
  // An unsaved draft's look seeds from the wizard brief first, not just the URL/category.
  assert.match(editor, /validateTemplateStyle\(wizard\.ai_profile\?\.writing_brief\?\.template_style\)/);
  // A guest import restores the three choices from the transferred brief,
  // before the wizard autosave can overwrite them with empty editor state.
  assert.match(editor, /const transferredBrief=transferredWizard\?\.ai_profile\?\.writing_brief\|\|\{\};/);
  assert.match(editor, /setSupportTypes\(normalizeSupportTypes\(transferredBrief\.support_types \?\? transferredBrief\.support_type\)\)/);
  assert.match(editor, /setTemplateParamsValue\(validateTemplateParams\(transferredBrief\.template_params\)\)/);
  // The browser autosave carries the live choices and re-runs when they change.
  assert.match(editor, /rememberBrowserCampaign\(sessionStorage, ownerId, \{ \.\.\.form, support_types: supportTypes, template_style: previewStyle, template_params: templateParamsValue \}/);
  assert.match(editor, /supportTypes, templateParamsValue, previewStyle\]\);/);
});
