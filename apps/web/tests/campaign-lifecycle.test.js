import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyCampaignForm, validateCampaignForm, publishReadiness, buildCampaignPayload,
  coverImageUrl, coverIsAI, withCoverProvenance,
  canTransition, campaignStatusLabel, CAMPAIGN_STATUSES,
} from "../src/lib/campaignLifecycle.js";

const complete = () => ({
  title: "Solar benches for the plaza",
  summary: "Twelve solar benches so the plaza stays lit after dark.",
  story:Array(2).fill([
    "The plaza loses light at dusk and the community has confirmed the need " + "with neighborhood partners ".repeat(45) + ".",
    "Our organizers will explain proposed budget items " + "using documented cost estimates ".repeat(35) + ".",
    "The community will receive monthly progress updates " + "with practical project details ".repeat(35) + ".",
  ].join(" ")).join("\n\n"),
  category: "community",
  goal_amount: "1200",
  cover_image_url: "https://example.org/bench.jpg",
});

test("a complete campaign passes both draft and publish validation", () => {
  assert.deepEqual(validateCampaignForm(complete()), []);
  assert.deepEqual(validateCampaignForm(complete(), { publish: true }), []);
  assert.equal(publishReadiness(complete()).ready, true);
});

test("story length and paragraph structure are optional for publication", () => {
  for(const story of ["A need.","A".repeat(3499),"A".repeat(3500)]) assert.equal(publishReadiness({...complete(),summary:"",story}).ready,true);
});

test("draft saving is allowed before the campaign is publishable", () => {
  const draft = { ...emptyCampaignForm(), title: "Work in progress" };
  assert.deepEqual(validateCampaignForm(draft), []);
  // The database constraint ifund_publish_complete is stricter than a save.
  const readiness = publishReadiness(draft);
  assert.equal(readiness.ready, false);
  assert.ok(!readiness.missing.some((item) => /short description/i.test(item)));
  assert.ok(readiness.missing.some((item) => /story/i.test(item)));
  assert.ok(readiness.missing.some((item) => /goal/i.test(item)));
});

test("invalid goals, categories and cover links are rejected", () => {
  assert.ok(validateCampaignForm({ ...complete(), goal_amount: "9".repeat(400) }).some((m) => /greater than zero/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), goal_amount: "0" }).some((m) => /greater than zero/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), goal_amount: "12.345" }).some((m) => /two decimal/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), goal_amount: "-5" }).some((m) => /two decimal|greater than zero/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), category: "crypto" }).some((m) => /valid campaign category/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), cover_image_url: "javascript:alert(1)" }).some((m) => /http or https/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), cover_image_url: "https://user:pw@example.org/a.jpg" }).some((m) => /http or https/.test(m)));
});

test("field limits mirror the worker and database bounds", () => {
  assert.ok(validateCampaignForm({ ...complete(), title: "t".repeat(151) }).some((m) => /150/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), summary: "s".repeat(601) }).some((m) => /600/.test(m)));
  assert.ok(validateCampaignForm({ ...complete(), story: "s".repeat(15001) }).some((m) => /15000/.test(m)));
});

test("payloads are trimmed and never carry owner_id or server-owned columns", () => {
  const payload = buildCampaignPayload({ ...complete(), title: "  Spaced  ", goal_amount: " 42.50 " }, "active");
  assert.deepEqual(Object.keys(payload).sort(), [
    "category", "cover_image_url", "goal_amount", "map_latitude", "map_longitude",
    "map_opt_in", "public_location_label", "status", "story", "summary",
    "support_types", "template_params", "template_style", "title",
  ]);
  assert.equal(payload.title, "Spaced");
  assert.equal(payload.goal_amount, 42.5);
  assert.equal(payload.status, "active");
  assert.equal(payload.map_opt_in, false);
  assert.equal(payload.map_latitude, null);
  assert.equal(payload.map_longitude, null);
  assert.equal(payload.public_location_label, null);
  assert.equal("owner_id" in payload, false);
  assert.equal("created_at" in payload, false);
  assert.throws(() => buildCampaignPayload(complete(), "published"), /Invalid campaign status/);
});

test("AI cover provenance survives canonical persistence without adding a campaign column", () => {
  const aiUrl = withCoverProvenance("https://example.org/illustration.jpg", true);
  assert.equal(coverIsAI(aiUrl), true);
  assert.equal(coverImageUrl(aiUrl), "https://example.org/illustration.jpg");
  const aiPayload = buildCampaignPayload({
    ...complete(), cover_image_url: coverImageUrl(aiUrl), cover_image_is_ai: true,
  }, "draft");
  assert.equal(coverIsAI(aiPayload.cover_image_url), true);
  assert.equal(coverImageUrl(aiPayload.cover_image_url), "https://example.org/illustration.jpg");
  assert.equal("cover_image_is_ai" in aiPayload, false);
  const manualPayload = buildCampaignPayload({
    ...complete(), cover_image_url: "https://example.org/photo.jpg", cover_image_is_ai: false,
  }, "draft");
  assert.equal(coverIsAI(manualPayload.cover_image_url), false);
  assert.equal(manualPayload.cover_image_url, "https://example.org/photo.jpg");
  assert.equal(emptyCampaignForm().cover_image_is_ai, false);
});

test("status transitions follow the published lifecycle", () => {
  assert.deepEqual([...CAMPAIGN_STATUSES], ["draft", "active", "paused"]);
  assert.equal(canTransition(null, "draft"), true);
  assert.equal(canTransition(null, "active"), true);
  assert.equal(canTransition(null, "paused"), false);
  assert.equal(canTransition("draft", "active"), true);
  assert.equal(canTransition("draft", "paused"), false);
  assert.equal(canTransition("active", "paused"), true);
  assert.equal(canTransition("paused", "active"), true);
  assert.equal(canTransition("active", "draft"), false);
  assert.equal(canTransition("paused", "draft"), false);
  assert.equal(canTransition("draft", "archived"), false);
  assert.equal(campaignStatusLabel("active"), "Published");
  assert.equal(campaignStatusLabel("paused"), "Paused");
  assert.equal(campaignStatusLabel("draft"), "Draft");
});

test("validateCampaignForm rejects unusable support and template values", () => {
  const base = complete();
  assert.deepEqual(validateCampaignForm({ ...base, support_types: ["money", "groceries"] }), []);
  assert.match(validateCampaignForm({ ...base, support_types: ["money", "groceries", "vehicle", "home"] }).join(" "), /up to three kinds of support/);
  assert.match(validateCampaignForm({ ...base, support_types: ["money", "nope"] }).join(" "), /offered list/);
  assert.match(validateCampaignForm({ ...base, template_style: "neon" }).join(" "), /valid template look/);
  assert.match(validateCampaignForm({ ...base, template_params: ["money"] }).join(" "), /list of choices/);
  assert.deepEqual(validateCampaignForm({ ...base, template_style: "", template_params: {} }), []);
});

test("buildCampaignPayload prunes stale template parameters to the current category", () => {
  const payload = buildCampaignPayload({
    ...complete(),
    category: "emergency",
    support_types: ["money"],
    template_params: {
      urgency: "Today", immediate_need: "Rent",
      care_for: "Mum", grocery_list: "Rice",
      design_choice: { hero_emphasis: "banner", hero_style: "clean" },
    },
  }, "draft");
  assert.deepEqual(payload.template_params, {
    urgency: "Today", immediate_need: "Rent",
    design_choice: { hero_emphasis: "banner" },
  });
  const withGroceries = buildCampaignPayload({
    ...complete(),
    category: "community",
    support_types: ["groceries", "money"],
    template_params: { grocery_list: "Rice, beans" },
  }, "draft");
  assert.equal(withGroceries.template_params.grocery_list, "Rice, beans");
});
