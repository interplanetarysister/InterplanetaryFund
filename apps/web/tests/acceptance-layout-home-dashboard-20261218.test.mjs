// Acceptance repairs 2026-12-18: mobile header brand / floating-pill
// clearance / drawer clipping, Home hero-vs-filter counts, media-kit nav
// wrapper, Dashboard count flicker. Source contracts only — rendered
// 320/390px geometry still needs device/browser acceptance.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = read("src/components/Layout.jsx");
const home = read("src/pages/Home.jsx");
const dashboard = read("src/pages/Dashboard.jsx");
const app = read("src/App.jsx");
const navStage = read("src/styles/nav-stage.css");

test("mobile brand shrinks/wraps in its own box, never under the bell", () => {
  assert.match(layout, /flex min-w-0 flex-1 items-center gap-1/);
  assert.match(layout, /ifund-brand-title min-w-0 text-\[13px\] leading-\[1\.05\] \[overflow-wrap:anywhere\] min-\[430px\]:text-\[15px\]/);
  assert.doesNotMatch(layout, /ifund-brand-title[^"]*truncate/);
  // Help slot yields below 430px (still in drawer nav); bell/theme stay 44px.
  assert.match(layout, /hidden items-center justify-center min-\[430px\]:flex" aria-label="Visit IFund Help Center"/);
  assert.match(navStage, /\.ifund-mobile-header \.ifund-brand-title \{ min-width: 0; overflow-wrap: anywhere; \}/);
});

test("stacked floating pills clear scrollable content at <=480px", () => {
  // Stacked band top: 82 + 46 + 10 + 46 = 184px; 12.5rem = 200px clears it.
  assert.ok(12.5 * 16 > 82 + 46 + 10 + 46);
  const narrow = navStage.slice(navStage.indexOf("@media (max-width: 480px)"));
  assert.match(narrow, /\.ifund-shell \[data-page-scroll\],\s*\.ifund-global-companion-main \.ifund-public \{[^}]*padding-bottom: calc\(12\.5rem \+ env\(safe-area-inset-bottom\)\);/s);
  assert.match(narrow, /scroll-padding-bottom: calc\(12\.5rem \+ env\(safe-area-inset-bottom\)\);/);
});

test("drawer nav scrolls with bottom padding; orbit card cannot clip it", () => {
  assert.match(layout, /ifund-drawer[^"]*pb-\[max\(0\.75rem,env\(safe-area-inset-bottom\)\)\]/);
  assert.match(layout, /ifund-your-orbit mx-3 mb-4 mt-3 shrink-0/);
  assert.match(navStage, /\.ifund-drawer \.ifund-sidebar-nav \{[^}]*padding-bottom: calc\(1\.5rem \+ env\(safe-area-inset-bottom\)\);[^}]*scroll-padding-bottom: 1\.5rem;/s);
});

test("home hero total and cards subset are distinctly labelled, one fetch", () => {
  assert.match(home, /active missions in orbit right now/);
  assert.match(home, /generalCampaigns\.length < homeCampaigns\.length/);
  assert.match(home, /showing <span className="ifund-tabular font-bold">\{generalCampaigns\.length\}<\/span> below/);
  assert.match(home, /homeCampaigns\.length >= 100 \? "100\+" : homeCampaigns\.length/);
});

test("media kit renders inside the standard Layout nav wrapper", () => {
  const layoutAt = app.indexOf("<Route element={<Layout />}>");
  const mediaKitAt = app.indexOf('<Route path="/media-kit" element={<MediaKit />} />');
  assert.ok(layoutAt !== -1 && mediaKitAt > layoutAt, "media-kit route is nested under Layout");
  assert.equal(app.split('path="/media-kit"').length - 1, 1, "exactly one media-kit route");
  assert.match(app, /path="\/press" element=\{<Navigate to="\/media-kit" replace \/>\}/);
});

test("dashboard counts skeleton until the resolved fetch, never flash 0", () => {
  assert.match(dashboard, /campaignsPending/);
  assert.match(dashboard, /onChange: next => \{ if \(alive\) applyAccount\(next\); \}/);
  assert.match(dashboard, /aria-busy=\{campaignsPending \|\| undefined\}/);
  assert.match(dashboard, /Campaign snapshot — loading your campaign counts/);
  // Load error shows an honest dash, not a fabricated zero.
  assert.match(dashboard, /myCampaignError \? "—" : stat\.value/);
  assert.match(dashboard, /publicPending/);
});
