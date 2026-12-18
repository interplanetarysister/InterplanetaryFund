// Local-only synthetic account/HTTP fixture; never a release acceptance test.
// Build with VITE_SUPABASE_URL=https://ssibsfmtodgximseeqsv.supabase.co and
// VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture, then run the
// local Vite preview on 127.0.0.1:4173 before invoking this script.
import { chromium } from "playwright";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const base = "http://127.0.0.1:4173";
const isFullyPainted = element => {
  for (let current=element; current; current=current.parentElement) {
    const style=getComputedStyle(current);
    if (Number(style.opacity)<.99 || style.visibility!=="visible") return false;
  }
  return true;
};
const id = "11111111-1111-4111-8111-111111111111";
const user = { id, aud:"authenticated", role:"authenticated", email:"fixture@example.invalid", email_confirmed_at:"2026-12-01T00:00:00Z", is_anonymous:false, app_metadata:{provider:"email",providers:["email"]}, user_metadata:{}, created_at:"2026-12-01T00:00:00Z" };
const exp = Math.floor(Date.now()/1000)+3600;
const enc = x => Buffer.from(JSON.stringify(x)).toString("base64url");
const token = enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:id,exp,role:"authenticated",is_anonymous:false})+".fixture-only";
const session = { access_token:token, refresh_token:"fixture-only", token_type:"bearer", expires_in:3600, expires_at:exp,user };
const draft={id:"fixture-1",kind:"campaign_changes",status:"draft",title:"Fixture draft — not a live record"};
const posted={id:"fixture-2",kind:"social_post",status:"posted",title:"Fixture confirmed post",provider:"facebook_pages",external_url:"https://www.facebook.com/123/posts/456",posted_at:"2026-12-16T18:00:00Z"};
const browser = await chromium.launch({headless:true,args:["--no-sandbox"]});
try {
  for (const [width,theme,reducedMotion] of [...[320,390,768,1440].flatMap(width=>["light","dark"].map(theme=>[width,theme,"no-preference"])),[390,"dark","reduce"]]) {
    const context = await browser.newContext({viewport:{width,height:900},colorScheme:theme,reducedMotion,serviceWorkers:"block"});
    await context.addInitScript(({session,draft,posted})=>{
      if(location.origin==="http://127.0.0.1:4173") {
        localStorage.setItem("sb-ssibsfmtodgximseeqsv-auth-token", JSON.stringify(session));
        const originalFetch = globalThis.fetch.bind(globalThis);
        globalThis.fetch = async function(input, init) {
          const url = new URL(typeof input === "string" ? input : input.url, location.origin);
          if (url.origin===location.origin && url.pathname==="/api/agent/content") {
            const authorization = new Headers(init?.headers).get("authorization");
            if(authorization !== "Bearer "+session.access_token) return new Response("{}",{status:401});
            sessionStorage.setItem("fixture-requests",String(Number(sessionStorage.getItem("fixture-requests")||0)+1));
            const mode=sessionStorage.getItem("fixture-mode")||"ready";
            const status=url.searchParams.get("status");
            const payload=mode==="error"?{error:"fixture-only error"}:mode==="empty"?{items:[]}:
              {items:status==="draft"?[draft]:status==="posted"?[posted]:status?[]:[draft,posted]};
            return new Response(JSON.stringify(payload),{status:mode==="error"?503:200,headers:{"content-type":"application/json"}});
          }
          if (url.origin !== "https://ssibsfmtodgximseeqsv.supabase.co") return originalFetch(input,init);
          let body=[];
          const u=session.user;
          if(url.pathname==="/auth/v1/user") body=u;
          else if(url.pathname==="/rest/v1/ifund_profiles") body={id:u.id,account_status:"active",account_deletion_pending:false,role:"admin"};
          else if(url.pathname==="/rest/v1/ifund_legal_acceptances") body={owner_id:u.id,terms_version:"2026-12-15-v5",explicit_consent:true};
          else if(url.pathname==="/rest/v1/rpc/ifund_current_user_is_verified_admin") body=true;
          else if(url.pathname==="/rest/v1/rpc/ifund_current_user_is_verified_super_admin") body=sessionStorage.getItem("fixture-super-admin")!=="false";
          return new Response(JSON.stringify(body),{status:200,headers:{"content-type":"application/json"}});
        };
      }
    },{session,draft,posted});
    await context.route("**/*",async route=>{
      const url = new URL(route.request().url());
      const method=route.request().method();
      const headers={"access-control-allow-origin":base,"access-control-allow-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version,accept,prefer,range,range-unit,accept-profile,content-profile","access-control-allow-methods":"GET,POST,OPTIONS","content-type":"application/json"};
      const respond=(json,status=200)=>route.fulfill({status,headers,json});
      if(method==="OPTIONS") return route.fulfill({status:204,headers});
      // All non-local network is refused, even if the fetch replacement
      // misses a request. Only the synthetic fetch above can serve auth/API.
      if(url.origin===base && url.pathname.startsWith("/api/")) return respond({});
      if(url.origin===base) return route.continue();
      return route.abort();
    });
    const page=await context.newPage();
    page.on("console", msg=>{if(msg.type()==="error"||msg.type()==="warning")console.error("CONSOLE",msg.text().slice(0,350))});
    page.on("requestfailed", req=>console.error("FAILED",req.method(),new URL(req.url()).pathname,req.failure()?.errorText));
    await page.goto(base+"/admin/content");
    try {
      await page.getByRole("heading",{name:"Saved agent content"}).waitFor({timeout:15000});
      await page.getByText(draft.title,{exact:true}).waitFor({timeout:12000});
    } catch(error) {
      console.error("Fixture state",width,await page.locator("body").innerText()); throw error;
    }
    assert.equal(new URL(page.url()).searchParams.get("tab"),"content");
    const heading=page.getByRole("heading",{name:"Saved agent content"});
    const headingHandle=await heading.elementHandle();
    await page.waitForFunction(isFullyPainted,headingHandle,{timeout:3000});
    if(reducedMotion==="reduce")
      assert.equal(await heading.evaluate(e=>getComputedStyle(e.closest(".ifund-page-settle")).animationName),"none");
    assert.equal(await page.getByRole("link",{name:"Open verified external post"}).getAttribute("href"),posted.external_url);
    assert.equal(await page.getByRole("link",{name:"Open publication receipt"}).count(),0);
    const geometry=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,win:innerWidth}));
    assert.ok(geometry.doc<=geometry.win+1,JSON.stringify(geometry));
    const panel=page.getByRole("tabpanel",{name:"Agent content"});
    for(const name of ["All","Draft","Posted","Refresh"]){
      const box=await panel.getByRole("button",{name,exact:true}).boundingBox();
      assert.ok(box.height>=43, width+" "+name+" "+JSON.stringify(box));
    }
    await panel.getByRole("button",{name:"Draft",exact:true}).click();
    await page.getByText(draft.title,{exact:true}).waitFor();
    assert.equal(await page.getByText(posted.title,{exact:true}).count(),0);
    await panel.getByRole("button",{name:"Posted",exact:true}).click();
    await page.getByText(posted.title,{exact:true}).waitFor();
    await page.evaluate(()=>sessionStorage.setItem("fixture-mode","error"));
    await panel.getByRole("button",{name:"Refresh",exact:true}).click();
    await panel.getByRole("alert").waitFor();
    assert.equal(await page.getByText(posted.title,{exact:true}).count(),0);
    await page.evaluate(()=>sessionStorage.setItem("fixture-mode","empty"));
    await panel.getByRole("button",{name:"Try again",exact:true}).click();
    await page.getByText("No matching saved content",{exact:true}).waitFor();
    await page.evaluate(()=>sessionStorage.setItem("fixture-mode","ready"));
    await panel.getByRole("button",{name:"All",exact:true}).click();
    await page.getByText(draft.title,{exact:true}).waitFor();
    await page.getByText(posted.title,{exact:true}).waitFor();
    await page.waitForFunction(isFullyPainted,headingHandle,{timeout:3000});
    await heading.evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}));
    await page.screenshot({path:join(tmpdir(),`m7-fixed-${width}-${theme}-${reducedMotion}.png`)});
    await headingHandle.dispose();
    const postLink=panel.getByRole("link",{name:"Open verified external post"});
    await postLink.evaluate(e=>e.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
    const linkUnobscured=await postLink.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});
    assert.ok(linkUnobscured, width+" "+theme+" external post link is obscured after scrolling");
    const before=await page.evaluate(()=>Number(sessionStorage.getItem("fixture-requests")));
    await page.evaluate(()=>sessionStorage.setItem("fixture-super-admin","false"));
    await page.reload();
    await page.getByRole("heading",{name:"Super-administrator access required"}).waitFor();
    assert.equal(await page.evaluate(()=>Number(sessionStorage.getItem("fixture-requests"))),before,"non-super-admin must not fetch inventory");
    console.log("PASS",width,theme,reducedMotion,"px: deep-link, owner authorization token, filters, refresh/error/retry, empty, denial, touch sizes and no horizontal overflow");
    await context.close();
  }
} finally { await browser.close(); }
