// P0 honesty repairs 2026-12-20 (agent-generation frontend audit):
// outline fallback must never be sold as AI writing, the donation-page
// text builder must not overpromise "Generate", and stale Eclipse /
// eligibility / health-release copy must match reality.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isOutlineResult,
  writingDisclosure,
  OUTLINE_DISCLOSURE,
  AI_SUGGESTION_DISCLOSURE,
} from "../src/lib/writingAssistance.mjs";
import { draftFromText } from "../src/lib/donationPage.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("outline signal wins over any AI labelling", () => {
  // Whole-draft shape: assistance kept, ai_inference dropped.
  assert.equal(isOutlineResult({ assistance: "outline" }), true);
  assert.equal(isOutlineResult({ assistance: "assisted" }), false);
  // Per-field shape: both fields present.
  assert.equal(isOutlineResult({ assistance: "outline", ai_inference: false }), true);
  assert.equal(isOutlineResult({ assistance: "assisted", ai_inference: true }), false);
  // No proof of inference is never labelled AI.
  assert.equal(isOutlineResult({ assistance: "assisted", ai_inference: false }), true);
  assert.match(OUTLINE_DISCLOSURE, /Free outline — AI writing wasn't available/);
  assert.equal(writingDisclosure({ assistance: "outline" }), OUTLINE_DISCLOSURE);
  assert.equal(writingDisclosure({ assistance: "assisted", ai_inference: true }), AI_SUGGESTION_DISCLOSURE);
});

test("CreateCampaign labels the free outline wherever it is presented", () => {
  const page = read("../src/pages/CreateCampaign.jsx");
  assert.match(page, /isOutlineResult\(suggestions\)\?"Review your free outline":"Review AI suggestions"/);
  assert.match(page, /writingDisclosure\(suggestions\)/);
  assert.match(page, /isOutlineResult\(suggestions\)\?"Use this outline":"Use suggested story"/);
  assert.match(page, /part of the free outline/);
  // Only a real AI result counts as an AI creation.
  assert.match(page, /result\?\.assistance==="assisted"\)window\.dispatchEvent\(new Event\("ifund-ai-creation-completed"\)\)/);
});

test("FieldAiControls carries assistance into the proposal label", () => {
  const controls = read("../src/components/campaigns/FieldAiControls.jsx");
  assert.match(controls, /assistance: result\?\.assistance/);
  assert.match(controls, /ai_inference: result\?\.ai_inference/);
  assert.match(controls, /Free outline \$\{fieldLabel\.toLowerCase\(\)\}/);
  assert.match(controls, /writingDisclosure\(proposal\)/);
});

test("donation text mode is honestly a no-AI builder with optional AI polish", () => {
  const page = read("../src/pages/GenerateDonationPage.jsx");
  assert.match(page, /Build draft from my text/);
  assert.match(page, /no AI is used and nothing is added/);
  assert.doesNotMatch(page, /Generate my donation page|Generate from my page|Generate your donation page/);
  // Polish reuses the authenticated campaign-preview route and is a
  // reviewable proposal with outline honesty, never an overwrite.
  assert.match(page, /requestCampaignDraft\(authClient\(\)/);
  assert.match(page, /writingDisclosure\(polish\)/);
  assert.match(page, /Use this outline/);
  assert.match(page, /Use polished version/);
  assert.match(page, /Your draft is unchanged/);
  const draft = draftFromText("Help stock the neighborhood pantry with pet food for local families this winter.");
  assert.match(draft.provenance, /no AI was used/);
});

test("stale copy: Eclipse doc/card, grounded comment, eligibility, release", () => {
  const doc = read("../../../docs/integrations/ECLIPSE_STUDIO_GEMINI_FIREBASE.md");
  assert.doesNotMatch(doc, /Next slice|decision owed|joins the studio generator next/);
  assert.match(doc, /downgraded to Spark \(free\) on 2026-12-20/);
  assert.match(doc, /Gemini image models are BYOK-only/);
  assert.match(doc, /Cloudflare Workers AI \(FLUX\)/);

  const card = read("../src/components/media/EclipseGeminiCard.jsx");
  assert.doesNotMatch(card, /next slice/);
  assert.match(card, /Gemini image models are BYOK-only \(platform free-tier limit 0\)/);

  const grounded = read("../src/lib/groundedAnalysisApply.mjs");
  assert.doesNotMatch(grounded, /until that lands/);
  assert.match(grounded, /landed 2026-12-18/);

  const story = read("../src/pages/StoryAgent.jsx");
  assert.doesNotMatch(story, /requires an eligible AI plan/);
  assert.match(story, /a paid plan is\s+not required/);
  const team = read("../src/pages/AgentsTeam.jsx");
  assert.match(team, /a paid plan is not required — AI writing comes with the free AI allowance, a trial, or an eligible plan/);

  const meta = read("../../../worker/agents/workerMeta.js");
  assert.match(meta, /IFUND_WORKER_RELEASE = "2026\.12\.20-agent-gen-repair"/);
});
