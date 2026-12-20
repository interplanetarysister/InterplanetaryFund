import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectAgentAction, extractPurpose } from "./agentActions.js";
import { findDuplicateDraft, stripInstructionMeta } from "./campaignTodo.mjs";

const OWNER = "11111111-1111-4111-8111-111111111111";

test("cover register RPC qualifies ledger columns (42702 ambiguity)", () => {
  const sql = readFileSync(new URL(
    "../../supabase/migrations/20261220080000_ifund_cover_register_rpc_ambiguity_fix.sql",
    import.meta.url), "utf8");
  assert.match(sql, /from public\.ifund_public_cover_objects o\s+where o\.owner_id = v_owner/);
  assert.match(sql, /where o\.created_at > now\(\)/);
  assert.doesNotMatch(sql, /where owner_id = v_owner/);
});

test("attach/retry cover on existing draft never routes to create", () => {
  for (const text of [
    'Attach a cover to my existing draft titled "Cover Proof — delete me". Do not create a new draft.',
    "Retry the cover artwork for my existing campaign draft.",
    "Add cover artwork to the draft campaign \"Cover Proof — delete me\" instead of creating a new one.",
  ]) {
    const action = detectAgentAction(text);
    assert.equal(action?.kind, "attach_campaign_cover", text);
  }
  const create = detectAgentAction(
    'Create a private draft campaign with required title label, use verbatim: "Cover Proof — delete me". Purpose: Help a neighborhood animal shelter pantry stock pet food. Goal $500. Do not publish.');
  assert.equal(create?.kind, "create_campaign");
  assert.equal(create.requiredTitleLabel, "Cover Proof — delete me");
});

test("instruction adjectives do not leak into purpose/title subject", () => {
  const brief = 'Create a private draft campaign, required title label, use verbatim: "Cover Proof — delete me". Purpose: Help a neighborhood animal shelter pantry stock pet food. Goal $500. Do not publish.';
  const purpose = extractPurpose(brief);
  assert.doesNotMatch(purpose, /private|,\./i);
  assert.match(purpose, /neighborhood animal shelter pantry/);
  assert.doesNotMatch(stripInstructionMeta(brief), /Private,\.\./);
});

test("duplicate guard matches clean label against label-prefixed draft", () => {
  const rows = [{ id: "a", owner_id: OWNER, status: "draft",
    title: "Cover Proof — delete me — Support for a neighborhood animal shelter pantry" }];
  assert.equal(findDuplicateDraft(rows,
    { title: "Cover Proof — delete me", ownerId: OWNER,
      label: "Cover Proof — delete me" })?.id, "a");
  assert.equal(findDuplicateDraft(rows,
    { title: "Something else entirely", ownerId: OWNER }), null);
});
