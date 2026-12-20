import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PROJECT_TABS,PROJECT_ROUTES,projectMode,saveProject,loadProject} from '../src/lib/mediaProject.mjs';
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}};
test("five in-place modes and legacy routes retained",()=>{
 assert.deepEqual(PROJECT_TABS.map(t=>t.label),["Image","Video","Audio","Storyboard","Publish"]);
 assert.ok(PROJECT_ROUTES.some(t=>t.id==="library"));
 assert.equal(projectMode("generator"),"image");assert.equal(projectMode("editor","video"),"video");
});
test("owner-scoped project draft persists canonical IDs and controls, not credentials/session URLs",()=>{
 const store=storage(),draft=saveProject(store,"u1",{name:"My project",mode:"video",mediaId:"id1",selectedId:"local",caption:"hello",imagePrompt:{title:"test"},video:{startFrame:{media_id:"row1",thumb_url:"blob:temp",provenance:"uploaded"},endFrame:{url:"https://example.org/private?secret=abc"},serverKey:"secret",ratio:"16:9",resolution:"720P",duration:10,providerChoice:"self-hosted",scenes:[{frame:{media_id:"row2"},prompt:"A scene",duration:3}]},audio:{gains:{voice:1},clarity:2},editor:{frameId:"16:9"},pendingMedia:true});
 assert.equal(loadProject(store,"u2"),null);
 assert.deepEqual(loadProject(store,"u1"),draft);
 assert.equal(draft.mediaId,"id1");assert.equal(draft.video.startFrame.media_id,"row1");
 assert.equal(draft.video.endFrame,null);assert.equal(draft.video.startFrame.thumb_url,undefined);
 assert.equal(draft.video.serverKey,undefined);assert.equal(draft.video.ratio,"16:9");
 assert.equal(draft.audio.clarity,2);assert.equal(draft.editor.frameId,"16:9");
});
test("project rail reaches collapsed mounted controls and skips inactive mode panels",()=>{
 const finder=readFileSync(new URL("../src/components/media/ProjectToolFinder.jsx",import.meta.url),"utf8");
 assert.match(finder,/node.hidden&&!node.classList.contains\("ifund-collapsible-panel"\)/);
 assert.match(finder,/parent.tagName==="DETAILS"/);
 assert.match(finder,/toggle.click\(\)/);
 assert.match(finder,/element.focus\(\{preventScroll:true\}\)/);
 const page=readFileSync(new URL("../src/pages/MediaStudio.jsx",import.meta.url),"utf8");
 assert.match(page,/className="ifund-project-actions"/);
 assert.match(page,/onClick=\{storeProject\}>Save draft/);
 assert.match(page,/goMode\("publish"\)\}>Post \/ Publish/);
 assert.match(page,/downloadMyMedia\(authClient\(\),row\)/);
 assert.match(page,/postSelected/);
});
