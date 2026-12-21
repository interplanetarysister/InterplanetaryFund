import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source=readFileSync(new URL("../src/pages/Connections.jsx",import.meta.url),"utf8");
// The Connections page is a shell over the shared hook and detail panel;
// the state machine moved to the hook, the panel JSX to the panel, and the
// host check to connectionLoginHosts.mjs.
const hook=readFileSync(new URL("../src/hooks/useConnectionWorkspace.js",import.meta.url),"utf8");
const panel=readFileSync(new URL("../src/components/connections/ConnectionDetailPanel.jsx",import.meta.url),"utf8");
const loginHosts=readFileSync(new URL("../src/lib/connectionLoginHosts.mjs",import.meta.url),"utf8");

// The redesigned TETHER page selects platforms by query parameter, not the
// deprecated local selectedProvider state. Assert current behavior rather than
// anchoring tests to removed component variable names.
test("TETHER shows connection totals and selected-provider instructions",()=>{
  assert.match(source,/Connection overview/);
  assert.match(source,/>Actively connected</);
  assert.match(source,/>Available to connect</);
  assert.match(source,/CONNECTION_PLATFORMS\.filter/);
  assert.match(source,/selectedConnectionPlatform\(requested\)/);
  assert.match(source,/aria-pressed=\{active\}/);
  assert.match(source,/onClick=\{\(\)=>choosePlatform\(platform\)\}/);
  // choosePlatform merges into existing params so embedding in
  // /permissions?section=platforms does not drop the section.
  assert.match(source,/new URLSearchParams\(previous\)/);
  assert.match(source,/next\.set\("connect", platform\.id\)/);
  assert.doesNotMatch(source,/setParams\(\{connect:platform\.id\}\)/);
  assert.match(panel,/id="connection-details"/);
});
test("connection state never implies permission to publish outside IFund",()=>{
  assert.match(hook,/row\.status==="connected" && Boolean\(row\.verified_at\)/);
  assert.match(panel,/connectionCapabilityReadiness\(\{record:account,authorizationEnabled:canStart\}\)/);
  assert.match(source,/chooseHelp\(helpConsent\?\.enabled!==true\)/);
  assert.match(panel,/you approve and post each one/);
  assert.match(panel,/Auto-post agent drafts \(Premium\)/);
  assert.match(panel,/Review each share before posting outside IFund/);
  assert.match(hook,/providerReady\[selectedOAuth\]===true/);
  assert.match(panel,/adminStatus==="admin"/);
});
test("member-managed account operations remain identity-, provider-, and URL-verified",()=>{
  assert.match(panel,/Confirm disconnect/);
  assert.match(hook,/payload\.provider!==selectedOAuth/);
  assert.match(hook,/if \(!hostIsTrusted\(selectedOAuth,payload\.authorization_url\)\)/);
  assert.match(loginHosts,/u\.protocol==="https:"/);
  assert.match(hook,/client\.from\("ifund_connections"\)/);
  assert.match(hook,/\.eq\("owner_id",user\.id\)/);
  assert.match(hook,/busyLock\.current=true/);
  assert.match(hook,/validatePublicConnectionLink\(selected\.id,/);
});
