import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
test("one persistent agent panel spans both public and member routes",()=>{
 const app=read("../src/App.jsx");
 const layout=read("../src/components/Layout.jsx");
 const dock=read("../src/components/agents/GlobalAgentCompanion.jsx");
 const panel=read("../src/components/agents/AgentSidePanel.jsx");
 assert.match(app,/<GlobalAgentCompanion><AppRoutes \/><\/GlobalAgentCompanion>/);
 assert.match(dock,/ifund-open-agent/);
 assert.match(dock,/Ask ZENITH/);
 assert.match(dock,/<AgentSidePanel/);
 assert.doesNotMatch(layout,/<AgentSidePanel/);
 assert.match(panel,/enabled: permitted && verified\?\.id === owner/);
 assert.doesNotMatch(panel,/ifund_story_subscription/);
 assert.match(panel,/setQuestion\(text\)/);
 assert.match(panel,/canAskAgentWithSavedPermission/);
});
test("free site navigation remains available without bypassing AI authorization",()=>{
 const panel=read("../src/components/agents/AgentSidePanel.jsx");
 const css=read("../src/styles/agent-companion.css");
 assert.match(panel,/aria-label="Quick site navigation"/);
 assert.match(panel,/to="\/help"/);
 assert.match(panel,/to="\/create\?manual=1"/);
 assert.match(panel,/to="\/discover"/);
 assert.match(css,/ifund-global-agent-launcher:focus-visible/);
 assert.match(css,/max-width:767px/);
});
test("signed-out rail shows labelled Log in beside public Ask ZENITH, neutral while loading",()=>{
 const dock=read("../src/components/agents/GlobalAgentCompanion.jsx");
 assert.match(dock,/const \{ status: sessionStatus, user \} = useAuthSession\(\);/);
 assert.match(dock,/className=\{"ifund-global-pill-rail"/);
 // Log in pill: visible text label, not icon-only, beside Ask ZENITH.
 assert.match(dock,/<span>\{signedIn \? "Account" : "Log in"\}<\/span>/);
 assert.match(dock,/aria-label=\{signedIn \? "Open my account profile" : "Log in to Interplanetary Fund"\}/);
 assert.match(dock,/to=\{signedIn \? "\/profile" : "\/login"\}/);
 // Loading: neutral placeholder holds the slot, no Log in/Account flash.
 assert.match(dock,/sessionStatus === "loading" \? \(/);
 assert.match(dock,/ifund-global-account-launcher is-loading/);
 // Ask ZENITH stays public (signed-out included), off home only.
 assert.match(dock,/\{!isHome && activeAgent == null && <button/);
});
