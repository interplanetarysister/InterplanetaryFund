import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONNECTION_PLATFORMS,
  OAUTH_PLATFORM_IDS,
  brandIconColor,
  connectedGlowStyle,
  connectionIconState,
  hexToRgba,
  platformBrandColor,
  relativeLuminance,
  selectedConnectionPlatform,
} from "../src/lib/connectionCatalog.mjs";

// The Connections surface is a shell over the shared hook + detail panel
// (also used by onboarding); read all three so assertions follow the code.
const page = readFileSync(new URL("../src/pages/Connections.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/components/connections/ConnectionDetailPanel.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/hooks/useConnectionWorkspace.js", import.meta.url), "utf8");
const companionCss = readFileSync(new URL("../src/styles/agent-companion.css", import.meta.url), "utf8");

const HEX = /^#[0-9A-F]{6}$/;

// Task (D): available platforms show brand color, connected platforms glow.
// Task (B): the icon grid, stats and panel survive the narrow panel-open state.

test("every platform has a real brand color; only the generic entry keeps slate", () => {
  assert.equal(CONNECTION_PLATFORMS.length, 50); // +Todoist
  for (const platform of CONNECTION_PLATFORMS) {
    const brand = platformBrandColor(platform);
    assert.match(brand, HEX, platform.id + " brand color");
  }
  const slate = CONNECTION_PLATFORMS.filter(p => platformBrandColor(p) === "#64748B");
  assert.deepEqual(slate.map(p => p.id), ["custom"]);
});

test("near-black display colors are only the genuinely monochrome brands", () => {
  const nearBlack = CONNECTION_PLATFORMS
    .filter(p => relativeLuminance(platformBrandColor(p)) < 0.02)
    .map(p => p.id)
    .sort();
  assert.deepEqual(nearBlack, ["github", "notion", "threads", "x"]);
});

test("light brand colors are darkened until visible on the white icon chip", () => {
  for (const light of ["#FFDD00", "#FF90E8", "#F9AB00", "#05CE78", "#00B0FF"]) {
    const display = brandIconColor(light);
    assert.match(display, HEX, light);
    assert.notEqual(display, light, light + " must be darkened");
    assert.ok(relativeLuminance(display) <= 0.35, light + " -> " + display + " still too light");
  }
  for (const dark of ["#1877F2", "#000000", "#E60023", "#0A66C2", "#9146FF"]) {
    assert.equal(brandIconColor(dark), dark, dark + " must be left unchanged");
  }
  assert.equal(brandIconColor("not-a-color"), "#64748B");
});

test("connection icon state is honest about what can actually start", () => {
  const gofundme = selectedConnectionPlatform("gofundme");
  const gmail = selectedConnectionPlatform("gmail");
  const facebook = selectedConnectionPlatform("facebook");
  assert.equal(connectionIconState(gofundme, { connected: false, providerReady: {} }), "available");
  assert.equal(connectionIconState(gmail, { connected: false, providerReady: {} }), "available");
  assert.equal(connectionIconState(facebook, { connected: false, providerReady: {} }), "unavailable");
  assert.equal(connectionIconState(facebook, { connected: false, providerReady: { facebook_pages: true } }), "available");
  assert.equal(connectionIconState(facebook, { connected: false, providerReady: { facebook_pages: false } }), "unavailable");
  // A verified record wins over readiness: connected is connected.
  assert.equal(connectionIconState(facebook, { connected: true, providerReady: {} }), "connected");
  assert.equal(connectionIconState(facebook, { connected: true, providerReady: { facebook_pages: true } }), "connected");
  assert.equal(connectionIconState(null), "unavailable");
  // Every secure platform maps to a real OAuth provider id.
  for (const platform of CONNECTION_PLATFORMS.filter(p => p.method === "secure")) {
    assert.ok(OAUTH_PLATFORM_IDS[platform.id], platform.id + " needs an OAuth provider id");
  }
});

test("the connected glow is a brand-color ring plus outer glow, not a status dot", () => {
  const glow = connectedGlowStyle(selectedConnectionPlatform("youtube"));
  assert.match(glow.boxShadow, /0 0 0 2px #FF0000/);
  assert.match(glow.boxShadow, /0 0 18px 3px rgba\(255,0,0,0\.45\)/);
  assert.match(glow.boxShadow, /0 0 42px 6px rgba\(255,0,0,0\.22\)/);
  assert.equal(hexToRgba("#1877F2", 0.5), "rgba(24,119,242,0.5)");
});

test("colored-available and glowing-connected states are wired into the page", () => {
  assert.match(page, /tone=\{state==="not_set_up"\|\|state==="checking"\?"muted":"color"\}/);
  assert.match(page, /\?color=" \+ encodeURIComponent\(displayColor\)/);
  assert.match(page, /data-connection-state=\{state\}/);
  assert.match(page, /aria-label=\{platform\.name\+" — "\+stateLabel\}/);
  assert.match(page, /style=\{state==="connected"\?connectedGlowStyle\(platform\):undefined\}/);
  assert.match(page, /connectedGlowStyle\(provider\)/);
  assert.match(page, /BrandMark platform=\{provider\} tone="color"/);
  assert.match(page, /tone=\{selectedState==="unavailable"\?"muted":"color"\} glow=\{selectedState==="connected"\}/);
  // The glow must stay distinct from the cyan selected-platform outline.
  assert.match(page, /ring-2 ring-primary\/30/);
  assert.match(page, /const status=statusFor\(platform\);/);
  assert.match(page, /connectionStatus\(platform, \{/);
  // Unavailable platforms keep the muted (dimmed, still brand-colored)
  // icon and an honest title.
  assert.match(page, /Secure sign-in not set up yet/);
  // Signed-out members are told to sign in, not that the provider is unset up.
  assert.match(page, /Sign in to connect \{selected\.name\} securely/);
  assert.match(page, /isn&apos;t set up yet/);
});

test("the platform grid sizes to its container, not the viewport", () => {
  assert.match(page, /ifund-card-grid grid grid-cols-3 gap-2 sm:grid-cols-\[repeat\(auto-fill,minmax\(112px,1fr\)\)\]/);
  assert.doesNotMatch(page, /md:grid-cols-7/);
  assert.doesNotMatch(page, /lg:grid-cols-8/);
  assert.doesNotMatch(page, /sm:grid-cols-5/);
  // A label can never spill into the next tile, however narrow the column,
  // and never breaks mid-word: break-normal wraps only between words and
  // the 112px tile fits the longest single-word name ("WordPress.com").
  assert.match(page, /min-h-\[6rem\] min-w-0 flex-col items-center justify-center gap-1\.5 overflow-hidden/);
  assert.match(page, /<span title=\{platform\.name\} className="w-full min-w-0 break-normal">\{platform\.name\}<\/span>/);
});

test("the overview stats cannot wrap mid-word when the column narrows", () => {
  assert.match(page, /ifund-card-grid grid max-w-3xl grid-cols-2 gap-2 sm:grid-cols-4/);
  assert.doesNotMatch(page, /col-span-2/);
  assert.match(page, /min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-\[11px\] leading-tight text-muted-foreground">Actively connected/);
  assert.match(page, /min-w-0 rounded-2xl border border-border bg-card p-3"><p className="break-words text-\[11px\] leading-tight text-muted-foreground">Saved public pages/);
});

test("page bottom clears the fixed Account / Ask IFund pills", () => {
  assert.match(page, /pb-36 pt-8 sm:px-6 sm:pt-10 md:pb-28/);
});

test("the agent-switcher row wraps so ASTROLABE is never cut off", () => {
  const choices = companionCss.match(/\.ifund-agent-panel-choices \{[^}]*\}/);
  assert.ok(choices, "panel choices rule exists");
  assert.match(choices[0], /flex-wrap:wrap/);
  assert.doesNotMatch(choices[0], /overflow-x:auto/);
  assert.match(companionCss, /\.ifund-agent-panel-choices button \{[^}]*min-height:58px/);
});

test("connected glow stays visible for near-black brands in dark mode", () => {
  // X, Threads, GitHub and Notion are genuinely monochrome; a black ring
  // on the dark card would disappear, so the glow lifts to a light neutral
  // while the icon itself keeps the true brand color.
  for (const id of ["x", "github", "notion", "threads"]) {
    const platform = CONNECTION_PLATFORMS.find((p) => p.id === id);
    assert.ok(platform, id + " exists");
    assert.ok(relativeLuminance(platformBrandColor(platform)) < 0.05, id + " is near-black");
    const glow = connectedGlowStyle(platform);
    assert.match(glow.boxShadow, /#E2E8F0/);
    assert.doesNotMatch(glow.boxShadow, /#000000|#181717|#101010/);
  }
  // An ordinary brand keeps its own color in the ring.
  const youtube = CONNECTION_PLATFORMS.find((p) => p.id === "youtube");
  assert.match(connectedGlowStyle(youtube).boxShadow, /#FF0000/);
});

test("the overview stats count secure states from the shared status source", () => {
  // "Available to connect" counts only secure sign-in that is actually
  // configured (never link/guide shortcuts, never unset-up providers), and
  // "Secure sign-in not set up yet" is its own honest count — both from
  // the same connectionStatus the tiles and analysis Groups stage render.
  assert.match(page, /p\.method === "secure" && statusFor\(p\)\.state === "available"/);
  assert.match(page, /p\.method === "secure" && statusFor\(p\)\.state === "not_set_up"/);
  assert.match(page, />Available to connect</);
  assert.match(page, />Secure sign-in not set up yet</);
  assert.doesNotMatch(page, />Available to add</);
});
