// Explicit browser acceptance command (requires existing Chromium on PATH).
// No live API access. Bundles the actual React dialog and only stubs auth/art.
import {build} from "esbuild";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {pathToFileURL} from "node:url";
import {fileURLToPath} from "node:url";
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const dir=await mkdtemp(path.join(tmpdir(),"ifund-checkout-fixture-"));
try {
  await build({entryPoints:[path.join(web,"tests/browser/campaign-hosted-checkout.fixture.jsx")],bundle:true,platform:"browser",outfile:path.join(dir,"fixture.js"),plugins:[{
    name:"synthetic-auth-art",setup(b){
      b.onResolve({filter:/^@\/api\/auth$/},()=>({path:"auth",namespace:"fixture"}));
      b.onResolve({filter:/^@\/lib\/useNatureImage$/},()=>({path:"art",namespace:"fixture"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:args.path==="auth"?'export const authClient=()=>({auth:{getSession:async()=>({data:{session:null},error:null})}});':'export const useNatureImage=()=>"";',loader:"js"}));
      b.onResolve({filter:/^@\//},args=>b.resolve(path.join(web,"src",args.path.slice(2)),{resolveDir:web,kind:args.kind}));
    }
  }]});
  await writeFile(path.join(dir,"index.html"),'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'self\' file:; connect-src \'none\'; style-src \'unsafe-inline\'; script-src \'self\' file:"></head><body><div id="app"></div><pre id="result">RUNNING</pre><script src="fixture.js"></script></body></html>');
  // CDP pipe avoids opening ports and supports regular Chromium and headless shell.
  const browser=spawn(process.env.CHROMIUM_BIN||"chromium",["--headless","--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--disable-background-networking","--no-first-run","--no-zygote","--single-process","--window-size=390,844","--user-data-dir="+path.join(dir,"profile"),"--remote-debugging-pipe","about:blank"],{stdio:["ignore","ignore","pipe","pipe","pipe"]});
  let seq=0,buffer="",errors="";const pending=new Map();
  browser.stderr.on("data",data=>errors+=data.toString());
  browser.stdio[4].on("data",chunk=>{
    buffer+=chunk.toString();let end;
    while((end=buffer.indexOf("\0"))>=0){
      const raw=buffer.slice(0,end);buffer=buffer.slice(end+1);
      if(!raw)continue;const msg=JSON.parse(raw),request=pending.get(msg.id);
      if(request){pending.delete(msg.id);clearTimeout(request.timer);msg.error?request.reject(Error(msg.error.message)):request.resolve(msg.result);}
    }
  });
  function cdp(method,params={},sessionId){
    return new Promise((resolve,reject)=>{
      const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+" timed out"));},8000);
      pending.set(id,{resolve,reject,timer});browser.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+"\0");
    });
  }
  try{
    const {targetId}=await cdp("Target.createTarget",{url:"about:blank"});
    const {sessionId}=await cdp("Target.attachToTarget",{targetId,flatten:true});
    await cdp("Page.navigate",{url:pathToFileURL(path.join(dir,"index.html")).href},sessionId);
    let result;
    for(let i=0;i<120;i++){
      const state=await cdp("Runtime.evaluate",{expression:'document.querySelector("#result")?.textContent',returnByValue:true},sessionId);
      result=state.result?.value;
      if(result&&result!=="RUNNING")break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    if(!result?.startsWith("PASS:"))throw Error(result||"Fixture did not render");
    console.log(result);
  }catch(e){console.error(e.message,errors.slice(-1800));process.exitCode=1;}
  finally{browser.kill("SIGTERM");await Promise.race([once(browser,"exit"),new Promise(r=>setTimeout(r,1500))]);}

}finally{await rm(dir,{recursive:true,force:true});}
