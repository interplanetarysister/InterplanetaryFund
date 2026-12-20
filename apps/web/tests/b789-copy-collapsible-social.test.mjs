import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plural } from "../src/lib/plural.mjs";
import { splitLinkedText } from "../src/lib/linkifyText.mjs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

test("B7 plural helper never produces '1 requests'", () => {
  assert.equal(plural(1, "request"), "1 request");
  assert.equal(plural(0, "request"), "0 requests");
  assert.equal(plural(2, "saved bonus hour"), "2 saved bonus hours");
  assert.equal(plural("x", "payment"), "0 payments");
});

test("B9 linkify keeps sentence punctuation out of the href", () => {
  assert.deepEqual(splitLinkedText("See https://interplanetaryfund.com/discover."), [
    { type: "text", value: "See " },
    { type: "link", value: "https://interplanetaryfund.com/discover" },
    { type: "text", value: "." },
  ]);
  assert.deepEqual(splitLinkedText("(https://example.com/a)"), [
    { type: "text", value: "(" },
    { type: "link", value: "https://example.com/a" },
    { type: "text", value: ")" },
  ]);
  assert.deepEqual(splitLinkedText("no links here"), [{ type: "text", value: "no links here" }]);
});

test("B7 empty states carry in-context CTAs", () => {
  const following = src("pages/FollowedCampaigns.jsx");
  assert.match(following, /EmptyState/);
  assert.match(following, /Clear filters/);
  const finance = src("pages/FinanceDashboard.jsx");
  assert.match(finance, /Discover campaigns to support/);
  assert.match(finance, /plural\(c\.captured_payments/);
  const events = src("pages/Events.jsx");
  assert.match(events, /No events match your search/);
  assert.match(events, /Clear search/);
  const forums = src("components/community/CommunityDirectory.jsx");
  assert.match(forums, /Create the first group/);
  const referrals = src("components/referrals/ReferralRewards.jsx");
  assert.match(referrals, /Try again/);
  assert.match(referrals, /plural\(Number\(info\.successful_referrals/);
});

test("B7 copy truth: social video attachments and mail reply", () => {
  const studio = src("pages/MediaStudio.jsx");
  assert.doesNotMatch(studio, /Social posts do not take video attachments yet/);
  assert.match(studio, /Post above carries this video and caption into the composer attached/);
  assert.match(studio, /navigate\("\/social\?attachMedia=" \+ encodeURIComponent\(mediaId\)/);
  const social = src("pages/SocialFeedPage.jsx");
  assert.match(social, /Attach a video, image, or audio file/);
  assert.match(social, /"video", "image", "audio"/);
  const notifications = src("pages/Notifications.jsx");
  assert.doesNotMatch(notifications, /read and reply to messages/);
  // Mail reply shipped (business reply + compose in Inbox, Dec 19 mail
  // PRs); the old read-only claim must not return.
  const inbox = src("pages/Inbox.jsx");
  assert.match(inbox, /replyBusinessMail/);
  assert.match(inbox, /composeMemberMail/);
  assert.doesNotMatch(src("lib/helpArticles.js"), /replying from Mail are not available yet/);
});

test("B8 collapsible rollout reaches workspace, agents, admin and help", () => {
  for (const [path, title] of [
    ["pages/CampaignWorkspace.jsx", "Ways to help"],
    ["pages/AgentsTeam.jsx", "5. Campaign writing studio"],
    ["pages/AgentsTeam.jsx", "Recommendations"],
    ["pages/AdminHub.jsx", "Administrative destinations"],
    ["pages/Help.jsx", "2. Legal documents &amp; rights"],
    ["pages/Help.jsx", "3. Using connections and AI"],
    ["pages/HelpArticle.jsx", "Still need help?"],
  ]) {
    const body = src(path);
    assert.match(body, /CollapsibleSection/, path);
    assert.ok(body.includes(`title="${title}"`), `${path} missing ${title}`);
  }
  // Help heading ids survive for aria-labelledby consumers/tests.
  assert.match(src("pages/Help.jsx"), /headingId="help-legal-heading"/);
  assert.match(src("pages/Help.jsx"), /headingId="help-connections-heading"/);
});

test("B8 orbit shorts empty state is honest with CTAs; silent copy is upload-safe", () => {
  const shorts = src("pages/OrbitShorts.jsx");
  assert.match(shorts, /No Orbit Shorts yet/);
  assert.match(shorts, /nothing is added automatically/);
  assert.match(shorts, /Share a video on Social/);
  const player = src("components/media/VideoWithSoundtrack.jsx");
  assert.doesNotMatch(player, /downloaded copy is silent/);
  assert.match(player, /downloaded copy will not include this clip/);
  const picker = src("components/media/SoundtrackPicker.jsx");
  assert.doesNotMatch(picker, /this video plays silent/);
});

test("B9 article share has options, reverting label and announcement", () => {
  const share = src("components/ArticleShare.jsx");
  assert.match(share, /shareTargets/);
  assert.match(share, /aria-live="polite"/);
  assert.match(share, /setTimeout/);
  assert.match(share, /Link copied to your clipboard/);
  assert.match(src("pages/BlogArticle.jsx"), /ArticleShare/);
  assert.match(src("pages/PublicationArticle.jsx"), /ArticleShare/);
  assert.match(src("components/campaigns/CampaignEmbeddedText.jsx"), /splitLinkedText/);
});

test("B9 discuss signed-out keeps context and shareStory returnTo; news labels staleness", () => {
  const social = src("pages/SocialFeedPage.jsx");
  assert.match(social, /discussContext/);
  assert.match(social, /You came here to discuss/);
  assert.match(social, /returnTo=\$\{encodeURIComponent\(`\/social\?\$\{params\.toString\(\)\}`\)\}/);
  assert.match(social, /Retry loading posts/);
  const blogs = src("pages/Blogs.jsx");
  assert.match(blogs, /Latest official update:/);
  assert.match(blogs, /not breaking news/);
});

test("public feed sends normalized p_tag; tag filter is server-side", () => {
  const feed = src("lib/publicSocialFeed.js");
  assert.match(feed, /p_tag: normalizeTag\(tag\)/);
  assert.match(feed, /buildFeedArgs/);
  assert.match(feed, /20261202000000/);
});
