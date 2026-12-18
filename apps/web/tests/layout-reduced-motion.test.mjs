import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("responsive layout honors OS reduced motion without deleting existing navigation",()=>{
 const layout=readFileSync(new URL("../src/components/Layout.jsx",import.meta.url),"utf8");
 // A legacy redirect may replace the Outlet before a delayed exit finishes.
 // The shell must never apply a queued opacity-0/translated exit to the live route.
 assert.doesNotMatch(layout,/AnimatePresence|<motion\.div|opacity:\s*0/);
 assert.match(layout,/className="ifund-page-settle"><Outlet \/>/);
 const styles=readFileSync(new URL("../src/styles-connected-interactions.css",import.meta.url),"utf8");
 assert.match(styles,/@keyframes ifund-page-settle \{[^\n]*to \{ opacity: 1; transform: none; \}/);
 assert.match(styles,/\.ifund-page-settle \{ animation: ifund-page-settle 240ms ease-out both; \}/);
 assert.match(styles,/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.ifund-page-settle \{ animation: none !important; \}/);
 const model=readFileSync(new URL("../src/lib/navModel.mjs",import.meta.url),"utf8"); // Slice 3 nav model
 for(const route of ["/events","/agents","/create","/discover","/community"]){
   assert.ok(model.includes('to: "'+route+'"'),"Existing navigation preserved: "+route);
 }
});
