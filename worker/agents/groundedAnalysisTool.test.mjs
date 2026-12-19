import test from "node:test";
import assert from "node:assert/strict";
import {
  GROUNDED_ANALYSIS_TOOL, detectAnalysisRequest, runGroundedAnalysis,
  groundedAnalysisInstruction, validateAnalysisCitations, analysisReceipt,
} from "./groundedAnalysisTool.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";
const html = "<html><body>" + "Ethical fundraising guidance for professionals. ".repeat(30) + "</body></html>";
const sourceFetcher = async () => new Response(html, {
  status: 200, headers: { "content-type": "text/html" },
});
const apiWith = (rows) => ({
  user: { id: OWNER },
  rest: async (method, path) => {
    assert.equal(method, "GET");
    assert.match(path, /owner_id=eq\./);
    return rows;
  },
});

test("tool schema is named and bounded", () => {
  assert.equal(GROUNDED_ANALYSIS_TOOL.name, "ifund_grounded_analysis");
  assert.equal(GROUNDED_ANALYSIS_TOOL.input_schema.additionalProperties, false);
});

test("detects the Analyze button prefix and plain analyze asks only", () => {
  assert.equal(detectAnalysisRequest(
    "Please analyze my situation and suggest specific, realistic next steps. My request: help"), true);
  assert.equal(detectAnalysisRequest("Analyze my campaign please"), true);
  assert.equal(detectAnalysisRequest("Draft my story and save it"), false);
  assert.equal(detectAnalysisRequest("How do fees work?"), false);
});

test("facts come only from the owner's verified campaign rows", async () => {
  const result = await runGroundedAnalysis({
    api: apiWith([
      { id: "a", owner_id: OWNER, title: "Real campaign", summary: "s", story: "x".repeat(500),
        category: "community", goal_amount: 2500, status: "draft",
        created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-10T00:00:00Z" },
      { id: "b", owner_id: "someone-else", title: "Not mine", goal_amount: 99999, status: "live" },
    ]),
    question: "Analyze my situation", fetcher: sourceFetcher,
  });
  assert.equal(result.state, "ready");
  assert.equal(result.facts.campaign_count, 1);
  assert.equal(result.facts.campaigns[0].title, "Real campaign");
  assert.equal(result.facts.campaigns[0].story_chars, 500);
  assert.equal(JSON.stringify(result.facts).includes("xxxx"), false);
  assert.equal(result.actions_performed, false);
  assert.ok(result.sources.length >= 1);
  assert.deepEqual(result.citations, result.sources.map((s) => s.url));
  assert.equal(result.grounding.private_data_sent_to_sources, false);
});

test("no campaigns and unavailable data are reported, never invented", async () => {
  const empty = await runGroundedAnalysis({
    api: apiWith([]), question: "Analyze my goal", fetcher: sourceFetcher,
  });
  assert.equal(empty.state, "no_campaigns");
  assert.equal(empty.facts.campaign_count, 0);
  const down = await runGroundedAnalysis({
    api: { user: { id: OWNER }, rest: async () => { throw Error("down"); } },
    question: "Analyze my goal",
    fetcher: async () => { throw Error("offline"); },
  });
  assert.equal(down.state, "data_unavailable");
  assert.equal(down.facts.campaign_count, null);
  assert.deepEqual(down.sources, []);
  assert.match(groundedAnalysisInstruction(down).instruction, /never invent/);
});

test("invented citation URLs are stripped, tool citations survive", async () => {
  const result = await runGroundedAnalysis({
    api: apiWith([]), question: "Analyze my situation", fetcher: sourceFetcher,
  });
  const allowed = result.citations[0];
  const cleaned = validateAnalysisCitations(
    "See " + allowed + " and https://invented.example/study for proof.", result);
  assert.ok(cleaned.includes(allowed));
  assert.equal(cleaned.includes("invented.example"), false);
  const receipt = analysisReceipt(result);
  assert.equal(receipt.tool, "ifund_grounded_analysis");
  assert.equal(receipt.sources[0].url, allowed);
  assert.equal("excerpt" in receipt.sources[0], false);
});

test("analysis distinguishes a truncated sample, missing scope and verified funding",async()=>{
 const id="22222222-2222-4222-8222-222222222222";
 const rows=Array.from({length:11},(_,i)=>({id:i===0?id:String(i),owner_id:OWNER,status:i===0?"active":"draft",goal_amount:i===0?500:null,summary:"",story:"",cover_image_url:""}));
 const api={...apiWith(rows),rpc:async(name,body)=>{
   assert.equal(name,"ifund_public_campaign_funding_totals");assert.deepEqual(body.p_campaign_ids,[id]);
   return [{campaign_id:id,raised_amount:"125.00",donor_count:3}];
 }};
 const result=await runGroundedAnalysis({api,question:"Analyze my progress",fetcher:sourceFetcher});
 assert.equal(result.facts.sample_truncated,true);
 assert.equal(result.facts.campaign_count,10);
 assert.equal(result.facts.campaigns[0].goal_progress_percent,25);
 assert.equal(result.facts.campaigns[0].verified_gift_count,3);
 assert.equal(result.facts.campaigns[1].goal_amount_usd,null);
 assert.equal(result.facts.campaigns[1].verified_raised_usd,null);
 const missing=await runGroundedAnalysis({api:apiWith([{...rows[0],id:"wrong"}]),question:"Analyze my campaign",campaignId:id,fetcher:sourceFetcher});
 assert.equal(missing.state,"data_unavailable");
 assert.equal(missing.facts.scope_unavailable,true);
 assert.equal(missing.facts.campaign_count,null);
 assert.equal(validateAnalysisCitations("See [1] and [99].",result).includes("[99]"),false);
});
