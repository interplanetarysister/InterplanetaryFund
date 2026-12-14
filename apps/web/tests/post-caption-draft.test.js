import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCaptionDraft,formatCaptionDraft,matchOwnedVideo,readLocalCaptionFile} from '../src/lib/postCaptionDraft.js';
const cues=[{start_ms:0,end_ms:1970,text:'Your story. Your pace.'},{start_ms:2480,end_ms:4220,text:'Review before you share.'}];
const base={text:formatCaptionDraft(cues),description:'Cosmic cards',language:'en',duration:7.64};
test('reviewed VTT round-trips and fits video',()=>{assert.deepEqual(parseCaptionDraft(base).captions,cues);assert.throws(()=>parseCaptionDraft({...base,duration:1}));assert.throws(()=>parseCaptionDraft({...base,duration:null}));});
test('malformed and unsafe captions fail closed',()=>{for(const text of ['bad','WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n<b>unsafe</b>','WEBVTT\n\n00:00:00.000 --> 00:99:01.000\nInvalid'])assert.throws(()=>parseCaptionDraft({...base,text}));});
test('only exact active owned video can be selected',()=>{const row={id:'media',owner_id:'owner',content_kind:'video',object_sha256:'a'.repeat(64)};assert.equal(matchOwnedVideo([row],{p_media:'media'},'owner'),row);assert.equal(matchOwnedVideo([row],{p_media:'media'},'other'),null);assert.equal(matchOwnedVideo([{...row,deletion_requested_at:'now'}],{p_media:'media'},'owner'),null);});
test('owner editor initial render is explicit and other or signed-out account sees no controls',async()=>{
 const {build}=await import('esbuild'),{mkdtempSync,mkdirSync}=await import('node:fs');
 const path=await import('node:path'),{fileURLToPath,pathToFileURL}=await import('node:url');
 const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
 const root=fileURLToPath(new URL('../',import.meta.url));const cache=path.join(root,'node_modules/.cache');mkdirSync(cache,{recursive:true});
 const output=path.join(mkdtempSync(path.join(cache,'ifund-caption-editor-')),'render.mjs');
 await build({entryPoints:[path.join(root,'src/components/media/PostAccessibilityEditor.jsx')],outfile:output,bundle:true,format:'esm',jsx:'automatic',platform:'browser',alias:{'@':path.join(root,'src')},external:['react','react/jsx-runtime','react-dom'],define:{'import.meta.env':'{}'},logLevel:'silent'});
 const {default:Editor}=await import(pathToFileURL(output).href);
 const post={id:'post-dddddddd-dddd-4ddd-8ddd-dddddddddddd',media_url:'/api/media/public/file/cccccccc-cccc-4ccc-8ccc-cccccccccccc.mp4',profile_id:'owner'};
 const render=user=>renderToStaticMarkup(createElement(Editor,{post,user}));
 assert.match(render({id:'owner'}),/Check my video permissions/);
 assert.doesNotMatch(render({id:'owner'}),/<video|<textarea|Publish reviewed/);
 assert.equal(render(null),'');assert.equal(render({id:'other'}),'');
});

test('local caption file import is bounded UTF-8 and accepts a BOM',async()=>{
 const good=new File(["\uFEFFWEBVTT\n\n00:00:00.000 --> 00:00:01.000\nYour story."],"marketing.vtt");
 assert.match(await readLocalCaptionFile(good),/^WEBVTT/);
 await assert.rejects(readLocalCaptionFile(new File(["WEBVTT"],"wrong.txt")));
 await assert.rejects(readLocalCaptionFile(new File([new Uint8Array([255,254,0])],"bad.vtt")));
 await assert.rejects(readLocalCaptionFile(new File(["x".repeat(65537)],"large.vtt")));
});
