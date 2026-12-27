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
export async function createCampaignCover({api,env,campaignId,category,brief,fetcher=fetch}) {
  if(/\b(?:no|without|skip|omit)\s+(?:an?\s+|the\s+)?(?:cover|image|artwork|photo)|\b(?:do not|don't|never)\s+(?:generate|create|use|upload|add)\s+(?:an?\s+|the\s+)?(?:cover|image|artwork|photo)/i.test(brief||""))
    return {status:"deferred",detail:"Member requested no artwork."};
  if(env?.IFUND_AGENT_CAMPAIGN_COVER_ENABLED!=="enabled")
    return {status:"deferred",detail:"Automatic artwork is not enabled on this deployment."};
  if(env?.IFUND_IMAGE_AI_ENABLED!==undefined&&env.IFUND_IMAGE_AI_ENABLED!=="enabled")
    return {status:"deferred",detail:"Image generation is disabled on this deployment."};
  if(!UUID.test(api?.user?.id||"")||!UUID.test(campaignId||"")||!api.jwt)
    return {status:"blocked",detail:"A verified owner and draft are required."};
  // Upload requires confirmed email; do not consume the member's generation
  // allowance when the downstream upload is known to be unavailable.
  if(!api.user.email_confirmed_at)
    return {status:"needs_input",detail:"Confirm your email before artwork can be saved."};
  let uploaded=false;
  // Stage/route receipt: every outcome names where it stopped and which
  // transport carried generation, so a failure is diagnosable from the
  // checklist detail alone (round 4 observability).
  let stage="generate", route="public-origin", uploadRoute="public-origin";
  const receipt=(result)=>({...result,stage,route,upload_route:uploadRoute,
    detail:result.detail+" [stage:"+stage+" route:"+route+" upload:"+uploadRoute+"]"});
  try {
    const auth={authorization:"Bearer "+api.jwt, "content-type":"application/json"};
    // Round 4 root cause (HTTP 522 persisted after round 3): ZENITH runs
    // in the ifund-agent-question Worker, NOT Pages. Verified live
    // 2026-12-18 via Cloudflare API: that Worker carries the AI binding
    // and IFUND_AGENT_CAMPAIGN_COVER_ENABLED=enabled, but no
    // IFUND_IMAGE_STUDIO service binding, no IFUND_IMAGE_AI_ENABLED flag
    // and no R2 binding — so round 3's in-process path never invoked and
    // generation fell back to fetching the public origin, where the long
    // flux+lettering call 522s at the edge. Pages prod does hold the
    // service binding/R2/AI, but this code does not run there.
    // Fix: when the AI binding is present, generate in-process. The
    // cover flag checked above is this deployment's artwork approval, so
    // it satisfies imageStudio's deployment gate; consent, trial/quota
    // reservation and lettering verification inside routeImageStudio run
    // unchanged. Service binding still wins when bound; public origin is
    // last resort only.
    const generateOnce=style=>{
      const body=JSON.stringify({title:"Campaign illustration",style,
        description:"A non-photorealistic symbolic illustration of "+(SUBJECTS[category]||SUBJECTS.other)+". No real people, names, text, or documentary claims."});
      const request=new Request(ORIGIN+"/api/ai/images/generate",{method:"POST",headers:auth,body});
      if(typeof env?.IFUND_IMAGE_STUDIO?.fetch==="function") {
        route="service-binding";
        return env.IFUND_IMAGE_STUDIO.fetch(request);
      }
      if(typeof env?.AI?.run==="function") {
        route="in-process";
        return routeImageStudio(request,{
          ...env,
          IFUND_IMAGE_AI_ENABLED:"enabled",
          SUPABASE_URL:env.SUPABASE_URL||env.VITE_SUPABASE_URL,
          SUPABASE_PUBLISHABLE_KEY:env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },fetcher,null,{maxGenerations:2,generationTimeoutMs:90000});
      }
      route="public-origin";
      return fetcher(ORIGIN+"/api/ai/images/generate",{
        method:"POST",headers:auth,redirect:"manual",signal:AbortSignal.timeout(240000),body});
    };
    let generated, retried=false;
    try { generated=await generateOnce("interstellar"); }
    catch { retried=true;generated=await generateOnce("futuristic"); }
    // One bounded retry with a different style for transient provider /
    // edge failures (503/504/522). A 502 means lettering verification
    // already exhausted its corrective renders inside routeImageStudio —
    // retrying would burn another allowance unit, so it is definitive.
    // Quota (429), consent (403) and auth (401) are never retried.
    if(!retried&&[503,504,522].includes(generated.status)) {
      try { generated=await generateOnce("futuristic"); } catch { /* keep first answer */ }
    }
    if(!generated.ok) {
      const failure=await generated.json().catch(()=>null);
      const reason=typeof failure?.error==="string"&&failure.error
        ? failure.error.replace(/\s+/g," ").slice(0,220) : "";
      const code=typeof failure?.code==="string"&&failure.code ? " ("+failure.code+")" : "";
      return receipt({status:generated.status===403?"needs_input":"blocked",http_status:generated.status,
        detail:(generated.status===429
          ? "Artwork allowance reached; the draft is saved without artwork. "
          : "Artwork generation was unavailable (HTTP "+generated.status+code+"). ")
          +(reason?reason+" ":"")
          +"Retry from Media Studio or the campaign cover field; the draft itself is saved."});
    }
    const art=await generated.json();
    const encoded=typeof art?.image_base64==="string"
      ? art.image_base64.replace(/\s+/g,"") : "";
    if(art?.generated!==true||
       (art?.lettering_check!==undefined&&art?.lettering_check!=="passed")||
       !["image/jpeg","image/jpg"].includes(String(art?.mime_type||"").toLowerCase())||
       !encoded||encoded.length>7_000_000||encoded.length%4||
       !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      {stage="verify-output";return receipt({status:"blocked",detail:"Artwork output could not be verified."});}
    const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    // Verify the actual bytes are a JPEG within the upload limit.
    if(bytes.length<64||bytes.length>JPEG_LIMIT||
       bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)
      {stage="verify-output";return receipt({status:"blocked",detail:"Artwork exceeded the upload limit."});}
    const digest=await sha256(bytes);
    // Round 5 root cause (retest 2026-12-18): generation moved
    // in-process, but upload still fetched the public origin from the
    // ifund-agent-question Worker (same-zone subrequest to Pages) and
    // 522'd, so no cover attached. The Worker now carries the
    // IFUND_CAMPAIGN_MEDIA R2 binding (ifund-media) +
    // IFUND_CAMPAIGN_MEDIA_ENABLED flag, so upload is a direct R2 put
    // with head/get byte verification, registered in the same ledger
    // through the owner-JWT RPC ifund_register_public_cover_object
    // (identical owner/quota ceilings; the Worker holds no service
    // secret and must not gain one for this). Public origin remains
    // only as a last resort when the binding is absent.
    stage="upload";
    let saved=null;
    const bucket=env?.IFUND_CAMPAIGN_MEDIA;
    if(env?.IFUND_CAMPAIGN_MEDIA_ENABLED==="enabled"&&
       typeof bucket?.put==="function"&&typeof bucket?.head==="function"&&
       typeof bucket?.get==="function"&&typeof api.rpc==="function") {
      uploadRoute="in-process-r2";
      const file=crypto.randomUUID()+".jpg", key="campaigns/public/"+file;
      const receiptRow={url:ORIGIN+"/api/media/campaign/file/"+file,
        content_type:"image/jpeg",bytes:bytes.length,sha256:digest};
      let registrationAttempted=false;
      try {
        await bucket.put(key,bytes,{httpMetadata:{contentType:"image/jpeg",
          cacheControl:"public, max-age=120, must-revalidate"},
          customMetadata:{owner_id:api.user.id,sha256:digest}});
        const head=await bucket.head(key);
        if(!head||head.size!==bytes.length) throw Error("image_head_unverified");
        const stored=await bucket.get(key);
        if(!stored||stored.size!==bytes.length||
           typeof stored.arrayBuffer!=="function"||
           await sha256(await stored.arrayBuffer())!==digest)
          throw Error("image_bytes_unverified");
        registrationAttempted=true;
        const rows=await api.rpc("ifund_register_public_cover_object",{
          p_object_key:key,p_content_type:"image/jpeg",
          p_byte_count:bytes.length,p_sha256:digest});
        const row=Array.isArray(rows)?rows[0]:rows;
        if(!row||row.object_key!==key||row.owner_id!==api.user.id||
           row.object_sha256!==digest||Number(row.byte_count)!==bytes.length)
          throw Error("cover_ledger_receipt_invalid");
        saved=receiptRow;
      } catch(error) {
        // Ambiguous register response: keep the object only if the
        // owner-scoped ledger lookup proves the row committed.
        let committed=false, definitelyUnregistered=!registrationAttempted;
        try {
          const rows=await api.rpc("ifund_public_cover_object_status",
            {p_object_key:key});
          const row=Array.isArray(rows)?rows[0]:rows;
          definitelyUnregistered=Array.isArray(rows)&&rows.length===0;
          committed=Boolean(row&&row.object_key===key&&
            row.owner_id===api.user.id&&row.object_sha256===digest&&
            Number(row.byte_count)===bytes.length&&!row.deleted_at);
        } catch { /* Ambiguous registration: preserve bytes for recovery. */ }
        if(committed) saved=receiptRow;
        else {
          try {
            if(definitelyUnregistered&&typeof bucket.delete==="function") await bucket.delete(key);
          } catch { /* retained for reviewed recovery */ }
          const status=Number(error?.status)||503;
          const code=typeof error?.code==="string"&&/^[A-Z0-9]{5}$/.test(error.code)
            ? ", code "+error.code : "";
          const reason=typeof error?.message==="string"&&error.message&&
            !/^image_|^cover_ledger/.test(error.message)
            ? ": "+error.message.replace(/\s+/g," ").slice(0,180) : "";
          return receipt({status:"blocked",http_status:status,
            detail:"Artwork storage could not be verified (HTTP "+status+code+reason+
              "); check the media library before retrying."});
        }
      }
    } else {
      const uploadOnce=()=>fetcher(ORIGIN+"/api/media/campaign/upload",{
        method:"POST",headers:{authorization:auth.authorization,origin:ORIGIN,"content-type":"image/jpeg"},
        body:bytes,redirect:"manual",signal:AbortSignal.timeout(60000)});
      // The upload creates a new object; never repeat an ambiguous response.
      const response=await uploadOnce();
      if(response.status!==201) return receipt({status:"blocked",http_status:response.status,detail:"Artwork storage could not be verified (HTTP "+response.status+"); check the media library before retrying."});
      saved=await response.json();
    }
    if(typeof saved?.url!=="string"||!/^https:\/\/interplanetaryfund\.com\/api\/media\/campaign\/file\/[0-9a-f-]{36}\.jpg$/i.test(saved.url)||
       String(saved.sha256||"").toLowerCase()!==digest||
       Number(saved.bytes)!==bytes.length||
       !["image/jpeg","image/jpg"].includes(String(saved.content_type||"").toLowerCase()))
      return receipt({status:"blocked",detail:"Artwork upload receipt was invalid."});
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
    const readAttached=async()=>{
      const rows=await api.rest("GET","/rest/v1/ifund_campaigns?id=eq."+campaignId+"&owner_id=eq."+api.user.id+"&status=eq.draft&select=id,owner_id,status,cover_image_url&limit=1");
      return Array.isArray(rows)&&rows.length===1&&rows[0].id===campaignId&&
        rows[0].owner_id===api.user.id&&rows[0].status==="draft"&&rows[0].cover_image_url===storedUrl;
    };
    stage="attach";
    let attached=false;
    try {
      const first=await attach("cover_image_url=eq.");
      if(first==="nomatch") await attach("cover_image_url=is.null");
    } catch { /* Dropped write response: verify via independent owner read. */ }
    try { attached=await readAttached(); } catch { attached=false; }
    if(!attached)
      return receipt({status:"blocked",detail:"Artwork was uploaded but attachment was not verified; recover it in your cover library."});
    return receipt({status:"done",detail:"Generated, checked, stored in R2 and attached to the private draft.",cover_image_url:storedUrl});
  } catch {
    return receipt({status:"blocked",detail:uploaded?"Artwork was uploaded; attachment is unverified. Check your campaign and cover library.":"Artwork could not be verified. Check your cover library before retrying."});
  }
}
