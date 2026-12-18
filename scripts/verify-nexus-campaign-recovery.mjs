// Real component + client transport, intercepted local fixtures only.
// No provider calls, real identity or production data. Run Vite locally
// with a synthetic publishable key and the required canonical URL first.
import assert from "node:assert/strict";
const {chromium}=await import(process.env.IFUND_PLAYWRIGHT_MODULE||"playwright");
const origin=process.env.IFUND_TEST_ORIGIN||"http://127.0.0.1:4291";
if(!["127.0.0.1","localhost"].includes(new URL(origin).hostname))throw Error("Local fixture only");
const owner="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",campaign="33333333-3333-4333-8333-333333333333";
const url=id=>origin+"/ci/fixtures/nexus-pending.html?owner="+id;
const user=id=>({id,email:"fixture@example.invalid",email_confirmed_at:"2026-12-01T00:00:00Z",aud:"authenticated",role:"authenticated"});
const jwt=id=>[Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url"),Buffer.from(JSON.stringify({sub:id,role:"authenticated",aud:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url"),"fixture"].join(".");
const session=id=>({access_token:jwt(id),refresh_token:"fixture",expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:"bearer",user:user(id)});
const browser=await chromium.launch({executablePath:process.env.IFUND_CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 for(const width of [320,390,768,1280]){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  const calls=[],rows=[],errors=[];let active=owner,mode="save-and-drop";
  await context.addInitScript(({owner,other,first,second})=>{
   const id=new URLSearchParams(location.search).get("owner");localStorage.setItem("sb-ssibsfmtodgximseeqsv-auth-token",JSON.stringify(id===other?second:first));
  },{owner,other,first:session(owner),second:session(other)});
  await context.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   const json=(data,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(data),headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}});
   if(u.origin===origin&&u.pathname==="/api/agents/team/question"){
    const body=req.postDataJSON();calls.push(body);
    assert.equal(body.agent,"nexus");assert.equal(body.campaign_id,undefined);
    if(mode==="save-and-drop"||mode==="success"){
     const result={operation:"campaign_create",campaign_id:campaign,request_id:body.request_id,status:"draft",goal_cents:2500,currency:"USD"};
     rows.push({owner_id:active,operation:"campaign_create",campaign_id:campaign,request_id:body.request_id,recorded_at:new Date().toISOString(),result});
     if(mode==="success")return json({agent:"nexus",answer:"Saved.",actions_performed:true,inference_completed:true,mcp:{tool:"campaign_create",status:"receipt_verified",specialist:"chief_of_staff"},action:{kind:"campaign_create",...result}});
    }
    return route.abort("failed");
   }
   if(u.origin===origin)return route.continue();
   if(u.hostname!=="ssibsfmtodgximseeqsv.supabase.co")return route.abort();
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}});
   if(u.pathname==="/auth/v1/user")return json(user(active));
   if(u.pathname==="/rest/v1/ifund_profiles")return json({account_status:"active",account_deletion_pending:false});
   if(u.pathname==="/rest/v1/ifund_campaigns")return json([]);
   if(u.pathname==="/rest/v1/ifund_campaign_manager_receipts"){
    assert.equal(u.searchParams.get("owner_id"),"eq."+active);
    const ref=u.searchParams.get("request_id");
    return json(rows.filter(r=>r.owner_id===active&&(!ref||ref==="eq."+r.request_id)));
   }
   return json([],200);
  });
  const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
  const open=async()=>{await page.getByText("Campaign actions and saved receipts",{exact:true}).click();await page.getByText("Recent saved receipts",{exact:true}).waitFor();};
  const fill=async(name="Private draft")=>{await page.getByLabel("Campaign title").fill(name);await page.getByLabel("Description",{exact:true}).fill("Private fixture text");await page.getByLabel("Funding goal (USD)").fill("25");};
  const submit=()=>page.getByRole("button",{name:"Ask NEXUS to create a private campaign draft"}).click();
  await page.goto(url(owner));await open();await fill();await submit();
  await page.getByText("Completion could not be confirmed.",{exact:false}).waitFor();
  assert.equal(calls.length,1);const first=calls[0].request_id;
  // Refresh, switch identity and back: a different owner cannot recover the first reference.
  active=other;await page.goto(url(other));await open();await page.getByText("No saved campaign action receipts returned.").waitFor();
  assert.equal(await page.getByRole("button",{name:"Check previous request"}).count(),0);
  active=owner;await page.goto(url(owner));await open();
  await page.getByRole("button",{name:"Check previous request"}).click();
  await page.getByText("The earlier action was saved.",{exact:false}).waitFor();
  await page.getByText("Campaign draft created",{exact:true}).waitFor();
  assert.equal(calls.length,1);
  assert.equal(await page.getByRole("button",{name:"Check previous request"}).count(),0);
  // Lost before persistence: reload and restore the same fields, never mint
  // another request reference or allow different content while unresolved.
  mode="drop";await fill("Second draft");await submit();await page.getByText("Completion could not be confirmed.",{exact:false}).waitFor();
  const second=calls[1].request_id;assert.notEqual(second,first);
  await page.reload();await open();await fill("Different draft");await submit();await page.getByText("An earlier request is unconfirmed.",{exact:false}).waitFor();assert.equal(calls.length,2);
  mode="success";await fill("Second draft");await submit();
  await page.getByRole("button",{name:"Check previous request"}).waitFor({state:"hidden"});
  assert.equal(calls.length,3);assert.equal(calls[2].request_id,second);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth),0);
  assert.deepEqual(errors,[]);
  console.log("PASS",width,"px: saved-response recovery, account isolation, different-content denial, same-reference retry, no horizontal overflow");
  await context.close();
 }
}finally{await browser.close();}
