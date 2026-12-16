import {useEffect,useRef,useState} from "react";
import {authClient} from "@/api/auth";
import {decodeGeneratedArtwork} from "@/lib/imageArtwork.mjs";
import {overlayExactArtworkCaption} from "@/lib/exactArtworkCaption.mjs";
import {uploadCampaignCover} from "@/api/campaignCovers";
import {suggestCaption} from "@/api/captionSuggestions";
import {autoSaveGeneratedImage} from "@/lib/generatedImageLibrary.mjs";
import MediaLibraryLink from "@/components/media/MediaLibraryLink";

const STYLES=[["interstellar","Interstellar"],["futuristic","Futuristic"],["cyberpunk","Cyberpunk"],["comic","Comic illustration"]];
export default function CampaignImageChoices({title,description,onApply,disabled=false,initialStyle="interstellar",initialCaption="",onSettingsChange}){
 const [style,setStyle]=useState(initialStyle||"interstellar");
 const [caption,setCaption]=useState(initialCaption||"");
 const [status,setStatus]=useState("idle");
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [file,setFile]=useState(null);
 const [preview,setPreview]=useState("");
 // Auto-save guard: the server creates a new library row per upload, so
 // identical bytes must never be uploaded twice. Keyed by content hash,
 // never cleared when the preview is discarded.
 const savedShaRef=useRef(new Set());
 const [librarySaved,setLibrarySaved]=useState(false);
 const [libraryError,setLibraryError]=useState("");
 const urlRef=useRef("");
 const alive=useRef(true);
 const busy=useRef(false);
 const id=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;id.current++;if(urlRef.current)URL.revokeObjectURL(urlRef.current);};},[]);
 useEffect(()=>{setStyle(initialStyle||"interstellar");setCaption(initialCaption||"");},[initialStyle,initialCaption]);
 function updateStyle(value){setStyle(value);onSettingsChange?.({image_style:value,image_caption:caption});}
 function updateCaption(value){setCaption(value);onSettingsChange?.({image_style:style,image_caption:value});}
 function clear(){
  id.current++;if(urlRef.current)URL.revokeObjectURL(urlRef.current);
  urlRef.current="";setPreview("");setFile(null);setError("");setMessage("");
  setLibrarySaved(false);setLibraryError("");
 }
 // While a generation or upload is in flight, editor prop churn must not
 // invalidate its request token: the server may already have charged the
 // trial allowance for a result the user would then never see (D8).
 useEffect(()=>{if(!busy.current)clear();},[title,description,style]);
 async function generate(){
  if(busy.current||disabled)return;
  if(title.trim().length<4||!description.trim()||description.trim().length<20){
    setError("Add a descriptive title and at least 20 characters about your goal before creating art.");return;
  }
  busy.current=true;setStatus("generating");setError("");setMessage("");
  const token=++id.current;
  try{
   const client=authClient(),{data:identity,error:identityError}=await client.auth.getUser();
   const {data:session,error:sessionError}=await client.auth.getSession();
   const owner=identity?.user;
   if(identityError||sessionError||!owner?.id||owner.is_anonymous||
      session?.session?.user?.id!==owner.id||!session.session.access_token)
     throw Error("Sign in to generate a campaign illustration.");
   const response=await fetch("/api/ai/images/generate",{
    method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.session.access_token},
    body:JSON.stringify({title:title.trim().slice(0,150),description:description.trim().slice(0,900),style}),
    signal:AbortSignal.timeout(90000)
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok)throw Error(result?.error||"The image service is unavailable.");
   const bytes=decodeGeneratedArtwork(result);
   const raw=new File([bytes],"ifund-original-illustration.jpg",{type:"image/jpeg"});
   const candidate=await overlayExactArtworkCaption(raw,caption);
   const after=await client.auth.getUser();
   if(after.error||after.data?.user?.id!==owner.id)throw Error("Your account changed. Artwork was not applied.");
   if(!alive.current)return;
   if(token!==id.current){setMessage("Your artwork finished, but the image settings changed while it was being created, so that result was discarded. Generate again with the current text.");return;}
   const url=URL.createObjectURL(candidate);
   urlRef.current=url;setFile(candidate);setPreview(url);
   // Auto-save: the illustration is persisted to the owner's private media
   // library the moment it exists, so discarding this preview or leaving
   // the wizard can never lose it. A failure here never discards the
   // preview: the reason is shown and "Use this illustration" still works.
   try{
    await autoSaveGeneratedImage(client,candidate,savedShaRef.current);
    if(!alive.current||token!==id.current)return;
    setLibrarySaved(true);setLibraryError("");
    setMessage("Original iFund illustration made and saved to your media library. Review it. It is not a documentary photo or an uploaded campaign cover.");
   }catch(cause){
    if(!alive.current||token!==id.current)return;
    setLibraryError(cause?.message||"This illustration could not be saved to your media library automatically.");
    setMessage("Original iFund illustration made. It could not be saved to your media library automatically. Use this illustration to keep it as your campaign cover. Review it. It is not a documentary photo or an uploaded campaign cover.");
   }
  }catch(cause){if(alive.current&&token===id.current)setError(cause?.message||"Could not generate artwork.");}
  finally{busy.current=false;if(alive.current)setStatus("idle");}
 }
 async function suggestWording(){
  if(busy.current||disabled||status!=="idle")return;
  if(title.trim().length<4){setError("Add your campaign title first, then ask AI for caption wording.");return;}
  busy.current=true;setStatus("caption");setError("");setMessage("");
  const token=++id.current;
  try{
   const result=await suggestCaption({title,description,kind:"image"});
   if(!alive.current||token!==id.current)return;
   updateCaption(result.caption.slice(0,100));clear();
   setMessage(result.source==="fallback"
    ?"AI wording was not usable, so your campaign title was filled in instead. Edit it freely. Only the exact text in the box is ever printed."
    :"AI drafted the wording in the box. Suggestions are checked for real words and public wording. Review and edit before creating your artwork.");
  }catch(cause){if(alive.current&&token===id.current)setError(cause?.message||"Caption suggestions are currently unavailable.");}
  finally{busy.current=false;if(alive.current)setStatus("idle");}
 }
 async function apply(){
  if(busy.current||disabled||!file)return;
  busy.current=true;setStatus("uploading");setError("");
  const token=id.current;
  try{
   const url=await uploadCampaignCover(authClient(),file);
   if(!alive.current)return;
   if(token!==id.current){setMessage("The illustration uploaded, but the campaign changed while it was saving. It was not applied.");return;}
   onApply(url,{cover_image_is_ai:true});
   setMessage("Illustration uploaded to your public cover storage and selected in this draft. Save your campaign to keep it.");
  }catch(cause){if(alive.current&&token===id.current)setError(cause?.message||"Could not upload illustration.");}
  finally{busy.current=false;if(alive.current)setStatus("idle");}
 }
 return <details className="space-y-3 rounded-xl border border-cyan-400/30 p-4" aria-label="Generate optional iFund cover art">
   <summary className="cursor-pointer font-semibold">Or create your own original iFund illustration</summary>
   <p className="mt-3 text-sm text-muted-foreground">Make original campaign art. Generated art auto-saves to your media library, so it is never lost.</p>
   <div className="mt-3"><MediaLibraryLink/></div>
   <p className="mt-3 text-sm text-muted-foreground"> Eligible signup and referral-bonus trials give time-limited access. Shared provider capacity and fair-use pacing still apply. Review each illustration before using it.</p>
   <label className="mt-3 block text-sm font-medium">Illustration style
    <select value={style} disabled={disabled||status!=="idle"} onChange={e=>updateStyle(e.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-input bg-background px-3">
      {STYLES.map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>
   </label>
   <label className="mt-3 block text-sm font-medium">Image words (optional, exact spelling)
     <input value={caption} maxLength={100} spellCheck={true} disabled={disabled||status!=="idle"} onChange={e=>{updateCaption(e.target.value);clear();}} placeholder="Your exact words, or an AI suggestion you approve" className="mt-2 min-h-11 w-full rounded-lg border border-input bg-background px-3"/>
   </label>
   <button type="button" disabled={disabled||status!=="idle"} onClick={()=>{const value=title.slice(0,100);updateCaption(value);clear();}} className="mt-2 min-h-11 rounded-lg border border-border px-3 text-sm">Use campaign title exactly</button>
   <button type="button" disabled={disabled||status!=="idle"} onClick={suggestWording} className="ml-2 mt-2 min-h-11 rounded-lg border border-border px-3 text-sm">{status==="caption"?"Asking AI…":"Suggest wording with AI"}</button>
   <p className="mt-2 text-xs text-muted-foreground">The image model draws without lettering. iFund adds the approved words in a regular font after generation. Type your own phrase, use the title, or let AI draft wording. Every AI suggestion is checked for real words, and you approve the final phrase before creating your artwork.</p>
   <button type="button" onClick={generate} disabled={disabled||status!=="idle"} className="mt-3 min-h-11 rounded-xl bg-cyan-600 px-4 font-semibold text-white disabled:opacity-50">
     {status==="generating"?"Creating illustration…":"Generate illustration"}
   </button>
   {error&&<p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
   {message&&<p role="status" className="mt-2 text-sm text-muted-foreground">{message}</p>}
   {preview&&<div className="mt-3 space-y-3">
     <img src={preview} alt="Preview of AI-generated illustrative campaign artwork" className="max-h-64 w-full rounded-xl object-contain" />
     {librarySaved&&<div className="space-y-2"><p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Saved to your media library.</p><MediaLibraryLink label="Open it in your media library"/></div>}
     {libraryError&&<p role="alert" className="mt-2 text-sm text-destructive">{libraryError}</p>}
     <button type="button" onClick={apply} disabled={disabled||status!=="idle"} className="min-h-11 rounded-xl border border-cyan-400/60 px-4 font-semibold disabled:opacity-50">
       {status==="uploading"?"Saving illustration…":"Use this illustration"}
     </button>
     <button type="button" onClick={clear} disabled={disabled||status!=="idle"} className="ml-2 min-h-11 rounded-xl border border-border px-3">Discard</button>
   </div>}
   <p className="mt-2 text-xs text-muted-foreground">Trial and subscription access are checked by the server. The service may be paused, and the shared daily provider budget can temporarily stop generation. No images are published automatically.</p>
 </details>;
}
