import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const dashboard = read("../src/pages/Dashboard.jsx");
const whatIf = read("../src/pages/WhatIfStart.jsx");
const mission = read("../src/pages/MissionWorkspace.jsx");
const analytics = read("../src/pages/AnalyticsCenter.jsx");
const detail = read("../src/pages/CampaignDetail.jsx");
const home = read("../src/pages/Home.jsx");
const discover = read("../src/pages/Discover.jsx");
const fund = read("../src/pages/FundYourMission.jsx");
const help = read("../src/pages/Help.jsx");
const tips = read("../src/pages/FundraisingTips.jsx");

test("dashboard uses consistent iFund branding and plain AI/finance wording", () => {
  assert.match(dashboard, /Your iFund workspace/);
  assert.match(dashboard, /Private by default\. Turn on AI assistance in Permissions if you want suggestions\./);
  assert.match(dashboard, /Open What If/);
  assert.match(dashboard, /Only donation totals confirmed by the payment provider are shown\./);
  assert.doesNotMatch(dashboard, /Your IFund workspace|Explore What If\?|No estimated donation totals\./);
});

test("What If and Mission workspace use owner-facing language without weakening truth guards", () => {
  assert.match(whatIf, /Save private Mission/);
  assert.match(whatIf, /Use the standard campaign editor instead/);
  assert.match(whatIf, /No sponsor, aid program, donation, or external action has been verified\./);
  assert.match(mission, /Private Mission workspace/);
  assert.match(mission, /Saved plan/);
  assert.match(mission, /Your checklist sets progress\. Donation amounts are never estimated\./);
  assert.match(mission, /Opportunities remain unverified until supported by external evidence\./);
  assert.doesNotMatch(mission, /What If\? Engine|Plan version|agent records|made-up donation estimate/);
});

test("Command Center, campaign detail and public browsing copy is clearer", () => {
  assert.match(analytics, />Campaign Command Center</);
  assert.match(analytics, /\["atlas", "Campaign Atlas"\]/);
  assert.match(detail, /Share this campaign on iFund Social/);
  assert.match(detail, /Donations are unavailable\. Show funding details/);
  assert.match(home, /Start a campaign/);
  assert.match(home, /Get the IFund app/);
  assert.match(discover, /Browse published campaigns\. See what each organizer is asking for\./);
  assert.match(discover, /min-h-11 w-full rounded-xl border/);
});

test("earnings, help and guide copy stay truthful while using current brand casing", () => {
  assert.match(fund, /Earning and marketplace ideas are future research — not income today\./);
  assert.match(fund, /not yet verified IFund partners/);
  assert.match(fund, /Sponsor submissions, offer enrollment, commissions, and payouts are not enabled\./);
  assert.match(help, /Search iFund help articles/);
  assert.match(help, /Public iFund agreements and privacy information\. No sign-in required\./);
  assert.match(help, /Email IFund support/);
  assert.match(tips, /iFund \/ Fundraising Guide/);
});

test("payout, media and finance copy keeps its full meaning after simplification", () => {
  const withdrawal = read("../src/pages/WithdrawalVerification.jsx");
  // "Will require" is a user obligation; "handles" would read as no action needed.
  assert.match(withdrawal, /PayPal will require any provider-side account verification before funds can settle\./);
  assert.doesNotMatch(withdrawal, /PayPal handles any provider-side verification/);
  const imageStudio = read("../src/pages/AIImageStudio.jsx");
  assert.match(imageStudio, /Artwork generated and saved to your media library\. Review it\./);
  const gate = read("../src/components/campaigns/PrepublicationGate.jsx");
  assert.match(gate, /create an owner-scoped agent review thread\./);
  const videoStudio = read("../src/pages/AIVideoStudio.jsx");
  assert.match(videoStudio, /480p — fastest, lowest provider cost/);
  assert.match(videoStudio, /1080p — highest provider cost/);
  const finance = read("../src/pages/FinanceDashboard.jsx");
  assert.match(finance, /verified received funds from the owner finance RPC\./);
});
