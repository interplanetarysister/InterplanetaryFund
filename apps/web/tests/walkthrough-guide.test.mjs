import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
const read=p=>fs.readFileSync(new URL(p,import.meta.url),"utf8");
test("walkthrough guide: sequenced steps link to real routes, collapsible, progress",()=>{
 const w=read("../src/pages/Walkthrough.jsx");
 for(const r of ["/register","/create?manual=1","/agents","/connections","/discover","/finances","/download","/help"]) assert.match(w,new RegExp(r.replace(/[?]/g,"\\?")));
 assert.match(w,/StageJumpNav/); assert.match(w,/<details/); assert.match(w,/min-h-12/); assert.match(w,/ifund-walkthrough-progress-v1/);
 assert.match(w,/dark:text-cyan-300/);
 const app=read("../src/App.jsx"); assert.match(app,/path="\/walkthrough"/); assert.match(app,/path="\/guide"/);
 const home=read("../src/pages/Home.jsx"); assert.match(home,/Create free account/); assert.match(home,/\/walkthrough/);
 assert.match(read("../src/pages/MemberOnboarding.jsx"),/\/walkthrough/);
});
