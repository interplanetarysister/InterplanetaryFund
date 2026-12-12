// Regression test for the draft-goal bug (2026-12-03):
// the test draft "Verification Test — Animal Shelter Pantry"
// (id c15e280d-79dc-41d6-b8b2-86543d812ef4) was saved once with
// goal_amount 0.00 even though 100 had been entered in
// "How much would help? (USD)", and My Campaigns then showed Goal $0
// with Publish disabled. The live row's created_at == updated_at proved
// no update ever ran: the goal was typed after the single server save
// and the editor never persisted it — there was no server autosave for
// an existing draft, and leaving the page silently discarded the edit.
//
// The round-trip pins the save path end to end (editor form -> payload
// -> read-back row -> display / publish gate), and the autosaver tests
// pin the fix: a dirty goal on an existing draft reaches the server
// without another explicit Save, including a flush when the editor
// unmounts (e.g. navigating to My Campaigns).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { saveOwnerCampaign } from "../src/api/ownerCampaigns.js";
import { TERMS_VERSION } from "../src/lib/legalPolicy.js";
import {
  buildCampaignPayload,
  publishReadiness,
} from "../src/lib/campaignLifecycle.js";
import {
  createDraftAutosaver,
  draftAutosaveSnapshot,
} from "../src/lib/campaignDraftAutosave.js";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The live test draft's identity and stored values (read-only inspection).
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_ID = "c15e280d-79dc-41d6-b8b2-86543d812ef4";

function editorForm(goalAmount) {
  return {
    title: "Verification Test — Animal Shelter Pantry",
    summary: "Help stock the shelter pantry.",
    story: "Our neighbourhood animal shelter needs pet food, groceries and household essentials for the animals in its care.",
    category: "animals",
    goal_amount: goalAmount,
    cover_image_url: "",
    cover_image_is_ai: false,
    map_opt_in: false,
    public_location_label: "",
    map_latitude: "",
    map_longitude: "",
    support_types: ["money", "social_outreach", "groceries"],
    template_style: "cosmic",
    template_params: {
      species: "Dog",
      animal_name: "Biscuit",
      grocery_list: "Dog food, cat food, rice, canned vegetables, peanut butter, dish soap, paper towels",
      shelter_or_rescue: "Our neighbourhood animal shelter",
    },
  };
}

// Minimal chainable Supabase stub: only the calls saveOwnerCampaign makes.
function mockClient({ existing = null } = {}) {
  const calls = { inserts: [], updates: [] };
  const user = { id: OWNER_ID, email_confirmed_at: "2026-12-01T00:00:00.000Z" };
  const client = {
    calls,
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from(table) {
      const state = { table, op: "select", payload: null };
      const query = {
        select() { return query; },
        eq() { return query; },
        insert(payload) { state.op = "insert"; state.payload = payload; return query; },
        update(payload) { state.op = "update"; state.payload = payload; return query; },
        single() { return Promise.resolve(resolve(state)); },
        maybeSingle() { return Promise.resolve(resolve(state)); },
      };
      return query;
    },
  };
  function resolve(state) {
    if (state.table === "ifund_profiles")
      return { data: { account_status: "active", account_deletion_pending: false }, error: null };
    if (state.table === "ifund_legal_acceptances")
      return { data: { owner_id: OWNER_ID, terms_version: TERMS_VERSION, explicit_consent: true }, error: null };
    if (state.table === "ifund_campaigns" && state.op === "insert") {
      const row = { ...state.payload, id: DRAFT_ID, owner_id: OWNER_ID };
      calls.inserts.push(row);
      return { data: row, error: null };
    }
    if (state.table === "ifund_campaigns" && state.op === "select")
      return { data: existing, error: null };
    if (state.table === "ifund_campaigns" && state.op === "update") {
      const row = { ...(existing || {}), ...state.payload, id: DRAFT_ID, owner_id: OWNER_ID };
      calls.updates.push(state.payload);
      return { data: row, error: null };
    }
    return { data: null, error: null };
  }
  return client;
}

// My Campaigns formats the goal exactly this way (src/pages/MyCampaigns.jsx).
const money = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? `$${amount.toLocaleString()}` : "Goal not set";
};

test("editor goal 100 reaches the draft payload on create", async () => {
  const client = mockClient();
  await saveOwnerCampaign(client, editorForm("100"), { id: null, status: "draft" });
  assert.equal(client.calls.inserts.length, 1);
  assert.equal(client.calls.inserts[0].goal_amount, 100);
});

test("editor goal 100 reaches the draft payload on re-save, and the read-back row displays $100 with Publish ready", async () => {
  // The live row before the fix: created once, never updated, goal 0.00.
  const existing = { id: DRAFT_ID, owner_id: OWNER_ID, status: "draft", goal_amount: 0 };
  const client = mockClient({ existing });
  await saveOwnerCampaign(client, editorForm("100"), { id: DRAFT_ID, status: "draft", expectedStatus: "draft" });
  assert.equal(client.calls.updates.length, 1);
  assert.equal(client.calls.updates[0].goal_amount, 100);

  // Read the saved row back the way My Campaigns does (numeric arrives as
  // a string) and check the display and the publish gate.
  const readBack = { ...editorForm("100.00"), goal_amount: "100.00", status: "draft" };
  assert.equal(money(readBack.goal_amount), "$100");
  assert.equal(publishReadiness(readBack).ready, true);

  // The broken read-back: goal 0.00 shows $0 and blocks publishing.
  const broken = { ...editorForm("0.00"), goal_amount: "0.00", status: "draft" };
  assert.equal(money(broken.goal_amount), "$0");
  assert.deepEqual(publishReadiness(broken).missing, ["Enter a fundraising goal greater than zero."]);
});

test("draft autosave snapshot tracks the goal the payload would write", () => {
  const withGoal = draftAutosaveSnapshot(editorForm("100"));
  const withoutGoal = draftAutosaveSnapshot(editorForm(""));
  assert.ok(withGoal && withGoal.includes('"goal_amount":100'), withGoal);
  assert.ok(withoutGoal && withoutGoal.includes('"goal_amount":0'), withoutGoal);
  assert.notEqual(withGoal, withoutGoal);
  // "100" and "100.00" write the same value: no redundant save.
  assert.equal(draftAutosaveSnapshot(editorForm("100")), draftAutosaveSnapshot(editorForm("100.00")));
  // A missing form degrades to the empty-draft snapshot (goal 0), never a throw.
  assert.ok(draftAutosaveSnapshot(null)?.includes('"goal_amount":0'));
});

test("autosaver fires a debounced save for a dirty draft and never for a clean one", async () => {
  let saves = 0;
  const autosaver = createDraftAutosaver({ delayMs: 10, onSave: async () => { saves += 1; return true; } });
  const dirty = draftAutosaveSnapshot(editorForm("100"));

  assert.equal(autosaver.schedule(dirty, true), true);
  assert.equal(saves, 0, "save must wait for the quiet period");
  await sleep(40);
  assert.equal(saves, 1);

  // The same snapshot is now the saved state: scheduling it is a no-op.
  assert.equal(autosaver.schedule(dirty, true), false);
  await sleep(40);
  assert.equal(saves, 1);

  // A blocked save (guest, loading, or disabled editor) never fires.
  assert.equal(autosaver.schedule(draftAutosaveSnapshot(editorForm("200")), false), false);
  await sleep(40);
  assert.equal(saves, 1);
  autosaver.dispose();
});

test("autosaver retries after a failed save and stays quiet once saved", async () => {
  let attempts = 0;
  const autosaver = createDraftAutosaver({
    delayMs: 10,
    onSave: async () => { attempts += 1; return attempts > 1; },
  });
  const dirty = draftAutosaveSnapshot(editorForm("100"));
  assert.equal(autosaver.schedule(dirty, true), true);
  await sleep(40);
  assert.equal(attempts, 1, "first attempt ran and failed");
  assert.equal(autosaver.schedule(dirty, true), true, "failed save stays dirty so the next edit retries");
  await sleep(40);
  assert.equal(attempts, 2);
  assert.equal(autosaver.schedule(dirty, true), false, "successful save marks the snapshot saved");
  autosaver.dispose();
});

test("autosaver flush writes a dirty draft immediately on unmount, never a clean one", async () => {
  let saves = 0;
  const autosaver = createDraftAutosaver({ delayMs: 1000, onSave: async () => { saves += 1; return true; } });
  const dirty = draftAutosaveSnapshot(editorForm("100"));
  assert.equal(autosaver.flush(dirty, true), true);
  await sleep(10);
  assert.equal(saves, 1, "flush must not wait for the debounce delay");
  assert.equal(autosaver.flush(dirty, true), false, "flushed snapshot is now saved");
  assert.equal(autosaver.flush(draftAutosaveSnapshot(editorForm("200")), false), false, "blocked flush never saves");
  await sleep(10);
  assert.equal(saves, 1);
  autosaver.dispose();
  assert.equal(autosaver.schedule(dirty, true), false, "disposed autosaver never schedules");
  assert.equal(autosaver.flush(dirty, true), false, "disposed autosaver never flushes");
});

test("the campaign editor wires the draft autosaver (debounce + unmount flush + quiet save)", () => {
  const editor = source("../src/pages/CreateCampaign.jsx");
  assert.match(editor, /createDraftAutosaver/);
  assert.match(editor, /draftAutosaveSnapshot/);
  // The autosave runs for an existing server draft once it has loaded.
  assert.match(editor, /autosaver\.schedule\(draftSnapshot, autosaveCanSave\)/);
  // Leaving the editor flushes a dirty draft instead of dropping the edit.
  assert.match(editor, /draftAutosaver\.current\?\.flush\(flushState\.snapshot, flushState\.canSave\)/);
  // Autosaves reuse the draft save without freezing the form or flashing
  // explicit-save banners.
  assert.match(editor, /saveRef\.current\?\.\("draft", undefined, \{ autosave: true \}\)/);
  assert.match(editor, /async function save\(status, formOverride, \{ autosave = false \}/);
});

// Follow-up race (2026-12-03): a keystroke typed during an in-flight save,
// followed by instant navigation, used to be lost. The timer-fired save
// hit the editor's save lock and returned without writing, and the
// unmount flush issued during that in-flight save did the same — the
// edit was dropped with no retry. Runs are now serialised, so the
// flushed edit waits its turn and lands after the in-flight save.
test("flush during an in-flight save writes the latest edit instead of dropping it", async () => {
  const written = [];
  let live = draftAutosaveSnapshot(editorForm("100"));
  let inFlight = false;
  const autosaver = createDraftAutosaver({
    delayMs: 10,
    // Models the editor's save lock: a concurrent call is rejected.
    onSave: async () => {
      if (inFlight) return false;
      inFlight = true;
      const atStart = live;
      await sleep(40);
      written.push(atStart);
      inFlight = false;
      return true;
    },
  });
  autosaver.schedule(live, true);
  await sleep(25); // the first save is in flight
  live = draftAutosaveSnapshot(editorForm("200")); // keystroke mid-save
  assert.equal(autosaver.flush(live, true), true); // instant navigation
  await sleep(200);
  assert.equal(written.length, 2, "both the in-flight save and the flushed edit must land");
  assert.equal(written[1], live, "the flushed write is the newest edit");
  assert.equal(autosaver.savedSnapshot, live);
  autosaver.dispose();
});

test("a save scheduled during an in-flight save lands after it, never before it", async () => {
  const written = [];
  let live = draftAutosaveSnapshot(editorForm("100"));
  let inFlight = false;
  const autosaver = createDraftAutosaver({
    delayMs: 10,
    onSave: async () => {
      if (inFlight) return false;
      inFlight = true;
      const atStart = live;
      await sleep(30);
      written.push(atStart);
      inFlight = false;
      return true;
    },
  });
  autosaver.schedule(live, true);
  await sleep(25); // the first save is in flight
  live = draftAutosaveSnapshot(editorForm("200"));
  assert.equal(autosaver.schedule(live, true), true);
  await sleep(150);
  assert.deepEqual(written, [
    draftAutosaveSnapshot(editorForm("100")),
    draftAutosaveSnapshot(editorForm("200")),
  ], "the older write must never land after the newer one");
  assert.equal(autosaver.savedSnapshot, live);
  autosaver.dispose();
});

test("flush retries once when the save is lock-rejected", async () => {
  let attempts = 0;
  const autosaver = createDraftAutosaver({
    delayMs: 1000,
    onSave: async () => { attempts += 1; return attempts > 1; },
  });
  const dirty = draftAutosaveSnapshot(editorForm("100"));
  assert.equal(autosaver.flush(dirty, true), true);
  await sleep(600); // the first attempt fails fast; the single retry fires at ~400ms
  assert.equal(attempts, 2, "exactly one retry after a rejected flush");
  assert.equal(autosaver.savedSnapshot, dirty);
  autosaver.dispose();
});
