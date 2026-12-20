// Trusted byte receipt. Uses existing authentication key only when configured
// on both runtimes; missing signing configuration never upgrades an upload.
import { selfHostedEncryptionReady, deriveCallbackSecret, signCallback, verifyCallback } from './selfHostedVideo.js';
const MAX_AGE = 30 * 60 * 1000;
const bytesHex = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
  .map(byte=>byte.toString(16).padStart(2,'0')).join('');
async function receiptSecret(env,owner) {
  return deriveCallbackSecret(env,owner,'ifund-media-image-receipt-v1');
}
export async function issueImageReceipt(env,owner,bytes,now=Date.now()) {
  if(!selfHostedEncryptionReady(env)||!owner||!bytes?.byteLength) return null;
  const body = now + ':' + await bytesHex(bytes);
  return body + ':' + await signCallback(await receiptSecret(env,owner),body);
}
export async function verifyImageReceipt(env,owner,bytes,token,now=Date.now()) {
  if(!selfHostedEncryptionReady(env)||!owner||!bytes?.byteLength||typeof token!=='string'||
    !/^\d{13}:[a-f0-9]{64}:[a-f0-9]{64}$/.test(token)) return false;
  const [time,digest,signature]=token.split(':');
  if(Number(time)>now||now-Number(time)>MAX_AGE||digest!==await bytesHex(bytes)) return false;
  return verifyCallback(await receiptSecret(env,owner),time+':'+digest,signature);
}


// The isolated image service deliberately has no OAuth secret. Only Pages
// (with the existing signing key) can attest to its successful response.
// Never sign a client-provided image or an executive-token response.
export async function attestTrustedImageResponse(request,result,env,fetcher=fetch) {
  if(result.status!==200||!selfHostedEncryptionReady(env)) return result;
  try {
    const url=env.SUPABASE_URL||env.VITE_SUPABASE_URL;
    const key=env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if(url!=='https://ssibsfmtodgximseeqsv.supabase.co'||!key) return result;
    const auth=request.headers.get('authorization')||'';
    if(!/^Bearer [A-Za-z0-9._~-]{20,8192}$/.test(auth)) return result;
    const image=await result.clone().json();
    if(image?.generated!==true||image.lettering_check!=='passed'||image.mime_type!=='image/jpeg'||
       typeof image.image_base64!=='string'||image.image_base64.length>6990508) return result;
    const bytes=Uint8Array.from(atob(image.image_base64),ch=>ch.charCodeAt(0));
    if(bytes.length<4||bytes.length>5242880||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255) return result;
    const response=await fetcher(url+'/auth/v1/user',{headers:{apikey:key,authorization:auth},signal:AbortSignal.timeout(10000)});
    if(!response.ok) return result;
    const user=await response.json();
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(user?.id||'')||
       user.is_anonymous===true||!user.email_confirmed_at) return result;
    const token=await issueImageReceipt(env,user.id,bytes);
    if(!token) return result;
    return Response.json({...image,provenance_receipt:token},{status:200,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  }catch{return result;}
}
