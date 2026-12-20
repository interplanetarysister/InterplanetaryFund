import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

// Layout's scroll container used to be a <main> wrapping every routed
// page's own <main> (nested main landmarks) and the LegalFooter (so the
// footer never rendered as the top-level contentinfo). The container is
// now a plain div; each routed page owns the single <main>.
test("Layout scroll container is not a main landmark and footer is its sibling content", () => {
  const layout = read("components/Layout.jsx");
  assert.doesNotMatch(layout, /<main[\s>]/);
  assert.match(layout, /<div id="main-content" tabIndex=\{-1\} data-page-scroll/);
  // Footer is the scroll container's last child — except on the fixed
  // no-scroll Media Studio route, where it does not render at all.
  assert.match(layout, /\{!isMediaStudio && <LegalFooter \/>\}\s*<\/div>/);
});

test("routed pages that relied on Layout's main now render their own", () => {
  for (const page of [
    "AgentsTeam",
    "BlogArticle",
    "CampaignDetail",
    "Discover",
    "FundraisingTips",
    "Help",
    "Inbox",
    "ManagePermissions",
    "Profile",
    "PublicMemberProfile",
    "PublicationArticle",
    "SocialFeedPage",
  ]) {
    assert.match(read(`pages/${page}.jsx`), /<main[\s>]/, page);
  }
});

test("embedded-only tab panels do not render a nested main", () => {
  for (const page of ["Atlas", "CampaignStrategy", "CommunicationsWorkspace"]) {
    assert.doesNotMatch(read(`pages/${page}.jsx`), /<main[\s>]/, page);
  }
});
