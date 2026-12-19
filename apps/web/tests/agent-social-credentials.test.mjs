import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const component = readFileSync(
  new URL("../src/components/permissions/AgentSocialCredentials.jsx", import.meta.url), "utf8");
const hub = readFileSync(
  new URL("../src/pages/ManagePermissions.jsx", import.meta.url), "utf8");

test("credentials card uses the agent-credentials contract with a Bearer session token", () => {
  assert.match(component, /authClient\(\)\.auth\.getSession\(\)/);
  assert.match(component, /Authorization: "Bearer " \+ data\.session\.access_token/);
  assert.match(component, /credentialsJson\("\/api\/agent-credentials"\)/);
  assert.match(component, /agent_handle: "nexus"/);
  assert.match(component, /expires_in_days: expiresInDays/);
  assert.match(component, /rate_limit_per_hour: 60/);
  assert.match(component, /"\/api\/agent-credentials\/" \+ encodeURIComponent\(credential\.id\) \+ "\/revoke"/);
  assert.match(component, /auto_post_eligible/);
});

test("the token is shown once, copyable, and never stored or logged", () => {
  assert.match(component, /shown once/i);
  assert.match(component, /save it in your password manager/i);
  assert.match(component, /readOnly value=\{issuedToken\}/);
  assert.match(component, /navigator\.clipboard\.writeText\(issuedToken\)/);
  assert.match(component, /Done — hide token/);
  assert.match(component, /setIssuedToken\(""\)/);
  assert.doesNotMatch(component, /console\./);
  assert.doesNotMatch(component, /localStorage|sessionStorage/);
});

test("list, issue, and revoke are plain-words, confirmed, and accessible", () => {
  assert.match(component, /post on the IFund feed as you/i);
  assert.match(component, /Automated posting is a Premium feature/);
  assert.match(component, /draft-only/);
  assert.match(component, /scopeWords\(credential\.scopes\)/);
  assert.match(component, /Expires \{formatDate\(credential\.expires_at\)\}/);
  assert.match(component, /Last used/);
  assert.match(component, /<option value=\{30\}>30 days<\/option>/);
  assert.match(component, /<option value=\{90\}>90 days<\/option>/);
  assert.match(component, /Issue credential/);
  assert.match(component, /Revoke this credential\?/);
  assert.match(component, /Yes, revoke/);
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /aria-label="Credential expiry"/);
  assert.match(component, /min-h-11/);
  assert.match(component, /min-h-12/);
});

test("ManagePermissions mounts the card under AI, below AI Assistance", () => {
  assert.match(hub, /import AgentSocialCredentials from "@\/components\/permissions\/AgentSocialCredentials";/);
  const ai = hub.slice(hub.indexOf('open==="ai"'));
  assert.ok(ai.indexOf("<AIPermissionPreferences />") < ai.indexOf("<AgentSocialCredentials />"));
});
