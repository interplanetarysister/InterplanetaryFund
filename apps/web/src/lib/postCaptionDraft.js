import {validateShortAccessibility} from './shortsAccessibility.js';
const TIME=/^(\d{2,}):(\d{2}):(\d{2})\.(\d{3})$/;
function millis(value){
 const m=TIME.exec(value);
 if(!m||+m[2]>=60||+m[3]>=60)throw Error('Use HH:MM:SS.mmm caption times.');
 return ((+m[1]*60+ +m[2])*60+ +m[3])*1000+ +m[4];
}
function stamp(ms){const h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0')}
export function formatCaptionDraft(cues){return 'WEBVTT\n\n'+cues.map(c=>stamp(c.start_ms)+' --> '+stamp(c.end_ms)+'\n'+c.text).join('\n\n')+'\n'}
export function parseCaptionDraft({text,description,language,duration}){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>65536)throw Error('Caption file exceeds 64 KB.');
 const blocks=text.replace(/\r\n/g,'\n').trim().split(/\n[ \t]*\n/);
 if(blocks.shift()!=='WEBVTT'||!blocks.length)throw Error('Enter a plain WebVTT file with timed cues.');
 const captions=blocks.map(block=>{
  const [timing,...lines]=block.split('\n');
  const parts=timing.split(' --> ');
  if(parts.length!==2)throw Error('Use plain WebVTT cues without markup or positioning.');
  return {start_ms:millis(parts[0]),end_ms:millis(parts[1]),text:lines.join('\n')};
 });
 const result=validateShortAccessibility([{description:description.trim(),language,captions}]);
 if(!Number.isFinite(duration)||duration<=0||captions.at(-1).end_ms>duration*1000+50)throw Error('Load the video and ensure every caption fits its duration.');
 return result;
}
export function matchOwnedVideo(rows, ids, owner){
 return rows.find(row=>row.id===ids.p_media&&row.owner_id===owner&&row.content_kind==='video'&&!row.deletion_requested_at&&/^[a-f0-9]{64}$/.test(row.object_sha256||''))||null;
}

// Import stays local; no upload or publication. Strict UTF-8 and bounds.
export async function readLocalCaptionFile(file){
 if(!file||typeof file.name!=="string"||!file.name.toLowerCase().endsWith(".vtt")||!Number.isSafeInteger(file.size)||file.size<1||file.size>65536)throw Error("Choose a WebVTT (.vtt) file up to 64 KB.");
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength!==file.size)throw Error("Caption file changed during import.");
 let text;
 try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw Error("Caption file must use valid UTF-8.");}
 if(!/^WEBVTT(?:\r?\n|$)/.test(text)||text.includes("\0"))throw Error("Choose a plain WEBVTT caption file.");
 return text;
}
