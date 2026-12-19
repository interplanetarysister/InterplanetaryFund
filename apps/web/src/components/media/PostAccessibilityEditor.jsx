import {useEffect,useId,useRef,useState} from 'react';
import {authClient} from '@/api/auth';
import {listMyMedia} from '@/api/memberMedia';
import {createOwnerSessionGuard} from '@/lib/ownerSessionGuard';
import {accessibilityIds,validateShortAccessibility,installCaptionTrack} from '@/lib/shortsAccessibility';
import {parseCaptionDraft,formatCaptionDraft,matchOwnedVideo,readLocalCaptionFile} from '@/lib/postCaptionDraft';
import {resolvePublicMediaUrl} from '@/lib/videoLinks';

export default function PostAccessibilityEditor({post,user,onSaved}){
 const origin=typeof window==='undefined'?'https://interplanetaryfund.com':window.location.origin;
 const src=resolvePublicMediaUrl(post.media_url,origin);
 const ids=accessibilityIds({kind:'Community',id:'post-'+post.id,video:{type:'direct',src}},origin);
 if(!ids||!user?.id||(post.profile_id&&post.profile_id!==user.id))return null;
 return <Editor key={user.id+':'+ids.p_post+':'+ids.p_media} user={user} ids={ids} src={src} onSaved={onSaved}/>;
}
function Editor({user,ids,src,onSaved}){
 const uid=useId(),scope=useRef(null),busyRef=useRef(false),videoRef=useRef(null),previewTrack=useRef(null),installed=useRef(null),importRevision=useRef(0);
 const [phase,setPhase]=useState('closed'),[owned,setOwned]=useState(null),[message,setMessage]=useState('');
 const [description,setDescription]=useState(''),[text,setText]=useState('WEBVTT\n\n'),[language,setLanguage]=useState('en');
 const [duration,setDuration]=useState(null),[preview,setPreview]=useState(false),[consent,setConsent]=useState(false);
 const [reviewed,setReviewed]=useState(false);
 useEffect(()=>{installed.current?.dispose();installed.current=null;setReviewed(false);setConsent(false);},[text,description,language,duration,preview]);
 useEffect(()=>()=>{installed.current?.dispose();},[]);
 function previewCaptions(){
  try{
   const draft=parseCaptionDraft({text,description,language,duration}),video=videoRef.current;
   installed.current?.dispose();installed.current=null;
   const old=previewTrack.current?.video===video?previewTrack.current.track:null;
   installed.current=installCaptionTrack(video,draft,globalThis.VTTCue,old);
   previewTrack.current={video,track:installed.current.track};installed.current.track.mode="showing";
   setReviewed(true);setConsent(false);setMessage("Draft captions loaded for local review. Play the video to check synchronization.");
  }catch(e){setReviewed(false);setConsent(false);setMessage(e.message||"Caption preview unavailable.");}
 }
 function guardUsable(guard){try{if(scope.current!==guard)return false;guard.assertActive();return true;}catch{return false;}}
 useEffect(()=>{
  try {scope.current=createOwnerSessionGuard(authClient().auth,user.id,()=>{setOwned(null);setConsent(false);setPhase('blocked');setMessage('Your account changed. Reload before editing.');});}
  catch {setPhase('blocked');}
  return ()=>{importRevision.current++;scope.current?.dispose();scope.current=null;};
 },[user.id]);
 const field='w-full min-w-0 max-w-full rounded-lg border border-border bg-background px-3 py-2 text-sm';
 const button='min-h-11 max-w-full whitespace-normal break-words rounded-lg border border-border px-4 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';
 async function rpc(name,args){
  const {data,error}=await authClient().rpc(name,args).abortSignal(AbortSignal.timeout(15000));
  if(error)throw Error('Caption service is unavailable or the action was not authorized.');
  return data;
 }
 async function open(){
  if(busyRef.current)return;
  busyRef.current=true;setPhase('checking');setMessage('');
  const guard=scope.current;
  try{
   const result=await guard.run(async()=>{
    const item=matchOwnedVideo(await listMyMedia(authClient()),ids,user.id);
    if(!item)throw Error('This video is not in your verified media library.');
    const metadata=validateShortAccessibility(await rpc('ifund_public_post_accessibility',ids));
    return {item,metadata};
   });
   guard.assertActive();setOwned(result.item);
   if(result.metadata){setDescription(result.metadata.description);setLanguage(result.metadata.language);setText(formatCaptionDraft(result.metadata.captions));}
   setPhase('editing');
  }catch(e){if(guardUsable(guard)){setPhase('closed');setMessage(e.message||'Could not verify media ownership.');}}
  finally{busyRef.current=false;}
 }
 async function importCaptions(e){
  const file=e.target.files?.[0];e.target.value="";
  if(!file)return;
  const revision=++importRevision.current,guard=scope.current;
  setConsent(false);setReviewed(false);
  try{
   const value=await readLocalCaptionFile(file);
   if(revision!==importRevision.current||!guardUsable(guard))return;
   setText(value);setMessage("Caption file imported locally. Preview and review it before publishing.");
  }catch(e){if(revision===importRevision.current&&guardUsable(guard))setMessage(e.message);}
 }
 async function publish(e){
  e.preventDefault();if(!consent||!reviewed||!owned||busyRef.current)return;
  let draft;try{draft=parseCaptionDraft({text,description,language,duration});}catch(e){setMessage(e.message);return;}
  importRevision.current++;busyRef.current=true;setPhase('saving');setMessage('');
  const guard=scope.current;
  try{
   await guard.run(async()=>{
    const current=matchOwnedVideo(await listMyMedia(authClient()),ids,user.id);
    if(!current||current.object_sha256!==owned.object_sha256)throw Error('Media changed. Reopen the editor.');
    guard.assertActive();
    await rpc('ifund_set_post_accessibility',{...ids,p_sha:current.object_sha256,p_description:draft.description,p_captions:draft.captions,p_language:draft.language,p_publish:true});
    const actual=validateShortAccessibility(await rpc('ifund_public_post_accessibility',ids));
    if(!actual||actual.description!==draft.description||actual.language!==draft.language||JSON.stringify(actual.captions.map(c=>[c.start_ms,c.end_ms,c.text]))!==JSON.stringify(draft.captions.map(c=>[c.start_ms,c.end_ms,c.text])))throw Error('Publication could not be verified. Reopen to check the current public metadata before retrying.');
   });
   guard.assertActive();setConsent(false);setPhase('editing');setMessage('Captions and description published and verified for this existing post.');onSaved?.();
  }catch(e){if(guardUsable(guard)){setConsent(false);setPhase('uncertain');setPreview(false);setDuration(null);setMessage(e.message||'Publication could not be verified. Check current saved metadata before retrying.');}}
  finally{busyRef.current=false;}
 }
 const edit=phase==='editing'||phase==='saving';
 return <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby={uid+'-heading'}>
  <h2 id={uid+'-heading'} className="font-heading text-lg font-semibold">Video accessibility</h2>
  <p className="text-sm text-muted-foreground">Add reviewed captions and a visual description to your existing post. No new post or media upload is made.</p>
  {!edit&&<button className={button} type="button" disabled={phase==='checking'||phase==='blocked'} onClick={open}>{phase==='checking'?'Checking ownership…':phase==='uncertain'?'Check current saved metadata':'Check my video permissions'}</button>}
  {edit&&<form onSubmit={publish} className="min-w-0 space-y-3">
   <fieldset disabled={phase==='saving'} className="min-w-0 space-y-3">
    <button type="button" aria-expanded={preview} aria-controls={uid+'-preview'} className={button} onClick={()=>{setPreview(v=>!v);setDuration(null);setConsent(false);}}>{preview?'Close video preview':'Load video for review'}</button>
    {preview&&<video id={uid+'-preview'} key={language} ref={videoRef} className="mx-auto w-full max-w-sm rounded-xl" src={src} controls playsInline preload="metadata" aria-label="Video review preview" onLoadedMetadata={e=>setDuration(e.currentTarget.duration)} onError={()=>{setDuration(null);setMessage('Video preview unavailable. Close it and retry.');}}/>}
    <p role="status" className="text-sm">{Number.isFinite(duration)?'Video duration: '+duration.toFixed(2)+' seconds':'Load the video to validate caption timing.'}</p>
    <label className="block text-sm font-medium" htmlFor={uid+'-desc'}>Visual description</label>
    <textarea id={uid+'-desc'} className={field} rows={3} maxLength={2000} required value={description} onChange={e=>{setDescription(e.target.value);setConsent(false);}}/>
    <label className="block text-sm font-medium" htmlFor={uid+'-lang'}>Caption language (for example, en)</label>
    <input id={uid+'-lang'} className={field} value={language} required maxLength={32} onChange={e=>{setLanguage(e.target.value);setDuration(null);setConsent(false);}}/>
    <label className="block text-sm font-medium" htmlFor={uid+'-import'}>Import local WebVTT file (optional)</label>
    <input id={uid+'-import'} type="file" accept=".vtt,text/vtt" className={field+' file:mr-2 file:max-w-full file:rounded file:border-0 file:bg-muted file:px-2 file:py-2'} onChange={importCaptions}/>
    <p className="text-xs text-muted-foreground">The file remains on your device until you explicitly publish reviewed caption text.</p>
    <label className="block text-sm font-medium" htmlFor={uid+'-vtt'}>WebVTT captions</label>
    <textarea id={uid+'-vtt'} className={field+' font-mono'} rows={8} maxLength={65536} required value={text} onChange={e=>{importRevision.current++;setText(e.target.value);setConsent(false);}}/>
    <button type="button" className={button} disabled={!Number.isFinite(duration)} onClick={previewCaptions}>Preview draft captions</button>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={consent} disabled={!reviewed} onChange={e=>setConsent(e.target.checked)}/>I reviewed the description and caption timing against this video and approve making them public on this post.</label>
    <button type="submit" className={button+' bg-primary text-primary-foreground'} disabled={!consent||!reviewed||!Number.isFinite(duration)}>{phase==='saving'?'Publishing…':'Publish reviewed accessibility metadata'}</button>
    <button type="button" className={button+' sm:ml-2'} onClick={()=>{importRevision.current++;setPhase('closed');setOwned(null);setPreview(false);setDuration(null);setConsent(false);setText('WEBVTT\n\n');setDescription('');setMessage('');}}>Close editor</button>
   </fieldset>
  </form>}
  {message&&<p role="status" className="break-words text-sm">{message}</p>}
 </section>;
}
