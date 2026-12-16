import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const profile = read("../src/pages/Profile.jsx");
const signup = read("../src/pages/AuthPage.jsx");
const signupChoices = read("../src/lib/signupAIPreferences.js");
const onboarding = read("../src/pages/MemberOnboarding.jsx");
const hub = read("../src/pages/ManagePermissions.jsx");
const ai = read("../src/components/permissions/AIPermissionPreferences.jsx");
const sql = read("../../../supabase/migrations/20261115010000_ifund_ai_permission_preferences.sql");

test("account navigation consolidates user-facing permissions", () => {
  assert.match(profile, /Manage iFund Permissions/);
  assert.match(onboarding, /to="\/permissions"/);
  assert.match(app, /path="\/permissions" element={<MemberAccess><ManagePermissions/);
  assert.match(app, /path="\/connections" element={<MemberAccess><ManagePermissions/);
  assert.match(app, /path="\/preferences" element={<Navigate to="\/permissions\?section=marketing"/);
  assert.match(hub, /<Connections\s*\/>/);
  assert.match(hub, /<MarketingPreferences\s*\/>/);
  assert.match(hub, /<AIPermissionPreferences\s*\/>/);
});

test("signup offers one AI Assistance switch without allowing outside actions", () => {
  assert.match(signupChoices, /ifund-signup-ai-interest-v1/);
  assert.match(signup, /Let iFund AI help me/);
  assert.match(signup, /role="switch"/);
  assert.match(signup, /allow_ai_campaign_drafts:event.target.checked/);
  assert.match(signup, /allow_ai_outreach_drafts:event.target.checked/);
  assert.match(signup, /allow_future_internal_ai_assistance:event.target.checked/);
  assert.match(onboarding, /turn iFund AI help on or off anytime/);
  assert.match(ai, /What does this include\?/);
  // Owner directive 2026-11-27: managing AI Assistance does not require a
  // confirmed email (verification is a withdrawals/payouts requirement).
  assert.doesNotMatch(ai, /email_confirmed_at/);
  assert.match(ai, /identity\?\.user/);
  assert.match(ai, /upsert\(payload/);
  assert.match(ai, /does not automatically post to other websites/);
  assert.match(ai, /never grant access agent by agent/);
  assert.doesNotMatch(sql, /grant\s+all\s+on\s+public\.ifund_ai_permission_preferences\s+to\s+anon/i);
  assert.match(sql, /owner_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /default 'ask'/);
});

test("onboarding offers connections after the AI Assistance choice, before fundraising", () => {
  // Step order is the permissions-first contract: the agent-permissions
  // choice (section 2) comes before the connections step (section 3), and
  // fundraising (section 4) comes last. The connections step reuses the
  // shared panel, so connecting there never authorizes posting.
  // Slice 3 stage kit renders "N. Name" via StageHeader props.
  const aiIndex = onboarding.indexOf('<StageHeader n={2} name="AI Assistance"');
  const connectionsIndex = onboarding.indexOf('<StageHeader n={3} name="Connect your accounts"');
  const fundraisingIndex = onboarding.indexOf('<StageHeader n={4} name="Start fundraising"');
  assert.ok(aiIndex > -1 && connectionsIndex > aiIndex && fundraisingIndex > connectionsIndex);
  assert.match(onboarding, /<AIPermissionPreferences \/>/);
  assert.match(onboarding, /turn iFund AI help on or off anytime/);
  assert.match(onboarding, /<OnboardingConnections onExit=\{finishOnboarding\} \/>/);
  assert.match(onboarding, /markOnboardingSeen\(authClient\(\), profile\.id\)/);
  assert.match(onboarding, /navigate\("\/dashboard", \{ replace: true \}\)/);
});
