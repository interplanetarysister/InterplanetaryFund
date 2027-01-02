import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import CampaignDonationDialog from "../../src/components/payments/CampaignDonationDialog.jsx";

// All provider/API activity is synthetic. No PayPal, Google, Supabase,
// or financial network request can leave this fixture.
const originalTimeout = window.setTimeout.bind(window);
window.setTimeout=(callback,delay,...args)=>originalTimeout(callback,delay===15000?120:delay===180000?400:delay,...args);
const wait=ms=>new Promise(resolve=>originalTimeout(resolve,ms));
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const until=async (predicate,message)=>{
  for(let i=0;i<100;i++){if(predicate())return;await wait(10);}
  throw Error(message);
};
let renders=0, closes=0, cardOptions, walletOptions, cardSubmitMode="success",
  apiMode="success", googleMode="success", fieldFailure=false, resolveLateOrder, orders=[], captures=[], sequence=0, paid=0;
const fields=[];
const cardField=name=>({
  render(host){renders++;if(fieldFailure&&name==="expiry")return Promise.reject(Error("synthetic render failure"));const marker=document.createElement("span");marker.dataset.field=name;host.append(marker);fields.push(marker);return Promise.resolve();},
  close(){closes++;return Promise.resolve();}
});
window.google={payments:{api:{PaymentsClient:class {
  constructor(options){this.options=options;}
  async isReadyToPay(){return {result:true};}
  createButton({onClick}){const button=document.createElement("button");button.textContent="Synthetic Google Pay";button.addEventListener("click",onClick);return button;}
  loadPaymentData(){return this.options.paymentDataCallbacks.onPaymentAuthorized({paymentMethodData:{synthetic:true}});}
}}}};
window.paypal={
  Googlepay(){return {config:async()=>({allowedPaymentMethods:[{}],merchantInfo:{},countryCode:"US"}),
    confirmOrder:async()=>{if(googleMode==="hang")return new Promise(()=>{});if(googleMode==="reject")throw Error("synthetic wallet failure");return {status:"APPROVED"};},
    initiatePayerAction:async()=>({liabilityShift:"YES"})};},
  Buttons(options){walletOptions=options;return {render(host){host.append(document.createElement("button"));return Promise.resolve();},close(){return Promise.resolve();}};},
  CardFields(options){cardOptions=options;return {isEligible:()=>true,NumberField:()=>cardField("number"),ExpiryField:()=>cardField("expiry"),CVVField:()=>cardField("cvv"),
    getState:async()=>({isFormValid:true}),
    async submit(){
      if(cardSubmitMode==="hang")return new Promise(()=>{});
      const orderID=await options.createOrder();
      return options.onApprove({orderID});
    }};},
};
const append=document.head.appendChild.bind(document.head);
document.head.appendChild=node=>{
  if(node.tagName==="SCRIPT"&&node.src.includes("paypal.com/sdk/js")){
    queueMicrotask(()=>node.onload?.());return node;
  }
  if(node.tagName==="SCRIPT"&&node.src.includes("pay.google.com/")){
    queueMicrotask(()=>node.onerror?.());return node;
  }
  return append(node);
};
window.fetch=async (url,opts={})=>{
  const path=String(url);
  const json=data=>new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});
  if(path==="/api/payments/config")return json({environment:"live",client_id:"synthetic-id",processing_fee:{percent:2.89,fixed_cents:29}});
  if(path==="/api/payments/create-order"){
    const data=JSON.parse(opts.body); orders.push(data);
    if(apiMode==="order-hang")return new Promise(resolve=>{resolveLateOrder=()=>resolve(json({id:"late-order",checkout_token:data.checkout_token,environment:"live",amount_cents:data.gift_cents+data.optional_support_cents+data.cover_tip_cents,fee_cents:data.cover_tip_cents,gift_cents:data.gift_cents,optional_support_cents:data.optional_support_cents}));});
    return json({id:"fixture-"+(++sequence),checkout_token:data.checkout_token,environment:"live",amount_cents:data.gift_cents+data.optional_support_cents+data.cover_tip_cents,fee_cents:data.cover_tip_cents,cover_tip_cents:data.cover_tip_cents,gift_cents:data.gift_cents,optional_support_cents:data.optional_support_cents});
  }
  if(path==="/api/payments/capture-order"){
    captures.push(JSON.parse(opts.body));
    if(apiMode==="capture-hang")return new Promise(()=>{});
    return json({ok:true,status:"captured",donation_id:"synthetic-only"});
  }
  throw Error("Unexpected external fetch "+path);
};
const root=createRoot(document.querySelector("#app"));
let setOpen, setCampaign;
function App(){
  const [open,changeOpen]=useState(true),[id,changeCampaign]=useState("synthetic-1");
  setOpen=changeOpen;setCampaign=changeCampaign;
  return <MemoryRouter><CampaignDonationDialog key={id} campaign={{id,status:"active",title:"Synthetic fixture "+id}} open={open} onOpenChange={changeOpen} onPaid={()=>paid++}/></MemoryRouter>;
}
const confirm=()=>[...document.querySelectorAll("button")].find(x=>x.textContent.includes("Confirm card payment"));
const button=text=>[...document.querySelectorAll("button")].find(x=>x.textContent.trim()===text);
const ready=async(id)=>{
  if(id)await until(()=>document.body.textContent.includes("Synthetic fixture "+id),"expected campaign did not render");
  await until(()=>document.querySelectorAll("[data-field]").length===3&&confirm(),"hosted fields never loaded");
  assert(confirm().disabled,"confirmation enabled without provider validity");
  cardOptions.inputEvents.onChange({isFormValid:true});
  await until(()=>confirm()&&!confirm().disabled,"valid card fields did not enable confirmation "+(id||"reload")+"; "+document.body.textContent.slice(-260));
};
async function run(){
  root.render(<App/>);
  await ready("synthetic-1");
  const initialRenders=renders;
  const giftButton=button("$50");assert(giftButton,"missing amount chip");giftButton.click();
  await until(()=>document.body.textContent.includes("$50.00"),"quote did not update");
  assert(renders===initialRenders,"quote rerendered hosted fields");
  confirm().click();
  await until(()=>paid===1,"synthetic capture not verified");
  assert(orders.length===1&&orders[0].gift_cents===5000,"order used stale quote");
  assert(captures.length===1,"capture duplicated");
  setOpen(false);await until(()=>closes===3,"provider field cleanup did not run");
  // New dialog after a known verified result.
  setCampaign("synthetic-2");setOpen(true);await ready("synthetic-2");
  cardSubmitMode="hang";const stale=cardOptions;confirm().click();
  await until(()=>renders>=initialRenders+6,"stalled pre-order submit did not recover");
  let rejected=false;try{await stale.createOrder();}catch(_){rejected=true;}
  assert(rejected&&orders.length===1,"stale callback created another payment");
  cardSubmitMode="success";await ready();apiMode="order-hang";confirm().click();
  await until(()=>document.body.textContent.includes("Check your payment status"),"order timeout trapped checkout");
  assert(orders.length===2&&captures.length===1,"unexpected capture on order timeout");
  assert(!confirm(),"confirmation remained accessible in uncertain state");
  resolveLateOrder();await wait(50);assert(!confirm()&&captures.length===1,"late order response reopened payment");
  button("Close checkout").click();await until(()=>!document.body.textContent.includes("Check your payment status"),"uncertain dialog could not close");
  setOpen(true);await until(()=>document.body.textContent.includes("Check your payment status"),"uncertain state was lost on reopen");
  assert(!confirm()&&orders.length===2,"reopen allowed another payment");
  // Separate synthetic campaign to exercise a stalled capture independently.
  setCampaign("synthetic-3");await ready("synthetic-3");apiMode="capture-hang";confirm().click();
  await until(()=>document.body.textContent.includes("Check your payment status"),"capture timeout trapped checkout");
  assert(paid===1&&captures.length===2&&!confirm(),"unverified capture reported success or permitted retry");
  // A partial provider failure cannot unlock card submission or remove wallet.
  apiMode="success";fieldFailure=true;setCampaign("synthetic-4");
  await until(()=>document.body.textContent.includes("Expiration field could not load"),"partial field failure was not reported");
  assert(!confirm(),"partial fields exposed card confirmation");
  assert(document.querySelector('[aria-label="Eligible PayPal payment buttons"] button'),"wallet disappeared with failed card field");
  fieldFailure=false;button("Reload secure checkout").click();await ready();
  const first=walletOptions.createOrder(),second=walletOptions.createOrder();
  const concurrent=await Promise.allSettled([first,second]);
  assert(concurrent.filter(x=>x.status==="fulfilled").length===1,"parallel wallet requests both created an order");
  assert(orders.length===4,"parallel callbacks created more than one order");
  walletOptions.onCancel();await until(()=>document.querySelectorAll("[data-field]").length===3&&confirm(),"explicit cancellation did not recover");
  setCampaign("synthetic-5");await ready("synthetic-5");googleMode="reject";
  await until(()=>button("Synthetic Google Pay"),"eligible Google Pay did not render");
  button("Synthetic Google Pay").click();
  await until(()=>document.body.textContent.includes("Check your payment status"),"Google Pay provider failure did not require reconciliation");
  assert(orders.length===5&&captures.length===2&&!confirm(),"Google Pay failure captured or permitted another attempt");
  document.querySelector("#result").textContent="PASS: readiness, quote, reuse, cleanup, stale callback, order/capture timeout, late result, close/reopen, partial fields, concurrent wallet, cancellation, Google Pay interruption";
}
run().catch(e=>{document.querySelector("#result").textContent="FAIL: "+e.message;});
