import test from "node:test";
import assert from "node:assert/strict";
import { helpArticles, helpArticleBySlug, searchHelpArticles } from "../src/lib/helpArticles.js";
import { HELP_CATEGORY_NAMES } from "../src/lib/helpCenter.js";

const bySlug = (slug) => {
  const article = helpArticleBySlug(slug);
  assert.ok(article, `missing help article: ${slug}`);
  return article;
};

test("help articles have unique slugs, valid categories, and search keywords", () => {
  const slugs = helpArticles.map((a) => a.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const article of helpArticles) {
    assert.match(article.slug, /^[a-z0-9-]+$/);
    assert.ok(HELP_CATEGORY_NAMES.includes(article.category), `${article.slug}: ${article.category}`);
    assert.ok(article.question.length > 10, article.slug);
    assert.ok(article.description.length > 10, article.slug);
    assert.ok((article.keywords || "").split(/\s+/).length >= 4, `${article.slug} needs keywords`);
    assert.ok(article.answer.length > 200, `${article.slug} answer too thin`);
  }
});

test("sweep covers the audited feature areas", () => {
  for (const slug of [
    "download-and-install", "discover-campaigns", "campaign-templates-and-workspace",
    "share-and-embed-a-campaign", "donating-fees-and-receipts", "finances-and-ledger",
    "ai-team-and-allowances", "media-studio", "account-security-and-deletion",
    "profile-devices-and-onboarding", "social-feed", "community-groups", "orbit-shorts",
    "stories-news-and-blogs", "messaging-mail-and-notifications", "safety-and-reporting",
    "planets", "subscriptions", "generate-a-donation-page", "self-hosted-video", "image-credits",
  ]) bySlug(slug);
});

test("money facts match implemented behavior", () => {
  const fees = bySlug("donating-fees-and-receipts").answer;
  assert.match(fees, /\$1 to \$1,000,000/);
  assert.match(fees, /checked by default/);
  assert.match(fees, /unchecked by default/);
  assert.match(fees, /10% of your gift/);
  assert.match(fees, /receipt shows the gift amount only/i);
  assert.match(fees, /no self-serve refund button/i);
  assert.match(fees, /Crypto donations are not accepted yet/);

  const withdrawals = bySlug("payment-holding-and-withdrawals").answer;
  assert.match(withdrawals, /reserve provider-cleared funds for payout review now/);
  assert.match(withdrawals, /Payout execution is not yet enabled/);
  assert.match(withdrawals, /minimum withdrawal request is \$10/);
  assert.match(withdrawals, /7% of the amount withdrawn on Free, 3% on Premium \(trial included\), and 1% on Unlimited/);
  assert.match(withdrawals, /\$93\.00 net/);
  assert.match(withdrawals, /does not send money/);
  assert.doesNotMatch(withdrawals, /within \d+ (business )?days|guaranteed.*\d+ days/i);
});

test("premium facts: trial, prices, paused monthly, no pause feature", () => {
  const subs = bySlug("subscriptions").answer;
  assert.match(subs, /length shown at checkout is the length you get/);
  assert.doesNotMatch(subs, /currently 14 days/);
  assert.match(subs, /payment method is saved/);
  assert.match(subs, /\$4\.99\/month/);
  assert.match(subs, /\$49\.99\/year/);
  assert.match(subs, /\$4\.99 one time for one month, with no renewal/);
  assert.match(subs, /which options are currently open for enrollment/);
  assert.match(subs, /There is no pause option/);
  assert.match(subs, /Premium ends immediately/);
});

test("AI allowances distinguish creations from questions and trial limits", () => {
  const ai = bySlug("ai-team-and-allowances").answer;
  assert.match(ai, /15 creations per rolling 7 days/);
  assert.match(ai, /50 creations per month/);
  assert.match(ai, /20 questions per day/);
  assert.match(ai, /unlimited questions/i);
  for (const name of ["ZENITH", "BEACON", "SAGA", "MERIDIAN", "PERIGEE", "RESONANCE", "AURORA", "CRUCIBLE", "TETHER", "ASTROLABE"])
    assert.ok(ai.includes(name), name);
});

test("unbuilt or gated features are never promised as available", () => {
  const all = helpArticles.map((a) => a.answer).join("\n");
  assert.match(bySlug("messaging-mail-and-notifications").answer, /not private messaging between members/);
  assert.match(bySlug("messaging-mail-and-notifications").answer, /outbound sending stays off until the email provider is verified/i);
  assert.match(bySlug("messaging-mail-and-notifications").answer, /Queued means not sent/);
  assert.match(bySlug("social-feed").answer, /no block or mute tool/);
  assert.match(bySlug("community-groups").answer, /Group-only posting is not connected yet/);
  assert.match(bySlug("planets").answer, /Betting planets is not available/);
  assert.match(bySlug("planets").answer, /no cash value/);
  assert.match(bySlug("planets").answer, /When buying is shown as available/);
  assert.doesNotMatch(bySlug("planets").answer, /Buying is open|app store's billing/);
  assert.doesNotMatch(all, /private messages between members are available|push notifications are enabled/i);
});

test("multi-word search matches in any order and respects category", () => {
  const slugs = (list) => list.map((a) => a.slug);
  assert.ok(slugs(searchHelpArticles(helpArticles, "withdraw fee")).includes("payment-holding-and-withdrawals"));
  assert.ok(slugs(searchHelpArticles(helpArticles, "fee withdraw")).includes("payment-holding-and-withdrawals"));
  assert.ok(slugs(searchHelpArticles(helpArticles, "install iphone")).includes("download-and-install"));
  assert.ok(slugs(searchHelpArticles(helpArticles, "planets leaderboard")).includes("planets"));
  assert.deepEqual(searchHelpArticles(helpArticles, "zzzznomatch"), []);
  const community = searchHelpArticles(helpArticles, "", "Community");
  assert.ok(community.length >= 5 && community.every((a) => a.category === "Community"));
  assert.equal(searchHelpArticles(helpArticles, "").length, helpArticles.length);
});
