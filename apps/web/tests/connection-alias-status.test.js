import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchesStoredConnection, CONNECTION_PROVIDER_ALIASES } from "../src/lib/connectionCatalog.mjs";
// The alias match and the verified-timestamp gate live in the shared hook;
// the "Finish connecting" label lives in the shared detail panel.
const hook=readFileSync(new URL("../src/hooks/useConnectionWorkspace.js",import.meta.url),"utf8");
const panel=readFileSync(new URL("../src/components/connections/ConnectionDetailPanel.jsx",import.meta.url),"utf8");

test("TETHER recognizes existing provider aliases rather than showing false disconnected state",()=>{
 assert.deepEqual(CONNECTION_PROVIDER_ALIASES.facebook_pages,["facebook_pages","facebook"]);
 assert.deepEqual(CONNECTION_PROVIDER_ALIASES.instagram,["instagram","instagram_business"]);
 assert.equal(matchesStoredConnection({provider:"facebook"},"facebook_pages"),true);
 assert.equal(matchesStoredConnection({provider:"instagram_business"},"instagram"),true);
 assert.equal(matchesStoredConnection({provider:"youtube_channel"},"youtube"),true);
 assert.equal(matchesStoredConnection({provider:"twitter"},"x"),true);
 assert.equal(matchesStoredConnection({provider:"unknown"},"x"),false);
 assert.match(hook,/matchesStoredConnection\(row,selectedOAuth\)/);
});
test("TETHER never counts a connected record as active until verification has a timestamp",()=>{
 assert.match(hook,/row\.status==="connected" && Boolean\(row\.verified_at\)/);
 assert.match(panel,/Finish connecting/);
 assert.match(hook,/providerReady\[selectedOAuth\]===true/);
});
