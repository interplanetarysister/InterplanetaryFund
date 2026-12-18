import test from "node:test";
import assert from "node:assert/strict";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement} from "react";
import {MemoryRouter} from "react-router-dom";
import {loadComponent} from "./helpers/render.js";
const id="22222222-2222-4222-8222-222222222222";
let Card;
test.before(async()=>{Card=(await loadComponent("src/components/agents/AgentActionReceiptCard.jsx")).default;});
const render=props=>renderToStaticMarkup(createElement(MemoryRouter,null,createElement(Card,props)));
test("verified private funding card distinguishes reported funds from payments and links to owned workspace",()=>{
 const html=render({mcp:{tool:"campaign_record_funding",status:"receipt_verified",campaign_id:id,funding_id:id,amount_cents:1234}});
 assert.match(html,/USD 12.34/);assert.match(html,/owner-reported, not a processed payment/);
 assert.match(html,new RegExp('href="/workspace/campaign/'+id+'"'));assert.doesNotMatch(html,/href="\/campaign\//);
});
test("unconfirmed action renders recovery guidance without a success badge or link",()=>{
 const html=render({mcp:{tool:"campaign_create",status:"not_confirmed"}});
 assert.match(html,/Completion not confirmed/);assert.match(html,/Review your saved work/);
 assert.doesNotMatch(html,/Campaign draft created|<a /);
});
test("verified private saved work renders the exact approved receipt link",()=>{
 const html=render({mcp:{tool:"manageAgentContentDraft",status:"receipt_verified"},action:{receipt_path:"/agents?saved="+id+"#saved-work"}});
 assert.match(html,/Content saved for review/);assert.ok(html.includes('href="/agents?saved='+id+'#saved-work"'));
});
