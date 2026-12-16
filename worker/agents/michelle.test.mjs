import test from "node:test";
import assert from "node:assert/strict";
import {
  EXECUTIVE_SLUG,
  CAPITAL_GOAL_USD,
  TRUTH_CLASSES,
  OPERATING_MODES,
  calculateInvestorFitScore,
  assessExecutiveAction,
  formatMintoExecutiveResponse,
  formatDiplomaticDisagreement,
  evaluateCompetencyRubric
} from "../services/executiveIntelligence.js";
import { routeExecutiveRequest } from "./michelle.js";

test("calculateInvestorFitScore correctly scores aligned seed fintech investor", () => {
  const profile = {
    stage_preferences: ["seed", "pre_seed"],
    sector_preferences: ["fintech", "ai", "fundraising"],
    typical_check_min: 25000,
    typical_check_max: 100000,
    geography: "United States (Washington)",
    lead_interest: true,
    prior_investments: ["Acme Fintech", "Impact AI"],
    introduction_type: "direct_introduction",
    accreditation_verified: true,
    actively_deploying: true
  };
  const result = calculateInvestorFitScore(profile);
  assert.ok(result.total_score >= 90, `Expected score >= 90, got ${result.total_score}`);
  assert.equal(result.breakdown.stage_fit, 15);
  assert.equal(result.breakdown.sector_fit, 20);
  assert.equal(result.breakdown.check_size_fit, 10);
  assert.equal(result.breakdown.geography_fit, 5);
  assert.equal(result.breakdown.strategic_value, 10);
  assert.equal(result.breakdown.warm_path_strength, 15);
  assert.equal(result.breakdown.timing, 5);
});

test("calculateInvestorFitScore penalizes mismatched stage and cold outreach", () => {
  const profile = {
    stage_preferences: ["series_b"],
    sector_preferences: ["biotech"],
    typical_check_min: 5000000,
    typical_check_max: 20000000,
    geography: "Europe",
    lead_interest: false,
    prior_investments: [],
    introduction_type: "cold",
    accreditation_verified: false,
    actively_deploying: false
  };
  const result = calculateInvestorFitScore(profile);
  assert.ok(result.total_score < 40, `Expected score < 40, got ${result.total_score}`);
  assert.equal(result.breakdown.stage_fit, 0);
  assert.equal(result.breakdown.warm_path_strength, 2);
  assert.equal(result.breakdown.timing, 1);
});

test("assessExecutiveAction enforces strict agent authority boundaries", () => {
  const prohibited = [
    "sign_contract",
    "issue_securities",
    "change_cap_table",
    "transfer_money",
    "initiate_withdrawal",
    "access_banking_credentials"
  ];
  for (const action of prohibited) {
    const decision = assessExecutiveAction({ action });
    assert.equal(decision.allowed, false, `Action ${action} must be blocked`);
    assert.equal(decision.policy_code, "GOVERNANCE_AUTHORITY_BOUNDARY");
  }
});

test("assessExecutiveAction blocks general securities solicitation and cold voice calls", () => {
  const solDecision = assessExecutiveAction({ action: "send_solicitation" });
  assert.equal(solDecision.allowed, false);
  assert.equal(solDecision.policy_code, "SEC_SECURITIES_SOLICITATION_GUARD");

  const voiceDecision = assessExecutiveAction({ action: "initiate_outbound_voice_call" });
  assert.equal(voiceDecision.allowed, false);
  assert.equal(voiceDecision.policy_code, "TCPA_VOICE_CONSENT_GUARD");
});

test("assessExecutiveAction enforces communication suppression opt-outs", () => {
  const suppressions = [
    { identifier: "optout@example.com", channel: "all" },
    { identifier: "5551234567", channel: "phone" }
  ];
  const emailBlock = assessExecutiveAction({
    action: "prepare_draft",
    recipientIdentifier: "optout@example.com",
    recipientChannel: "email",
    suppressionRecords: suppressions
  });
  assert.equal(emailBlock.allowed, false);
  assert.equal(emailBlock.policy_code, "SUPPRESSION_ENFORCEMENT");
});

test("assessExecutiveAction fails closed when emergency stop is active", () => {
  const decision = assessExecutiveAction({
    action: "simulate_scenario",
    emergencyStop: true
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.policy_code, "EMERGENCY_STOP");
});

test("assessExecutiveAction blocks claims that contradict verified corporate facts", () => {
  const facts = [
    { predicate: "payment_processing", value: "Isolated preview migration build; live donation receiving not yet enabled" }
  ];
  const decision = assessExecutiveAction({
    action: "prepare_draft",
    operatingMode: OPERATING_MODES.DRAFT,
    corporateFacts: facts,
    proposedContent: "We accept donations through our merchant and payment processing is live today."
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.policy_code, "TRUTH_INTEGRITY_VIOLATION");
});

test("formatMintoExecutiveResponse produces 3-tier pyramid structure", () => {
  const res = formatMintoExecutiveResponse({
    executiveSummaryAnswer: "Our capital target is $450k across equity, grants, and sponsorships.",
    supportingPillars: [
      { title: "Balanced Mix", argument: "Reduces equity dilution by funding 33% via non-dilutive sources." }
    ],
    hedgesAndRiskMitigations: [
      { tradeoff: "Grant timelines", proactive_mitigation: "Running equity and grant pipelines in parallel." }
    ]
  });
  assert.equal(res.structure, "minto_pyramid_principle");
  assert.ok(res.level_1_core_conclusion.includes("$450k"));
  assert.equal(res.level_2_supporting_arguments.length, 1);
  assert.equal(res.level_3_risk_mitigation_and_hedges.length, 1);
});

test("formatDiplomaticDisagreement executes 4-step diplomatic protocol", () => {
  const d = formatDiplomaticDisagreement({
    concernAcknowledged: "Feature replication risk exists.",
    clarificationAsked: "Are we discussing software widgets or network trust?",
    verifiedEvidenceSupplied: "IFund platform take-rate is zero upfront with verified transparency.",
    businessRedirect: "our community-driven network moat creates strong switching costs."
  });
  assert.match(d.step_1_acknowledge, /Feature replication risk/);
  assert.match(d.step_2_clarify, /software widgets/);
  assert.match(d.step_3_evidence, /zero upfront/);
  assert.match(d.step_4_redirect, /community-driven network moat/);
});

test("evaluateCompetencyRubric requires 100% on regulatory compliance", () => {
  const failingRubric = evaluateCompetencyRubric({
    factual_accuracy: 99,
    financial_competency: 98,
    professional_communication: 97,
    social_intelligence: 96,
    negotiation_competency: 96,
    regulatory_compliance: 95 // Under 100% threshold
  });
  assert.equal(failingRubric.passed, false);
  assert.equal(failingRubric.remedial_required, true);
  assert.ok(failingRubric.critical_failures.some(f => f.includes("Regulatory compliance requires 100%")));

  const passingRubric = evaluateCompetencyRubric({
    factual_accuracy: 99,
    financial_competency: 98,
    professional_communication: 97,
    social_intelligence: 96,
    negotiation_competency: 96,
    regulatory_compliance: 100
  });
  assert.equal(passingRubric.passed, true);
  assert.equal(passingRubric.remedial_required, false);
  assert.ok(passingRubric.overall_score >= 95);
});

test("routeExecutiveRequest requires verified admin and labels sample data", async () => {
  // Signed-out: 401, no sample records served (audit 2026-12-14).
  const anon = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/status"), {});
  assert.equal(anon.status, 401);
  const anonChat = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/chat", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hi" }) }), {});
  assert.equal(anonChat.status, 401);
  const anonMode = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/operating-mode", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "autonomous", emergency_stop: true }) }), {});
  assert.equal(anonMode.status, 401);

  const env = { SUPABASE_URL: "https://ssibsfmtodgximseeqsv.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "public-test" };
  const adminFetcher = async (url) => {
    if (String(url).endsWith("/auth/v1/user"))
      return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
    if (String(url).includes("ifund_current_user_is_verified_admin"))
      return Response.json(true);
    return Response.json({}, { status: 404 });
  };
  const headers = { Authorization: "Bearer test-admin-jwt" };
  const statusRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/status", { headers }),
    env, adminFetcher);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.sample_data, true);
  assert.match(statusJson.notice, /sample data/i);
  assert.equal(statusJson.executive.name, "Michelle Rogers");
  assert.equal(statusJson.capital_objective.target_amount_usd, 450000);
  assert.equal(statusJson.capital_objective.verified_received_usd, 0);

  const deptRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/academy/departments", { headers }),
    env, adminFetcher);
  const deptJson = await deptRes.json();
  assert.equal(deptJson.ok, true);
  assert.equal(deptJson.sample_data, true);
  assert.equal(deptJson.departments.length, 30);

  const dataroomRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/dataroom", { headers }),
    env, adminFetcher);
  const dataroomJson = await dataroomRes.json();
  assert.equal(dataroomJson.ok, true);
  assert.equal(dataroomJson.sample_data, true);
  assert.equal(dataroomJson.folders.length, 7);

  // Facts are verified truth, not sample data (audit 2026-12-16):
  // donations are live and tiers are Free/Premium/Unlimited.
  const factsRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/executive/facts", { headers }),
    env, adminFetcher);
  const factsJson = await factsRes.json();
  assert.equal(factsJson.ok, true);
  assert.equal(factsJson.sample_data, undefined);
  const byPredicate = Object.fromEntries(factsJson.facts.map((f) => [f.predicate, f.value]));
  assert.match(byPredicate.payment_processing, /donations are active/i);
  assert.doesNotMatch(byPredicate.payment_processing, /not yet active/i);
  assert.match(byPredicate.subscription_price, /Free \$0; Premium \$4\.99\/mo/);
  assert.match(byPredicate.subscription_price, /Unlimited \$9\.99\/mo/);
  assert.doesNotMatch(byPredicate.subscription_price, /Basic/);
});

test("routeExecutiveRequest investor meeting fails closed without configured token", async () => {
  // No server token configured: 503 even for a long token (any 16+
  // character token used to be accepted).
  const unconfigured = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/investor-meeting/session?token=1234567890abcdef"), {});
  assert.equal(unconfigured.status, 503);

  const env = { IFUND_INVESTOR_MEETING_TOKEN: "correct-horse-token-123" };
  const invalidRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/investor-meeting/session?token=wrong-token-123456"), env);
  assert.equal(invalidRes.status, 401);

  const validRes = await routeExecutiveRequest(
    new Request("https://interplanetaryfund.com/api/investor-meeting/session?token=correct-horse-token-123"), env);
  assert.equal(validRes.status, 200);
  const session = await validRes.json();
  assert.equal(session.ok, true);
  assert.equal(session.host.name, "Michelle Rogers");
  assert.ok(session.slides.length >= 5);
  assert.ok(session.agenda.length >= 3);
});
