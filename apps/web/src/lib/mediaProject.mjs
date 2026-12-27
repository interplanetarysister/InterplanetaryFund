// On-device drafts retain settings, not credentials or blob/session URLs.
export const PROJECT_TABS = Object.freeze([
  { id: 'image', label: 'Image' }, { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' }, { id: 'storyboard', label: 'Storyboard' },
  { id: 'publish', label: 'Publish' },
]);
export const PROJECT_ROUTES = Object.freeze([...PROJECT_TABS, {id:'library'}, {id:'generator'}, {id:'editor'}]);
export const projectMode = (route, kind) => route === 'generator' ? 'image' : route === 'editor' ? (kind === 'video' ? 'video' : 'image') : route;
export const PROJECT_PREFIX = 'ifund-media-project-v2:';
export const projectKey = (owner) => owner ? PROJECT_PREFIX + owner : null;
export function loadProject(storage, owner) {
  try { const key=projectKey(owner); const result=key ? JSON.parse(storage.getItem(key)||'null') : null;
    return result?.version === 2 && result.owner === owner ? result : null;
  } catch { return null; }
}
export function saveProject(storage, owner, project) {
  if (!projectKey(owner)) throw Error('Sign in before saving this project on your device.');
  const snapshot={version:2,owner,name:String(project.name||'Media project').slice(0,120),mode:PROJECT_TABS.some(t=>t.id===project.mode)?project.mode:'image',
    editing:Boolean(project.editing),selectedId:project.selectedId||'',mediaId:project.mediaId||'',imagePrompt:project.imagePrompt||{},caption:project.caption||'',campaignId:project.campaignId||'',promptFields:project.promptFields||{},video:cleanVideoDraft(project.video),editor:project.editor||{},audio:project.audio||{},
    pendingMedia:Boolean(project.pendingMedia),savedAt:new Date().toISOString()};
  storage.setItem(projectKey(owner),JSON.stringify(snapshot));
  return snapshot;
}

// Credentials, signed links and session blob URLs are never serialized.
function cleanFrame(frame){
 if(!frame)return null;
 if(frame.media_id)return {media_id:frame.media_id,file_name:String(frame.file_name||''),provenance:String(frame.provenance||'uploaded')};
 // A remote frame may be a signed or private URL. Re-enter it after reopen.
 return null;
}
export function cleanVideoDraft(video={}){
 return {startFrame:cleanFrame(video.startFrame),endFrame:cleanFrame(video.endFrame),scenes:(video.scenes||[]).slice(0,8).map(scene=>({frame:cleanFrame(scene.frame),prompt:String(scene.prompt||'').slice(0,300),duration:Number(scene.duration)||5})),resolution:video.resolution,ratio:video.ratio,duration:video.duration,providerChoice:video.providerChoice};
}
