import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

// A11y chunk 9: primary-navigation touch targets. Scan of Layout (sidebar
// links/toggles min-h-11, mobile header actions min-w/min-h-[44px], drawer
// close p-3 around a 20px icon = 44px), Home header (min-h-11 links and
// theme toggle) and MobileBottomNav (min-h-[56px] tabs) found every control
// already at or over the 44px target minimum. The exception was the mobile
// app frame (MobileStoreApp): its header home link wrapped the 32px
// BrandLogo "sm" mark with no min-height, so the hit area was only ~32px
// tall, and its footer navigation links were bare text-xs underlines
// (~16px tall). Fix grows only the hit area to min-h-11 (44px, matching the
// rest of the navigation); logo, text, routes and layout are unchanged.
// The header Help link already had min-h-11 but rendered as a plain inline
// box, so its label sat at the top of the 44px area — it now centres like
// every other nav control.

test("mobile app header home link has a 44px hit area", () => {
  const code = src("MobileStoreApp.jsx");
  assert.match(
    code,
    /<Link to="\/" aria-label="Interplanetary Fund home" className="inline-flex min-h-11 items-center gap-2 rounded-lg/,
    "home link is at least 44px tall (logo mark itself stays 32px)",
  );
  assert.match(
    code,
    /<Link to="\/help" className="inline-flex min-h-11 items-center rounded-lg border/,
    "Help link centres its label inside its existing 44px hit area",
  );
});

test("mobile app footer navigation links have 44px hit areas", () => {
  const code = src("MobileStoreApp.jsx");
  for (const [to, label] of [
    ["/terms", "Terms"],
    ["/privacy", "Privacy"],
    ["/delete-account", "Delete account"],
    ["/help", "Support"],
  ]) {
    assert.match(
      code,
      new RegExp(
        `<Link to="${to.replace("/", "\\/")}" className="inline-flex min-h-11 items-center underline">${label}</Link>`,
      ),
      `${label} footer link is at least 44px tall`,
    );
  }
});

test("mobile app navigation destinations and tab size are unchanged", () => {
  const code = src("MobileStoreApp.jsx");
  assert.match(code, /"flex min-h-12 flex-col items-center justify-center/);
  for (const route of ["/discover", "/saved", "/plan", "/account"]) {
    assert.ok(code.includes(`"${route}"`), route);
  }
  assert.match(code, /<BrandLogo size="sm" nameClassName="text-slate-100"\/>/);
});
