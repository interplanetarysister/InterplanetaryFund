import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectionStatus, fetchProviderReadiness, selectedConnectionPlatform } from "../src/lib/connectionCatalog.mjs";
import { applyableRecommendation, applyGroundedRecommendation, GROUNDED_APPLY_KIND } from "../src/lib/groundedAnalysisApply.mjs";
import { buildAnalysisReport } from "../src/lib/campaignAnalysisReport.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");

// Defect 6: one honest status source for Connections + analysis Groups.
test("connection status distinguishes connected / available / not set up", () => {
  const facebook = selectedConnectionPlatform("facebook");
  const instagram = selectedConnectionPlatform("instagram");
  const linkedin = selectedConnectionPlatform("linkedin");
  const slack = selectedConnectionPlatform("slack");
  const discord = selectedConnectionPlatform("discord");
  // Live readiness: LinkedIn+Slack configured, Meta/Discord not.
  const providerReady = { linkedin: true, slack: true, facebook_pages: false, instagram: false, discord: false };
  assert.equal(connectionStatus(facebook, { providerReady }).label, "Secure sign-in not set up yet");
  assert.equal(connectionStatus(facebook, { providerReady }).canConnect, false);
  assert.equal(connectionStatus(instagram, { providerReady }).state, "not_set_up");
  assert.equal(connectionStatus(discord, { providerReady }).state, "not_set_up");
  assert.equal(connectionStatus(linkedin, { providerReady }).label, "Available to connect");
  assert.equal(connectionStatus(linkedin, { providerReady }).canConnect, true);
  // Slack is only Connected with a verified live record; configured-but-
  // not-connected (e.g. after an encryption-key rotation) is Available.
  assert.equal(connectionStatus(slack, { providerReady, connected: false }).label, "Available to connect");
  assert.equal(connectionStatus(slack, { providerReady, connected: true }).label, "Connected");
  // Runtime gate off or readiness unverified never reads as connectable.
  assert.equal(connectionStatus(linkedin, { providerReady, runtimeReady: false }).state, "not_set_up");
  assert.equal(connectionStatus(linkedin, { providerReady, readinessKnown: false }).state, "checking");
  // Link/guide shortcuts are available but never claim secure sign-in.
  const gofundme = connectionStatus(selectedConnectionPlatform("gofundme"), { providerReady });
  assert.equal(gofundme.state, "available");
  assert.match(gofundme.detail, /not a secure sign-in/);
});

test("fetchProviderReadiness reports unknown honestly, disabled as known-off", async () => {
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: "t" } }, error: null }) } };
  const ok = await fetchProviderReadiness(client, async () => ({
    ok: true, json: async () => ({ enabled: true, providers: { linkedin: true }, runtime_ready: true }),
  }));
  assert.deepEqual(ok, { readinessKnown: true, providers: { linkedin: true }, runtimeReady: true });
  const off = await fetchProviderReadiness(client, async () => ({
    ok: true, json: async () => ({ enabled: false, providers: { linkedin: true } }),
  }));
  assert.equal(off.readinessKnown, true);
  assert.deepEqual(off.providers, {});
  const failed = await fetchProviderReadiness(client, async () => { throw Error("down"); });
  assert.equal(failed.readinessKnown, false);
});

test("both surfaces render the shared status, not their own wording", () => {
  const connections = read("../src/pages/Connections.jsx");
  const analysis = read("../src/pages/CampaignAnalysis.jsx");
  assert.match(connections, /connectionStatus\(platform, \{/);
  assert.match(connections, /status\.shortLabel/);
  assert.match(connections, />Available to connect</);
  assert.match(connections, />Secure sign-in not set up yet</);
  assert.doesNotMatch(connections, /Available to add/);
  assert.match(analysis, /fetchProviderReadiness\(client\)/);
  assert.match(analysis, /connectionStatus\(platform, \{/);
  assert.match(analysis, /\{status\.label\}/);
  assert.doesNotMatch(analysis, /connectionCapabilityReadiness/);
});

// Defect 3-UI: Apply only with a concrete value, verified receipt only.
test("applyable only for concrete values inside backend limits", () => {
  assert.deepEqual(applyableRecommendation({ applyField: "summary", suggestedValue: " New summary. " }),
    { field: "summary", value: "New summary." });
  assert.equal(applyableRecommendation({ applyField: "summary", suggestedValue: "" }), null);
  assert.equal(applyableRecommendation({ suggestedValue: "x" }), null);
  assert.equal(applyableRecommendation({ applyField: "status", suggestedValue: "active" }), null);
  assert.equal(applyableRecommendation({ applyField: "story", suggestedValue: "too short" }), null);
  assert.equal(applyableRecommendation({ applyField: "title", suggestedValue: "x".repeat(121) }), null);
  assert.deepEqual(applyableRecommendation({ applyField: "goal_amount", suggestedValue: 500 }),
    { field: "goal_amount", value: 500 });
});

test("report attaches suggested values only to deterministic fixes", () => {
  const report = buildAnalysisReport({
    id: "11111111-1111-4111-8111-111111111111", status: "draft",
    title: "Help our kitchen", summary: "We serve neighbors every week",
    story: "Our kitchen serves neighbors. ".repeat(40), goal_amount: 100,
  });
  const summary = report.fixFirst.findings.find(f => f.id === "summary_punctuation");
  assert.equal(summary.applyField, "summary");
  assert.equal(summary.suggestedValue, "We serve neighbors every week.");
  for (const finding of report.fixFirst.findings)
    if (!["summary_punctuation", "story_punctuation", "title_spacing", "summary_redundancy",
      "story_redundancy", "repeated_sentences", "story_terminal_punctuation",
      "excess_punctuation", "multiple_spaces"].includes(finding.id))
      assert.equal(finding.suggestedValue, undefined, finding.id);
});

function fakeClient(ownerId) {
  return { auth: {
    getUser: async () => ({ data: { user: { id: ownerId } }, error: null }),
    getSession: async () => ({ data: { session: { user: { id: ownerId }, access_token: "tok" } }, error: null }),
  } };
}

test("apply posts the structured action and requires a verified receipt", async () => {
  let sent;
  const fetcher = async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ action: {
      kind: GROUNDED_APPLY_KIND, applied: true, verified: true,
      campaign_id: "camp-1", field: "summary" } }) };
  };
  const out = await applyGroundedRecommendation(fakeClient("owner-1"), {
    ownerId: "owner-1", campaignId: "camp-1", field: "summary", value: "New summary.", fetcher,
  });
  assert.equal(out.verified, true);
  assert.equal(sent.url, "/api/agents/team/question");
  // Title/summary/goal use the question form the existing endpoint parses
  // (strict body-key allowlist); no structured action key is sent.
  assert.equal(sent.body.action, undefined);
  assert.match(sent.body.question, /Apply the analysis recommendation for campaign camp-1: set the summary to "New summary\."/);
  // Story values cannot travel the text parser (600-char cap vs 1000-char
  // minimum), so they go as the structured action for backend routing.
  let storySent;
  await applyGroundedRecommendation(fakeClient("owner-1"), {
    ownerId: "owner-1", campaignId: "camp-1", field: "story", value: "x".repeat(1100),
    fetcher: async (url, options) => { storySent = JSON.parse(options.body);
      return { ok: true, json: async () => ({ action: { kind: GROUNDED_APPLY_KIND,
        applied: true, verified: true, campaign_id: "camp-1", field: "story" } }) }; },
  });
  assert.deepEqual(storySent.action, { kind: GROUNDED_APPLY_KIND,
    campaign_id: "camp-1", field: "story", value: "x".repeat(1100) });
  // A plain chat answer (backend not routing the action yet) is not a save.
  await assert.rejects(() => applyGroundedRecommendation(fakeClient("owner-1"), {
    ownerId: "owner-1", campaignId: "camp-1", field: "summary", value: "New summary.",
    fetcher: async () => ({ ok: true, json: async () => ({ answer: "Done!", actions_performed: true }) }),
  }), /could not be verified/);
  // Non-owner session never sends.
  let called = false;
  await assert.rejects(() => applyGroundedRecommendation(fakeClient("someone-else"), {
    ownerId: "owner-1", campaignId: "camp-1", field: "summary", value: "New summary.",
    fetcher: async () => { called = true; },
  }), /account changed/);
  assert.equal(called, false);
});

test("analysis UI wires Apply states, owner/draft gate, and reanalyze", () => {
  const page = read("../src/pages/CampaignAnalysis.jsx");
  assert.match(page, /applyGroundedRecommendation\(authClient\(\)/);
  assert.match(page, /state\.subject\?\.owner_id === state\.ownerId && state\.subject\?\.status === "draft"/);
  assert.match(page, /Applying…/);
  assert.match(page, /Applied — verified saved\./);
  assert.match(page, /await load\(true\)/);
  assert.match(page, /Preview suggested/);
  assert.match(page, /Open the relevant field/);
});
