import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_WORKSPACES } from "../src/lib/agentWorkspaces.mjs";
import { agentWorkspaceHref, parseAgentFeatureSelection } from "../src/lib/agentFeatureRoutes.mjs";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const sql = read("../../../supabase/migrations/20261113_ifund_strategy_readiness.sql");
const ui = read("../src/pages/CampaignStrategy.jsx");
const app = read("../src/App.jsx");

test("Strategy's no-inference tool reads only the caller's campaign records", () => {
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /ifund_current_account_is_active\(\)/);
  assert.match(sql, /where c\.owner_id=v_uid/);
  assert.match(sql, /revoke all on function public\.ifund_owner_campaign_strategy_readiness\(\) from public,anon/);
  assert.doesNotMatch(sql, /insert into|update public\.ifund_campaigns|delete from public\.ifund_campaigns/i);
});

test("Strategy workspace gives safe, non-autonomous editing guidance", () => {
  assert.match(ui, /rpc\("ifund_owner_campaign_strategy_readiness"\)/);
  assert.match(ui, /No new AI inference, grant submissions or fundraising claims/);
  assert.match(ui, /checks met/);
  assert.match(ui, /Cover check verifies only that a reference exists/);
  assert.match(ui, /\/campaigns\/"/);
  // Sprint 6 (2026-11-25): /strategy folds into the tabbed Agents page;
  // the legacy route stays a MemberAccess-guarded redirect to the Strategy tab.
  assert.match(app, /path="\/strategy" element=\{<MemberAccess><LegacyAgentsRedirect tab="strategy" \/><\/MemberAccess>\}/);
  assert.equal(AGENT_WORKSPACES.find(x=>x.service==="strategy_agent")?.path,"/strategy");
});

test("Strategy analysis page connects the Story Agent for editing a campaign story", () => {
  const campaign = "11111111-1111-4111-8111-111111111111";
  // The deep link the page renders must open the Story Agent workspace with
  // this campaign preselected (AgentsTeam renders StoryAgent for
  // ?agent=story&campaign=<id>); a plain string URL here would bypass the
  // validated campaign-selection contract in agentFeatureRoutes.
  assert.match(ui, /import \{ agentWorkspaceHref \} from "@\/lib\/agentFeatureRoutes\.mjs"/);
  assert.match(ui, /agentWorkspaceHref\("story", item\.campaign_id\)/);
  assert.equal(agentWorkspaceHref("story", campaign), `/agents?agent=story&campaign=${campaign}`);
  const parsed = parseAgentFeatureSelection(`?agent=story&campaign=${campaign}`);
  assert.equal(parsed.identity, "story");
  assert.equal(parsed.campaignId, campaign);
  assert.equal(parsed.invalidCampaign, false);
  // Story findings offer the agent next to the plain-editor field link, and
  // every campaign card offers story-agent editing beside "Edit campaign".
  assert.match(ui, /fieldId\(finding\) === "campaign-story"/);
  assert.match(ui, /Edit this story with the Story Agent/);
  assert.match(ui, /Edit story with the Story Agent/);
  // The plain-editor route is preserved: the agent link is an addition, not
  // a replacement for opening the campaign field directly.
  assert.match(ui, /\/campaigns\/" \+ encodeURIComponent\(item\.campaign_id\) \+ "\/edit#campaign-story"/);
});
