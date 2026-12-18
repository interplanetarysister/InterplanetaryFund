import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterListOptions, nextListOptionIndex } from "../src/lib/listSearch.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("type-to-find filters dropdown options", () => {
  const options = [{ value: "a", label: "Animal Rescue" }, { value: "b", label: "Medical Help" }];
  assert.deepEqual(filterListOptions(options, "anim").map(o => o.value), ["a"]);
  assert.equal(filterListOptions(options, "").length, 2);
  assert.equal(filterListOptions(options, "zzz").length, 0);
});

test("home step cards are interactive links", () => {
  const home = read("../src/pages/Home.jsx");
  assert.match(home, /StepLinkCard/);
  assert.match(home, /\/create\?manual=1/);
});

test("discover and help lists have searchable dropdowns", () => {
  assert.match(read("../src/pages/Discover.jsx"), /SearchableSelect/);
  assert.match(read("../src/pages/Help.jsx"), /SearchableSelect/);
});

test("agent chat keeps user and agent action in feed", () => {
  const chat = read("../src/components/agents/MemberAgentChat.jsx");
  assert.match(chat, /NEXUS is working/);
  assert.match(chat, /not delivered/);
  assert.doesNotMatch(chat, /filter\(item => item\.id !== requestId\)/);
});

test("audio editor tab and campaign card sections exist", () => {
  assert.match(read("../src/lib/mediaStudio.mjs"), /Audio Editor/);
  const detail = read("../src/pages/CampaignDetail.jsx");
  for (const id of ["campaign-story", "campaign-updates", "campaign-images", "campaign-support"])
    assert.match(detail, new RegExp(id));
});

test("campaign and media pickers have searchable dropdowns", () => {
  for (const p of ["../src/pages/Inbox.jsx", "../src/pages/Institutions.jsx", "../src/pages/FollowedCampaigns.jsx", "../src/pages/MediaStudio.jsx", "../src/pages/StoryAgent.jsx", "../src/components/connections/CampaignShareConnections.jsx", "../src/components/connections/PublishComposer.jsx"])
    assert.match(read(p), /SearchableSelect/, p);
  assert.match(read("../src/components/ui/SearchableSelect.jsx"), /disabled/);
});

test("picker keyboard starts at the correct option and survives empty or shrinking lists", () => {
  assert.equal(nextListOptionIndex(0, 4, 1, false), 0);
  assert.equal(nextListOptionIndex(0, 4, -1, false), 3);
  assert.equal(nextListOptionIndex(0, 0, 1, true), -1);
  assert.equal(nextListOptionIndex(-1, 2, 1, true), 0);
  assert.equal(nextListOptionIndex(5, 2, -1, true), 1);
  assert.equal(nextListOptionIndex(1, 2, 1, true), 1);
  assert.equal(nextListOptionIndex(0, 2, -1, true), 0);
});
