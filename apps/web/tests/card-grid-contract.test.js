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
 assert.doesNotMatch(read("../src/pages/MyMissions.jsx"),/min-h-48/);
 assert.match(read("../src/components/campaigns/CampaignCard.jsx"),/aspect-\[16\/9\] max-h-44/);
});
