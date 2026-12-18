import test from "node:test";
import assert from "node:assert/strict";
import { verifiedCampaignStoryRow } from "../worker/agents/agentActions.js";

test("Story save accepts exactly one matching campaign, owner, and persisted text", () => {
  const row = {id:"campaign",owner_id:"owner",story:"exact story"};
  assert.equal(verifiedCampaignStoryRow([row], "campaign", "owner", "exact story"), row);
  for (const response of [[], [row,row], [{...row,id:"other"}], [{...row,owner_id:"other"}], [{...row,story:"old"}]]) {
    assert.equal(verifiedCampaignStoryRow(response, "campaign", "owner", "exact story"), null);
  }
});
