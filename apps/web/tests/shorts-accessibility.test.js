import test from 'node:test';
import assert from 'node:assert/strict';
import {accessibilityIds,validateShortAccessibility,installCaptionTrack} from '../src/lib/shortsAccessibility.js';
const origin='https://interplanetaryfund.com';
const post='dddddddd-dddd-4ddd-8ddd-dddddddddddd',media='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const item={kind:'Community',id:'post-post-'+post,video:{type:'direct',src:origin+'/api/media/public/file/'+media+'.mp4'}};
const metadata={description:'Cosmic title cards',language:'en',captions:[{start_ms:0,end_ms:1000,text:'Your story.'}]};
test('only approved local post and media pairs are requested',()=>{
 assert.deepEqual(accessibilityIds(item,origin),{p_post:post,p_media:media});
 assert.equal(accessibilityIds({...item,video:{...item.video,src:item.video.src+'?bad'}},origin),null);
 assert.equal(accessibilityIds(item,'https://other.example'),null);
 assert.equal(accessibilityIds({...item,id:'post-archive-123'},origin),null);
});
test('validates structured captions and rejects malformed or markup cues',()=>{
 assert.deepEqual(validateShortAccessibility([metadata]),metadata);
 assert.equal(validateShortAccessibility([]),null);
 assert.throws(()=>validateShortAccessibility([{...metadata,captions:[{start_ms:1,end_ms:0,text:'bad'}]}]));
 assert.throws(()=>validateShortAccessibility([{...metadata,captions:[{start_ms:0,end_ms:20,text:'<b>bad</b>'}]}]));
});
test('native track only attaches within actual video duration and disposes cues',()=>{
 const track={mode:'disabled',cues:[],addCue(c){this.cues.push(c)},removeCue(c){this.cues=this.cues.filter(x=>x!==c)}};
 const video={duration:2,addTextTrack(kind,label,language){assert.equal(kind,'captions');assert.equal(language,'en');return track}};
 class Cue{constructor(start,end,text){Object.assign(this,{start,end,text})}}
 const result=installCaptionTrack(video,metadata,Cue);
 assert.equal(track.mode,'hidden');assert.equal(track.cues[0].text,'Your story.');
 result.dispose();assert.equal(track.cues.length,0);assert.equal(track.mode,'disabled');
 assert.throws(()=>installCaptionTrack({...video,duration:0.5},metadata,Cue));
});
