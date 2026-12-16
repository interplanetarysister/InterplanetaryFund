import test from "node:test";
import assert from "node:assert/strict";
import {
  SUPPORT_NEEDS, SUPPORT_NEED_GROUPS, SUPPORT_TYPES_MAX,
  groupedSupportNeeds, missionGoalTypeForSupport, missionSupportFields,
  missionSupportPrompt, missionSupportSummary, normalizeSupportTypes,
  supportNeed, supportTypes, firstSupportType,
} from "../src/lib/supportNeeds.mjs";

test("every support option lives in exactly one of the three groups", () => {
  assert.equal(SUPPORT_TYPES_MAX, 3);
  const groupIds = SUPPORT_NEED_GROUPS.map((group) => group.id);
  assert.deepEqual(groupIds, ["cash", "social", "material"]);
  assert.deepEqual(SUPPORT_NEED_GROUPS.map((group) => group.label), [
    "Cash / Financial", "Social Networking", "Material / Items",
  ]);
  const ids = SUPPORT_NEEDS.map((need) => need.id);
  assert.equal(new Set(ids).size, ids.length, "duplicate support id");
  for (const need of SUPPORT_NEEDS) {
    assert.ok(need.label && need.examples, need.id + " needs readable copy");
    assert.ok(groupIds.includes(need.group), need.id + " has no group");
  }
  const grouped = groupedSupportNeeds();
  assert.equal(grouped.length, 3);
  assert.deepEqual(
    grouped.flatMap((group) => group.items.map((item) => item.id)).sort(),
    [...ids].sort(),
    "grouped options must cover every option exactly once",
  );
  for (const group of grouped) {
    assert.ok(group.items.length > 0, group.id + " is empty");
  }
});

test("the new Cash/Financial, Social and Material options exist with honest labels", () => {
  const byId = new Map(SUPPORT_NEEDS.map((need) => [need.id, need]));
  for (const id of ["crypto", "investment", "financial_help", "encouragement",
    "social_outreach", "networking", "professional_resources", "vehicle",
    "toiletries", "furniture", "groceries", "clothing"]) {
    assert.ok(byId.has(id), "missing option " + id);
  }
  assert.equal(byId.get("crypto").label, "Crypto (label only — not currently accepted)");
  assert.match(byId.get("crypto").examples, /not currently accepted/);
  assert.doesNotMatch(byId.get("crypto").examples, /existing donation flow/);
  assert.equal(byId.get("crypto").group, "cash");
  assert.match(byId.get("investment").examples, /No investment is promised or arranged by IFund/);
  assert.equal(byId.get("vehicle").label, "A car / vehicle");
  assert.equal(byId.get("groceries").label, "Groceries (with list)");
  // The old home option is narrowed: furniture moved to its own option.
  assert.doesNotMatch(byId.get("home").examples, /furniture/i);
  assert.match(byId.get("home").examples, /Rent/);
});

test("legacy ids keep working: transport maps to vehicle, unknown maps to unspecified", () => {
  assert.equal(supportNeed("transport").id, "vehicle");
  assert.equal(supportNeed("money").id, "money");
  assert.equal(supportNeed("not-a-need").id, "unspecified");
  assert.equal(supportNeed("").id, "unspecified");
  assert.equal(supportNeed(undefined).id, "unspecified");
  assert.deepEqual(normalizeSupportTypes("transport"), ["vehicle"]);
  assert.deepEqual(normalizeSupportTypes("not-a-need"), ["unspecified"]);
  assert.deepEqual(firstSupportType("transport"), "vehicle");
  assert.deepEqual(firstSupportType("bogus"), "unspecified");
  assert.deepEqual(firstSupportType([]), "unspecified");
});

test("normalizeSupportTypes enforces max 3, dedupes, and lets unspecified clear the rest", () => {
  assert.deepEqual(normalizeSupportTypes(["money", "crypto", "vehicle", "clothing"]), ["money", "crypto", "vehicle"]);
  assert.deepEqual(normalizeSupportTypes(["money", "money", "crypto"]), ["money", "crypto"]);
  assert.deepEqual(normalizeSupportTypes(["money", "unspecified"]), ["unspecified"]);
  assert.deepEqual(normalizeSupportTypes(["unspecified", "vehicle"]), ["unspecified"]);
  assert.deepEqual(normalizeSupportTypes([]), []);
  assert.deepEqual(normalizeSupportTypes(null), []);
  assert.deepEqual(normalizeSupportTypes(["money", "bogus", "crypto"]), ["money", "crypto"]);
  assert.deepEqual(supportTypes(["money", "vehicle"]).map((need) => need.id), ["money", "vehicle"]);
});

test("mission summaries join up to three labels and never invent one when unanswered", () => {
  assert.equal(missionSupportSummary("money"), "Support wanted: Money, donations or investors");
  assert.equal(
    missionSupportSummary(["money", "vehicle", "groceries"]),
    "Support wanted: Money, donations or investors, A car / vehicle, Groceries (with list)",
  );
  assert.equal(missionSupportSummary("transport"), "Support wanted: A car / vehicle");
  assert.equal(missionSupportSummary("unspecified"), "");
  assert.equal(missionSupportSummary("bogus"), "");
  assert.equal(missionSupportSummary([]), "");
  assert.equal(missionSupportSummary(null), "");
  assert.deepEqual(missionSupportFields(["money", "vehicle"]), {
    summary: "Support wanted: Money, donations or investors, A car / vehicle",
  });
  assert.deepEqual(missionSupportFields("unspecified"), {});
  assert.equal(
    missionSupportPrompt(["encouragement", "networking"]),
    "\nType of support to investigate: Encouragement & moral support, Networking connections",
  );
  assert.equal(missionSupportPrompt("unspecified"), "");
});

test("mission goal type follows the first chosen support, old values included", () => {
  assert.equal(missionGoalTypeForSupport("money"), "personal");
  assert.equal(missionGoalTypeForSupport("transport"), "personal");
  assert.equal(missionGoalTypeForSupport(["investment", "money"]), "business");
  assert.equal(missionGoalTypeForSupport(["groceries"]), "emergency");
  assert.equal(missionGoalTypeForSupport(["social_outreach"]), "community");
  assert.equal(missionGoalTypeForSupport("unspecified"), "other");
  assert.equal(missionGoalTypeForSupport([]), "other");
  assert.equal(missionGoalTypeForSupport("bogus"), "other");
});
