import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
test("card grids never stretch cards to row height (owner 2026-12-17)",()=>{
 const css=read("../src/index.css");
 assert.match(css,/\.ifund-card-grid \{ align-items: start; \}/);
 assert.match(css,/\.ifund-card-grid > \* \{ min-width: 0; height: auto; align-self: start; \}/);
 for(const f of ["../src/pages/Connections.jsx","../src/pages/Dashboard.jsx","../src/pages/Discover.jsx","../src/pages/PublicSubscriptionPlans.jsx","../src/pages/Blogs.jsx","../src/components/home/HomeCampaignCards.jsx"])
   assert.match(read(f),/ifund-card-grid/,f);
 assert.doesNotMatch(read("../src/pages/PublicSubscriptionPlans.jsx"),/items-stretch|flex h-full flex-col/);
 assert.doesNotMatch(read("../src/pages/Connections.jsx"),/min-h-28|minmax\(160px/);
 assert.doesNotMatch(read("../src/pages/AdminHub.jsx"),/min-h-36/);
 assert.doesNotMatch(read("../src/pages/MyMissions.jsx"),/min-h-(48|32)/);
 assert.match(read("../src/components/campaigns/CampaignVisual.jsx"),/aspect-\[16\/9\] mx-auto w-full max-w-\[calc\(11rem\*16\/9\)\]/);
 // Permission-category buttons carry the stage-color token class; the
 // page-shell gradient/min-height must stay scoped to the shell, or the
 // six buttons render 100dvh tall with empty gradient (owner 2026-12-17).
 const cosmic=read("../src/styles/ifund-next-cosmic.css");
 assert.match(cosmic,/\.ifund-experience\.ifund-stage \{/);
 assert.doesNotMatch(cosmic,/(^|\n)(html\.dark )?\.ifund-stage \{/);
 assert.match(read("../src/pages/MediaStudio.jsx"),/"9:16": "270px"/);
 assert.match(read("../src/styles/agent-companion.css"),/\.ifund-dashboard-shortcuts \{ display:grid; align-items:start;/);
 assert.match(read("../src/styles/agent-companion.css"),/\.ifund-dashboard-shortcut \{[^}]*min-height:52px/);
});
