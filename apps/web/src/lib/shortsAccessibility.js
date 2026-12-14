// Only native moderated community posts with same-origin hosted video paths.
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const POST=new RegExp('^post-post-('+UUID+')$','i');
const MEDIA=new RegExp('^/api/media/public/file/('+UUID+')\\.(mp4|webm)$','i');
export function accessibilityIds(item, origin) {
  if(item?.kind !== 'Community' || item.video?.type !== 'direct') return null;
  try {
    const url=new URL(item.video.src);
    const post=POST.exec(item.id), media=MEDIA.exec(url.pathname);
    if(url.origin!==origin||url.search||url.hash||!post||!media) return null;
    return {p_post:post[1],p_media:media[1]};
  } catch {return null;}
}
export function validateShortAccessibility(rows) {
  if(!Array.isArray(rows)||rows.length>1) throw Error('Invalid accessibility response');
  if(!rows.length)return null;
  const r=rows[0];
  if(!r||typeof r.description!=='string'||!r.description.trim()||r.description.length>2000||
      typeof r.language!=='string'||!(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/).test(r.language)||
      !Array.isArray(r.captions)||!r.captions.length||r.captions.length>120) throw Error('Invalid accessibility response');
  let end=0;
  for(const c of r.captions){
    if(!c||!Number.isInteger(c.start_ms)||!Number.isInteger(c.end_ms)||c.start_ms<end||c.end_ms<=c.start_ms||c.end_ms>3600000||
       typeof c.text!=='string'||!c.text.trim()||c.text.length>500||/[<>]/.test(c.text))throw Error('Invalid cue');
    end=c.end_ms;
  }
  return {description:r.description,language:r.language,captions:r.captions};
}
export function installCaptionTrack(video, metadata, Cue=globalThis.VTTCue, existing=null) {
  if(!video||!metadata||typeof Cue!=='function'||!Number.isFinite(video.duration)||
     metadata.captions.at(-1).end_ms>video.duration*1000+50) throw Error('Caption timing unavailable');
  const track=existing||video.addTextTrack('captions','Captions',metadata.language);
  track.mode='hidden';
  const cues=[];
  try {
    for(const c of metadata.captions){
      const cue=new Cue(c.start_ms/1000,c.end_ms/1000,c.text);
      track.addCue(cue); cues.push(cue);
    }
  } catch(e){for(const cue of cues)track.removeCue(cue);track.mode='disabled';throw e;}
  return {track,dispose(){for(const cue of cues)track.removeCue(cue);track.mode='disabled';}};
}
