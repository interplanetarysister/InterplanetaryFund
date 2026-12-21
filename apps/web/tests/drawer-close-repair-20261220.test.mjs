// Drawer-close crash repair 2026-12-20: the drawer effect cleanup
// referenced desktopQuery/onDesktop from a different effect's scope,
// throwing ReferenceError on every close and crashing to the error
// screen. Also: Photos anchor overshoot, solo gallery centering,
// Our Story consistent simple nav.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("drawer cleanup references only in-scope values; focus returns to menu button", () => {
  const layout = read("src/components/Layout.jsx");
  // The matchMedia listener is removed in the effect that created it.
  const firstEffect = layout.slice(layout.indexOf("const desktopQuery"), layout.indexOf("Real Transmissions"));
  assert.match(firstEffect, /desktopQuery\.removeEventListener/);
  // Drawer-open effect cleanup must not reference out-of-scope names.
  const drawerEffect = layout.slice(layout.indexOf("previouslyFocused"), layout.indexOf("visibleAdminItems"));
  assert.doesNotMatch(drawerEffect, /desktopQuery|onDesktop/);
  assert.match(drawerEffect, /document\.body\.style\.overflow = previousOverflow/);
  assert.match(drawerEffect, /menuButtonRef\.current/);
  assert.match(layout, /ref=\{menuButtonRef\} onClick=\{\(event\) => \{ if \(isTactileActivation\(event\)\) hapticSurface\(\); setOpen\(true\); \}\}/);
  // All close paths still wired.
  assert.match(layout, /ifund-drawer-backdrop[^>]*onClick=\{\(\) => setOpen\(false\)\}/);
  assert.match(layout, /aria-label="Close navigation"/);
  assert.match(layout, /e\.key === "Escape"/);
});

test("section step cards scroll once to the target, no hash double-jump", () => {
  const kit = read("src/components/ui/StageKit.jsx");
  assert.match(kit, /startsWith\("#"\)/);
  assert.match(kit, /scrollIntoView\(\{ block: "start"/);
  assert.match(kit, /e\.preventDefault\(\)/);
  const detail = read("src/pages/CampaignDetail.jsx");
  assert.match(detail, /id="campaign-images" tabIndex=\{-1\} className="scroll-mt-24/);
});

test("solo gallery item spans and centers, whole image contain", () => {
  const detail = read("src/pages/CampaignDetail.jsx");
  assert.match(detail, /gallery\.length === 1 \? "col-span-2 sm:col-span-3 mx-auto w-full max-w-2xl"/);
  assert.match(detail, /object-contain object-center/);
});

test("Our Story: slim consistent top nav plus bottom nav", () => {
  const story = read("src/pages/OurStory.jsx");
  assert.match(story, /aria-label="IFund"/);
  assert.match(story, /to="\/discover"[^>]*>Discover</);
  assert.match(story, /to="\/create"[^>]*>Launch</);
  assert.match(story, /<MobileBottomNav/);
});
