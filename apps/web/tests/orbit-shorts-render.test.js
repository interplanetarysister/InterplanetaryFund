import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { videoFromUrl } from "../src/lib/videoLinks.js";
const root=fileURLToPath(new URL("../",import.meta.url));
let components;
test.before(async()=>{
 const cache=path.join(root,"node_modules/.cache");mkdirSync(cache,{recursive:true});
 const output=path.join(mkdtempSync(path.join(cache,"ifund-shorts-")),"render.mjs");
 await build({entryPoints:[path.join(root,"src/pages/OrbitShorts.jsx")],outfile:output,bundle:true,format:"esm",jsx:"automatic",platform:"browser",alias:{"@":path.join(root,"src")},external:["react","react-dom","react/jsx-runtime","react-router","react-router-dom"],define:{"import.meta.env":"{}"},logLevel:"silent"});
 components=await import(pathToFileURL(output).href);
});
const render=element=>renderToStaticMarkup(createElement(MemoryRouter,null,element));
const item={id:"campaign-public",title:"Public <campaign>",description:"A public story",href:"/campaign/11111111-1111-4111-8111-111111111111",kind:"Campaign",video:videoFromUrl("https://youtu.be/dQw4w9WgXcQ")};
test("public short card requires explicit player choice and provides accessible alternatives",()=>{
 const html=render(createElement(components.ShortsCard,{item,index:0,count:2,onMove(){}}));
 assert.match(html,/Load YouTube video/);assert.match(html,/Nothing plays until/);
 assert.doesNotMatch(html,/<iframe|<video|autoplay=/i);
 assert.match(html,/aria-roledescription="video carousel"/);
 assert.match(html,/Public &lt;campaign&gt;/);
 assert.match(html,/disabled=""[^>]*>Previous/);
 assert.match(html,/Full campaign story/);assert.match(html,/Open on YouTube/);
 assert.match(html,/rel="noopener noreferrer"/);assert.match(html,/referrerPolicy="no-referrer"/i);
});
test("last short disables next without hiding the original public post",()=>{
 const post={...item,id:"post-public",kind:"Community",href:"/social/post/archive-public-1"};
 const html=render(createElement(components.ShortsCard,{item:post,index:1,count:2,onMove(){}}));
 assert.match(html,/disabled=""[^>]*>Next/);assert.match(html,/View community post/);
 assert.match(html,/2 of 2/);
});
test("initial page has an honest loading state and no autoplaying third-party player",()=>{
 const html=render(createElement(components.default,{loadFeed:async()=>({items:[item],partial:false})}));
 assert.match(html,/Orbit Shorts/);assert.match(html,/Loading public videos/);
 assert.doesNotMatch(html,/No supported public clips|<iframe|<video/i);
 assert.match(html,/A video link is not evidence of a donation/);
});
test("direct media has a stable accessible load control and associated description",()=>{
 const direct={...item,video:{type:"direct",provider:"IFund public video",src:"https://interplanetaryfund.com/api/media/public/file/clip.mp4",url:"https://interplanetaryfund.com/api/media/public/file/clip.mp4"}};
 const html=render(createElement(components.ShortsCard,{item:direct,index:0,count:1,onMove(){}}));
 const association=html.match(/aria-describedby="([^"]+)"/);
 assert.ok(association); assert.ok(html.includes('id="'+association[1]+'"'));
 assert.match(html,/Load IFund public video/);
 assert.match(html,/Caption availability is checked/);
 assert.doesNotMatch(html,/<video|<iframe/);
 const empty=render(createElement(components.ShortsCard,{item:{...direct,description:""},index:0,count:1,onMove(){}}));
 assert.match(empty,/No written description is available/);
});

test("caption status is singular, truthful and keyboard-retryable without reloading video",()=>{
 const status=(loaded,accessibilityPhase,captionState)=>render(createElement(components.ShortsCaptionStatus,{loaded,accessibilityPhase,captionState,onRetry(){}}));
 const initial=status(false,"idle","idle");
 assert.match(initial,/Caption availability is checked/);
 assert.doesNotMatch(initial,/Check captions again/);
 const busy=status(true,"loading","idle");
 assert.match(busy,/Checking caption availability/);
 assert.match(busy,/aria-disabled="true"/);
 const failed=status(true,"unavailable","idle");
 assert.match(failed,/could not be loaded/);
 assert.match(failed,/video can still play/);
 assert.match(failed,/Check captions again/);
 assert.match(failed,/aria-disabled="false"/);
 assert.doesNotMatch(failed,/Caption availability is checked/);
 assert.match(status(true,"none","idle"),/not supplied/);
 assert.match(status(true,"ready","available"),/Selectable captions are available/);
 assert.match(status(true,"ready","unavailable"),/could not be loaded/);
});
