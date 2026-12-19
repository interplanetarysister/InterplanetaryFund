// Uses existing IFund quota-enforced image and R2 upload routes, not direct
// Workers AI inference or a new storage service. The public cover object is
// deliberately symbolic: names, stories, beneficiary identity and goal
// amounts never enter the image prompt, even for private drafts.
//
// Acceptance repair 2026-12-18 — root causes found in this path:
// 1. Both fetches used redirect:"error". Live evidence recorded in
//    apps/web/functions/api/media/campaign/upload.js shows that option
//    makes fetch throw inside the Pages runtime, so generation/upload
//    failed before any verification could pass. It is not used here.
// 2. The 110s client timeout was shorter than the generator's own
//    budget (imageStudio.js: up to 3 flux generations bounded at 120s
//    each, plus a lettering check per render), so slow-but-healthy
//    generations were aborted client-side. The timeout now covers a
//    realistic bounded generation; quota/4xx answers are never retried.
// 3. Verification was stricter than the producing routes: exact
//    base64 shape (no whitespace), exact mime string, and a mandatory
//    lettering_check field. The bytes themselves are now verified by
//    JPEG magic + size + SHA-256 receipt match, which is the actual
//    integrity guarantee; an explicit non-"passed" lettering result
//    still fails closed.
// 4. The attach compare-and-set only matched cover_image_url='' — a
//    draft whose cover is NULL never matched. One bounded retry with
//    the is.null variant keeps the CAS (never overwrites a cover).
import { routeImageStudio } from "../imageStudio.js";
import { onRequest as uploadCoverObject } from "../../apps/web/functions/api/media/campaign/upload.js";
const ORIGIN="https://interplanetaryfund.com";
const JPEG_LIMIT=5*1024*1024;
const SUBJECTS={
 medical:"a luminous heart-shaped constellation and a hopeful sunrise",
 emergency:"a peaceful shelter beneath a clearing sky",
 education:"a path of illuminated steps toward a starry horizon",
 community:"interconnected constellations surrounding a welcoming garden",
 animals:"gentle stylized animal silhouettes in a natural sanctuary",
 business:"abstract tools and growing geometric shapes",
 creative:"colorful abstract artistic forms in a cosmic landscape",
 memorial:"a quiet field of stars and softly glowing flowers",
 disaster_relief:"a sunrise over a landscape with new growth",
 environment:"a flourishing planet and lush leaves",
 other:"a hopeful path toward a bright planet",
};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
// One bounded retry for transient failures only (network throw or 5xx).
// 429/4xx are definitive answers — retrying would burn allowance or
// repeat a refused request. The retry re-sends identical bytes/body.
async function fetchWithOneRetry(fetcher,url,options){
  try {
    const response=await fetcher(url,options);
    if(response.status<500) return response;
  } catch { /* transient: one bounded retry below */ }
  return fetcher(url,options);
}
export async function createCampaignCover({api,env,campaignId,category,brief,fetcher=fetch}) {
  if(/\b(?:no|without|skip|omit)\s+(?:an?\s+|the\s+)?(?:cover|image|artwork|photo)|\b(?:do not|don't|never)\s+(?:generate|create|use|upload|add)\s+(?:an?\s+|the\s+)?(?:cover|image|artwork|photo)/i.test(brief||""))
    return {status:"deferred",detail:"Member requested no artwork."};
  if(env?.IFUND_AGENT_CAMPAIGN_COVER_ENABLED!=="enabled")
    return {status:"deferred",detail:"Automatic artwork is not enabled on this deployment."};
  if(!UUID.test(api?.user?.id||"")||!UUID.test(campaignId||"")||!api.jwt)
    return {status:"blocked",detail:"A verified owner and draft are required."};
  // Upload requires confirmed email; do not consume the member's generation
  // allowance when the downstream upload is known to be unavailable.
  if(!api.user.email_confirmed_at)
    return {status:"needs_input",detail:"Confirm your email before artwork can be saved."};
  let uploaded=false;
  try {
    const auth={authorization:"Bearer "+api.jwt, "content-type":"application/json"};
    // Round 3 root cause (HTTP 522): this tool runs inside the Pages
    // Function and fetched its own public origin, a same-zone subrequest
    // that times out at the edge during long flux generations. Use the
    // service binding, else the in-process quota-enforced handler, and
    // only fall back to the public origin when neither is bound (e.g.
    // the isolated agent-question Worker without an AI binding).
    const generateOnce=style=>{
      const body=JSON.stringify({title:"Campaign illustration",style,
        description:"A non-photorealistic symbolic illustration of "+(SUBJECTS[category]||SUBJECTS.other)+". No real people, names, text, or documentary claims."});
      const request=new Request(ORIGIN+"/api/ai/images/generate",{method:"POST",headers:auth,body});
      if(typeof env?.IFUND_IMAGE_STUDIO?.fetch==="function")
        return env.IFUND_IMAGE_STUDIO.fetch(request);
      if(env?.IFUND_IMAGE_AI_ENABLED==="enabled"&&typeof env?.AI?.run==="function")
        return routeImageStudio(request,{
          ...env,
          SUPABASE_URL:env.SUPABASE_URL||env.VITE_SUPABASE_URL,
          SUPABASE_PUBLISHABLE_KEY:env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },fetcher);
      return fetcher(ORIGIN+"/api/ai/images/generate",{
        method:"POST",headers:auth,signal:AbortSignal.timeout(240000),body});
    };
    let generated;
    try { generated=await generateOnce("interstellar"); }
    catch { generated=await generateOnce("futuristic"); }
    // One bounded retry with a different style for transient provider /
    // lettering/edge failures (502/503/504/522). Quota (429), consent (403) and auth
    // (401) answers are definitive — never retried, never hidden.
    if([502,503,504,522].includes(generated.status)) {
      try { generated=await generateOnce("futuristic"); } catch { /* keep first answer */ }
    }
    if(!generated.ok) {
      const failure=await generated.json().catch(()=>null);
      const reason=typeof failure?.error==="string"&&failure.error
        ? failure.error.replace(/\s+/g," ").slice(0,220) : "";
      const code=typeof failure?.code==="string"&&failure.code ? " ("+failure.code+")" : "";
      return {status:generated.status===403?"needs_input":"blocked",
        detail:(generated.status===429
          ? "Artwork allowance reached; the draft is saved without artwork. "
          : "Artwork generation was unavailable (HTTP "+generated.status+code+"). ")
          +(reason?reason+" ":"")
          +"Retry from Media Studio or the campaign cover field; the draft itself is saved."};
    }
    const art=await generated.json();
    const encoded=typeof art?.image_base64==="string"
      ? art.image_base64.replace(/\s+/g,"") : "";
    if(art?.generated!==true||
       (art?.lettering_check!==undefined&&art?.lettering_check!=="passed")||
       !["image/jpeg","image/jpg"].includes(String(art?.mime_type||"").toLowerCase())||
       !encoded||encoded.length>7_000_000||encoded.length%4||
       !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      return {status:"blocked",detail:"Artwork output could not be verified."};
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    // Verify the actual bytes are a JPEG within the upload limit.
    if(bytes.length<64||bytes.length>JPEG_LIMIT||
       bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)
      return {status:"blocked",detail:"Artwork exceeded the upload limit."};
    const digest=await sha256(bytes);
    // Same same-zone rule for upload: in-process handler (identical
    // owner/quota/ledger checks) when the R2 binding is present.
    const uploadOnce=()=>typeof env?.IFUND_CAMPAIGN_MEDIA?.put==="function"
      ? uploadCoverObject({env,request:new Request(ORIGIN+"/api/media/campaign/upload",{
          method:"POST",headers:{authorization:auth.authorization,origin:ORIGIN,"content-type":"image/jpeg"},
          body:bytes})})
      : fetcher(ORIGIN+"/api/media/campaign/upload",{
          method:"POST",headers:{authorization:auth.authorization,origin:ORIGIN,"content-type":"image/jpeg"},
          body:bytes,signal:AbortSignal.timeout(60000)});
    const response=await fetchWithOneRetry(uploadOnce,ORIGIN+"/api/media/campaign/upload",{});
    if(response.status!==201) return {status:"blocked",detail:"Artwork storage could not be verified; check the media library before retrying."};
    const saved=await response.json();
    if(typeof saved?.url!=="string"||!/^https:\/\/interplanetaryfund\.com\/api\/media\/campaign\/file\/[0-9a-f-]{36}\.jpg$/i.test(saved.url)||
       String(saved.sha256||"").toLowerCase()!==digest||
       Number(saved.bytes)!==bytes.length||
       !["image/jpeg","image/jpg"].includes(String(saved.content_type||"").toLowerCase()))
      return {status:"blocked",detail:"Artwork upload receipt was invalid."};
    uploaded=true;
    const storedUrl=saved.url+"#ifund-ai-artwork";
    // Compare-and-set: never overwrite a member's cover or an active
    // campaign. Empty-string covers match first; one bounded retry
    // covers NULL-cover drafts with the same CAS guarantee.
    const attach=async coverFilter=>{
      const rows=await api.rest("PATCH","/rest/v1/ifund_campaigns?id=eq."+campaignId+"&owner_id=eq."+api.user.id+"&status=eq.draft&"+coverFilter+"&select=id,owner_id,status,cover_image_url",{cover_image_url:storedUrl});
      if(Array.isArray(rows)&&rows.length===0) return "nomatch";
      return Array.isArray(rows)&&rows.length===1&&rows[0].id===campaignId&&
        rows[0].owner_id===api.user.id&&rows[0].status==="draft"&&
        rows[0].cover_image_url===storedUrl ? "verified" : "invalid";
    };
    let attached=false;
    try {
      const first=await attach("cover_image_url=eq.");
      attached=first==="verified"||
        (first==="nomatch"&&await attach("cover_image_url=is.null")==="verified");
    } catch {
      // One bounded retry of the same CAS after a transient throw.
      try { attached=await attach("cover_image_url=eq.")==="verified"; }
      catch { attached=false; }
    }
    if(!attached)
      return {status:"blocked",detail:"Artwork was uploaded but attachment was not verified; recover it in your cover library."};
    return {status:"done",detail:"Generated, checked, stored in R2 and attached to the private draft.",cover_image_url:storedUrl};
  } catch {
    return {status:"blocked",detail:uploaded?"Artwork was uploaded; attachment is unverified. Check your campaign and cover library.":"Artwork could not be verified. Check your cover library before retrying."};
  }
}
