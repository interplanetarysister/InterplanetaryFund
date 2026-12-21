import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("feed actions use real backends and no fake campaign comment/like", () => {
  const actions = read("../src/components/FeedCardActions.jsx");
  assert.match(actions, /likePost\(postId/);
  assert.match(actions, /readReplies\(postId\)/);
  assert.match(actions, /replyToPost\(postId/);
  assert.match(actions, /shareCampaign=/);
  assert.doesNotMatch(actions, /ifund_campaign_(like|comment)/);
  const list = read("../src/components/SocialPostList.jsx");
  assert.match(list, /CampaignFeedActions/);
});

test("Shorts mobile is a no-scroll full-screen feed with tabs preserved", () => {
  const layout = read("../src/components/Layout.jsx");
  assert.match(layout, /isShortsFeed/);
  assert.match(layout, /ifund-shorts-route overflow-hidden/);
  assert.match(layout, /md:overflow-y-auto/);
  const css = read("../src/styles-sacred-social.css");
  assert.match(css, /@media \(max-width: 767px\)/);
  assert.match(css, /\.ifund-shorts-card \{[^}]*flex: 1 1 auto/);
  assert.match(css, /\.ifund-shorts-page \.ifund-tabbar/);
  const page = read("../src/pages/SocialFeedPage.jsx");
  assert.match(page, /ifund-shorts-page/);
  assert.match(page, /\{socialTabList\}/);
});
