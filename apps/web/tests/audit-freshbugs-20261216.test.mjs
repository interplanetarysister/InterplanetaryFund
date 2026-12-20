import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WITHDRAWAL_FEE_COPY,
  premiumTrialCopy,
} from "../src/lib/subscriptionEnrollment.mjs";

const src = (path) =>
  readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// HIGH 1: choosing a platform must merge into existing search params so
// /permissions?section=platforms keeps its section.
test("Connections choosePlatform merges params instead of replacing them", () => {
  const page = src("pages/Connections.jsx");
  assert.doesNotMatch(page, /setParams\(\{connect:platform\.id\}\)/);
  assert.match(page, /new URLSearchParams\(previous\)/);
  assert.match(page, /next\.set\("connect", platform\.id\)/);
});

// HIGH 2: a trialing subscriber must have a cancel path and see status.
test("Subscriptions cancel + Premium status include trialing", () => {
  const page = src("pages/Subscriptions.jsx");
  assert.match(
    page,
    /\["active","trialing","pending","past_due","approval_pending"\]\.includes\(status\.status\)&&!cancelStep/,
  );
  assert.match(
    page,
    /!oneTimeActive&&status&&\["active","trialing","pending","past_due","approval_pending"\]/,
  );
});

// HIGH 3: roster/dispatch/goal cards use explicit dark-panel colors in
// the always-dark AgentSidePanel (theme tokens vanish in light theme).
test("Agent cards render explicit slate colors onDark in the side panel", () => {
  const panel = src("components/agents/AgentSidePanel.jsx");
  assert.match(panel, /<AgentTeamRoster compact onDark\/>/);
  assert.match(panel, /<AgentDispatchCard dispatch=\{message\.dispatch\} onDark\/>/);
  assert.match(panel, /<GoalKnowledgeCard goalKnowledge=\{message\.goalKnowledge\} onDark\/>/);
  for (const file of [
    "components/agents/AgentTeamRoster.jsx",
    "components/agents/AgentDispatchCard.jsx",
    "components/agents/GoalKnowledgeCard.jsx",
  ]) {
    const code = src(file);
    assert.match(code, /onDark/, file);
    assert.match(code, /text-slate-300/, file);
  }
  // Light surfaces keep theme tokens by default.
  assert.match(src("components/agents/AgentTeamRoster.jsx"), /onDark = false/);
});

// HIGH 4: ?campaign= context reaches askIFundAgent on every chat surface.
test("Campaign context is threaded to askIFundAgent", () => {
  const messaging = src("pages/Messaging.jsx");
  assert.match(messaging, /validCampaignSelection\(params\.get\("campaign"\)\)/);
  assert.match(messaging, /campaignId=\{requestedCampaign\}/);
  const chat = src("components/agents/MemberAgentChat.jsx");
  assert.match(chat, /campaignId = null/);
  assert.match(chat, /ownerId:requestOwner, campaignId,/);
  const team = src("pages/AgentsTeam.jsx");
  assert.match(team, /campaignId:selection\.campaignId/);
});

// MED 5: header trial CTA gated on ready+available+verified+not native;
// anonymous sessions are not treated as signed in.
test("Public plans header trial CTA is gated and anonymous-aware", () => {
  const page = src("pages/PublicSubscriptionPlans.jsx");
  assert.match(page, /const trialCtaReady = state\.phase === "ready" && !native &&/);
  assert.match(page, /monthlyPlan\?\.available === true && monthlyPlan\?\.verified === true/);
  assert.match(page, /\{trialCtaReady&&<Link/);
  assert.match(page, /is_anonymous !== true/);
});

// MED 6: money CTAs use bg-cyan-700 (white text contrast), not cyan-600.
test("Money CTAs use bg-cyan-700", () => {
  for (const file of [
    "pages/PublicSubscriptionPlans.jsx",
    "pages/Subscriptions.jsx",
    "components/subscriptions/PremiumBillingChoices.jsx",
    "pages/WithdrawalVerification.jsx",
  ]) {
    assert.doesNotMatch(src(file), /bg-cyan-600/, file);
    assert.match(src(file), /bg-cyan-700/, file);
  }
});

// MED 7: permission-off link goes to permissions; sign-in returns here.
test("AgentSidePanel permission and sign-in links", () => {
  const panel = src("components/agents/AgentSidePanel.jsx");
  assert.match(panel, /to="\/permissions\?section=ai"/);
  assert.doesNotMatch(panel, /returnTo=%2Fagents/);
  assert.match(panel, /encodeURIComponent\(location\.pathname\)/);
});

// MED 8: Unlimited renewal consent; admin entitlement hides checkout on
// both tabs.
test("Unlimited consent gate and admin checkout hiding", () => {
  const page = src("pages/Subscriptions.jsx");
  assert.match(page, /function UnlimitedCard/);
  assert.match(page, /disabled=\{!canBegin\|\|!renewalConsent\}/);
  assert.match(page, /\{!adminEntitlement && <section className="ifund-card-grid grid/);
  assert.match(page, /adminEntitlement\?<p role="status"/);
  assert.match(page, /\{!adminEntitlement&&basicAnnual&&<AnnualPremiumCard/);
});

// MED 9: membership verified for the filtered set; unknown is not Join.
test("CampaignAnalysis verifies membership for displayed communities", () => {
  const page = src("pages/CampaignAnalysis.jsx");
  assert.match(page, /membershipFetchInFlight/);
  assert.match(page, /catch \{ memberships\[c\.id\] = null; \}/);
  assert.match(page, /"Membership unverified"/);
  assert.match(page, /typeof groups\.memberships\[community\.id\] !== "boolean"/);
});

// MED 10: builder entry clears, queued resets, duplicate submit guarded.
test("AdminBuilderPanel clears entry, resets queued, guards duplicates", () => {
  const panel = src("components/agents/AdminBuilderPanel.jsx");
  assert.match(panel, /submittingRef/);
  assert.match(panel, /setEntry\(\(current\) => current\.trim\(\) === message \? "" : current\)/);
  assert.match(panel, /setEntry\(\(current\) => current\.trim\(\) === task \? "" : current\)/);
  assert.match(panel, /if \(queued\) setQueued\(null\)/);
  assert.match(panel, /setBusy\("ask"\); setError\(""\); setQueued\(null\)/);
});

// LOW 11-16.
test("Stale Basic copy, fee copy, trial qualifier, fee label", () => {
  assert.doesNotMatch(src("pages/Connections.jsx"), /\bBasic members\b/);
  assert.doesNotMatch(src("pages/Profile.jsx"), /\bBasic plans\b/);
  assert.equal(WITHDRAWAL_FEE_COPY, "7% on Free, 3% on Premium, 1% on Unlimited");
  assert.match(premiumTrialCopy(14), /for new users/);
  const withdrawal = src("pages/WithdrawalVerification.jsx");
  assert.match(withdrawal, /700:"7% Free"/);
  assert.match(withdrawal, /"fee rate unavailable"/);
});

test("Tab lists get arrow-key handling, Blogs links are 44px", () => {
  for (const file of [
    "pages/Subscriptions.jsx",
    "pages/Profile.jsx",
    "pages/Donate.jsx",
    "pages/MediaStudio.jsx",
  ]) {
    const code = src(file);
    assert.match(code, file.endsWith("MediaStudio.jsx")?/handleTablistKeyDown\(e,goMode\)/:/handleTablistKeyDown\(e, ?setTab\)/, file);
    assert.match(code, /data-tab-id=/, file);
    assert.match(code, file.endsWith("MediaStudio.jsx")?/tabIndex=\{mode===/:/tabIndex=\{tab ?===/, file);
  }
  const blogs = src("pages/Blogs.jsx");
  assert.equal((blogs.match(/inline-flex min-h-11 items-center" to="\/(social\?tab=(stories|news)|my-blog|social)"/g) || []).length, 4);
});

test("Video thumb is decorative; stable keys; unique radio name", () => {
  const media = src("components/media/MediaLibraryLink.jsx");
  assert.match(media, /<video[\s\S]*?aria-hidden="true"/);
  assert.doesNotMatch(media, /aria-label=\{name \? `Video thumbnail/);
  assert.doesNotMatch(src("components/agents/AgentSidePanel.jsx"), /key=\{index\}/);
  assert.doesNotMatch(src("components/agents/AdminBuilderPanel.jsx"), /key=\{i\}/);
  const choices = src("components/subscriptions/PremiumBillingChoices.jsx");
  assert.match(choices, /const billingModeName=useId\(\)/);
  assert.doesNotMatch(choices, /name="premium-billing-mode"/);
});
