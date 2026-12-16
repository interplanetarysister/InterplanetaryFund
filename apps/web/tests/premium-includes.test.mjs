import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = p => readFileSync(path.join(repoRoot, p), "utf8");

// Gap-check item 6 (workspace/ifund_stitch_exports/premium-gating-gap-check.md):
// the Premium tab showed price + status + billing choices only — no feature
// list. The list below states only what Premium verifiably includes today:
// the 50-unit monthly AI content allowance
// (supabase/migrations/20261122150000_ifund_paid_monthly_50_content_credits.sql:
// kinds campaign_story/image/image_edit/video/audio/marketing, limit 50 per
// verified payment cycle; trial allowance is 15 shared units during the trial) and unlimited agent
// questions (supabase/migrations/20261122151000_...: v_unlimited when a
// verified $4.99 Premium billing receipt exists, otherwise a 20/40/60 daily
// cap by access level). It must NOT claim the features that do not exist:
// agent outreach automation, scheduling, or a member @interplanetaryfund.com
// inbox. Video generation is NOT in that list: it exists as wired code
// (worker/videoGeneration.js, PRs #405/#409) and reserves kind 'video'
// against the same shared allowance — but no provider is activated yet
// (the IFUND_VIDEO_AI_ENABLED flag defaults off, and no Model Studio API
// key, concierge secret, or Workers AI binding is configured;
// isVideoGenerationConfigured() reports unconfigured), so the
// tab must not present it as an available Premium feature. When a provider
// is activated, the tab copy gains a video line and this guard is updated.

test("Premium tab states what Premium includes, from the verified entitlements", () => {
  const page = read("apps/web/src/pages/Subscriptions.jsx");
  assert.match(page, /What Premium includes/u);
  // 50-unit monthly allowance, in the same vocabulary TrialCreationBalance
  // already shows members ("AI writing, artwork and image improvements
  // share your account allowance ... unused credits do not roll over").
  assert.match(page, /50 AI creations/u);
  assert.match(page, /unused credits do not roll over/iu);
  // Unlimited agent questions while Premium is active.
  assert.match(page, /Unlimited agent questions/u);
  // Manual campaign tools stay free — the refined 2026-11-25 18:45 spec.
  assert.match(page, /remain free for every member/u);
});

test("Premium tab never claims unbuilt Premium features", () => {
  const page = read("apps/web/src/pages/Subscriptions.jsx");
  assert.doesNotMatch(page, /outreach automation/iu);
  assert.doesNotMatch(page, /schedule (posts|publishing)/iu);
  assert.doesNotMatch(page, /@interplanetaryfund\.com inbox/iu);
  // Video generation is built but NOT activated (no provider credential),
  // so the tab must not present it as an available Premium feature — even
  // though the code below proves it shares the 50-creation allowance.
  assert.doesNotMatch(page, /video generation/iu);
});

test("Video generation shares the 50-creation allowance when it is used", () => {
  // worker/videoGeneration.js reserves kind 'video' through the same
  // reserveTrialContent -> ifund_ai_content_reserve path as images and
  // stories, so a video generation consumes one of the 50 monthly
  // creations for a verified Premium member. This pins the allowance
  // fact the Premium tab deliberately does NOT advertise yet: until a
  // provider is activated, members cannot generate videos at all, so
  // the tab stays silent on video rather than claiming it.
  const video = read("worker/videoGeneration.js");
  assert.match(video, /reserveTrialContent\(env, actor\.jwt, 'video',/u);
});

test("Premium tab and Plans tab offer annual with renewal-consent gating", () => {
  const page = read("apps/web/src/pages/Subscriptions.jsx");
  assert.match(page, /\$49\.99\/year/);
  assert.match(page, /AnnualPremiumCard/);
  assert.match(page, /basicAnnual/);
  // Consent checkbox gates the annual subscribe button, like monthly.
  assert.match(page, /renewalConsent/);
  assert.match(page, /disabled=\{!canBegin\|\|!renewalConsent\}/);
  assert.match(page, /each year until canceled, with no setup fee/);
  assert.match(page, /Acknowledge the annual renewal terms to continue/);
  // Annual allowance renews monthly through the paid year, no rollover.
  assert.match(page, /renewed monthly through your paid year/);
  // Trial disclosure, collapsible for mobile.
  assert.match(page, /free Premium trial — card saved, no setup fee/);
  assert.match(page, /premiumTrialCopy\(trialDays\)/);
  assert.match(page, /<details/);
  assert.doesNotMatch(page, /\bBasic\b/);
});

test("Verified Premium payment line is gated to the Premium (basic) tier", () => {
  const page = read("apps/web/src/pages/Subscriptions.jsx");
  assert.match(page, /plan\.tier==="basic"\s*\n?\s*\?<div[^>]*>.*Verified Premium payment/s);
  assert.match(page, /Not yet available — enrollment opens once PayPal billing is verified/);
  // Exactly the basic card + annual card carry the line, not every tier.
  assert.equal((page.match(/Verified Premium payment/g) || []).length, 2);
});
