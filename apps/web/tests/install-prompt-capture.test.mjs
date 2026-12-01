import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const webRoot = new URL("../", import.meta.url);
const read = (rel) => readFile(new URL(rel, webRoot), "utf8");

// Root cause: beforeinstallprompt fires at most once, at app boot, and the
// DownloadApp page is lazy-loaded behind the router — so a listener in its
// useEffect usually missed the event entirely. Chrome also never fires it
// without a service worker, and the repo had none: no /sw.js was served.
// These tests pin the fix: capture at boot in main.jsx, a minimal
// cache-safe service worker, and DownloadApp consuming the captured prompt.

// --- Source pins -----------------------------------------------------------

test("main.jsx captures the install prompt and registers the worker at boot", async () => {
  const main = await read("src/main.jsx");
  const lib = await read("src/lib/installPrompt.js");

  assert.match(main, /import \{ captureInstallPrompt, registerServiceWorker \} from "@\/lib\/installPrompt"/);
  assert.match(main, /captureInstallPrompt\(\);/);
  assert.match(main, /registerServiceWorker\(\);/);
  // Both run before the app renders, so no lazy page can miss the event.
  assert.ok(main.indexOf("captureInstallPrompt();") < main.indexOf("createRoot"));
  assert.ok(main.indexOf("registerServiceWorker();") < main.indexOf("createRoot"));

  // The library holds the event for late pages instead of racing the browser.
  assert.match(lib, /window\.addEventListener\("beforeinstallprompt"/);
  assert.match(lib, /event\.preventDefault\(\)/);
  assert.match(lib, /getDeferredInstallPrompt/);
  assert.match(lib, /onInstallPromptAvailable/);
  assert.match(lib, /consumeDeferredInstallPrompt/);
  // A spent prompt must be cleared, and install clears the stored copy too.
  assert.match(lib, /deferredPrompt = null/);
  assert.match(lib, /window\.addEventListener\("appinstalled"/);
  // Safe outside a browser (tests/SSR): guards before touching window.
  assert.match(lib, /typeof window === "undefined"/);

  // Registration is progressive enhancement: only when supported, and a
  // failure never throws out of boot.
  assert.match(lib, /"serviceWorker" in window\.navigator/);
  assert.match(lib, /window\.navigator\.serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(lib, /catch \{\s*return null;/);
});

test("service worker is minimal and cache-safe: it caches nothing", async () => {
  const sw = await read("public/sw.js");

  // Installability requires a fetch handler; a network passthrough is the
  // only fetch behaviour that can never serve stale content.
  assert.match(sw, /addEventListener\("fetch"/);
  assert.match(sw, /event\.respondWith\(fetch\(event\.request\)\)/);
  assert.doesNotMatch(sw, /caches\.open\(|caches\.match\(|cache\.put\(|precache/i);
  assert.doesNotMatch(sw, /CacheStorage|addAll\(/);
});

test("service worker and manifest are never served stale", async () => {
  const headers = await read("public/_headers");
  const swSection = headers.match(/\/sw\.js\s*\n\s*Cache-Control: ([^\n]+)/);
  assert.ok(swSection, "/sw.js needs its own header section");
  assert.match(swSection[1], /no-cache/);
  const manifestSection = headers.match(/\/manifest\.json\s*\n\s*Cache-Control: ([^\n]+)/);
  assert.ok(manifestSection, "/manifest.json needs its own header section");
  assert.match(manifestSection[1], /max-age=0, must-revalidate/);
});

test("DownloadApp consumes the boot-captured prompt and clears it after use", async () => {
  const download = await read("src/pages/DownloadApp.jsx");

  assert.match(download, /import \{[^}]*getDeferredInstallPrompt[^}]*\} from "@\/lib\/installPrompt"/);
  assert.match(download, /setInstallPrompt\(getDeferredInstallPrompt\(\)\)/);
  assert.match(download, /onInstallPromptAvailable\(\(event\) => setInstallPrompt\(event\)\)/);
  // The page-level listener stays as a fallback for a prompt that fires
  // while the page is mounted; the boot capture remains the primary path.
  assert.match(download, /window\.addEventListener\("beforeinstallprompt", onPrompt\)/);
  assert.match(download, /window\.addEventListener\("appinstalled", onInstalled\)/);
  // A spent prompt is cleared from the shared store, not just local state.
  assert.match(download, /consumeDeferredInstallPrompt\(\)/);

  // The earlier behaviour is kept: the button always renders when the app
  // is not installed, and without a prompt the tap shows honest per-device
  // guidance instead of claiming an install happened.
  assert.match(download, /Install IFund/);
  assert.match(download, /Add to Home Screen — the steps are below/);
  assert.match(download, /use its menu to install IFund\. The steps for your device are below/);
});

// --- Runtime pins (stubbed window, no browser) -----------------------------

test("installPrompt module captures, replays, and consumes the prompt", async () => {
  const listeners = new Map();
  const add = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    navigator: {},
    addEventListener: add,
    removeEventListener: (type, fn) => {
      listeners.set(type, (listeners.get(type) || []).filter((f) => f !== fn));
    },
  };
  try {
    const lib = await import("../src/lib/installPrompt.js");

    // Capture is idempotent: one listener, however often it is called.
    lib.captureInstallPrompt();
    lib.captureInstallPrompt();
    assert.equal((listeners.get("beforeinstallprompt") || []).length, 1);
    assert.equal((listeners.get("appinstalled") || []).length, 1);

    assert.equal(lib.getDeferredInstallPrompt(), null);
    assert.equal(lib.isAppInstalled(), false);

    let seen = null;
    const unsubscribe = lib.onInstallPromptAvailable((event) => { seen = event; });
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    for (const fn of listeners.get("beforeinstallprompt")) fn(event);
    assert.equal(event.prevented, true);
    assert.equal(lib.getDeferredInstallPrompt(), event);
    assert.equal(seen, event);

    // A late subscriber is replayed the already-captured prompt at once.
    let lateSeen = null;
    lib.onInstallPromptAvailable((e) => { lateSeen = e; });
    assert.equal(lateSeen, event);
    unsubscribe();

    // Consuming returns the prompt once and clears the shared copy.
    assert.equal(lib.consumeDeferredInstallPrompt(), event);
    assert.equal(lib.getDeferredInstallPrompt(), null);
    assert.equal(lib.consumeDeferredInstallPrompt(), null);

    // appinstalled also clears a stored prompt.
    for (const fn of listeners.get("beforeinstallprompt")) fn(event);
    assert.equal(lib.getDeferredInstallPrompt(), event);
    for (const fn of listeners.get("appinstalled")) fn();
    assert.equal(lib.getDeferredInstallPrompt(), null);

    // No service worker support: registration resolves to null, no throw.
    assert.equal(await lib.registerServiceWorker(), null);

    // Supported worker: registers exactly /sw.js; a failure resolves null.
    let registeredUrl = null;
    globalThis.window.navigator.serviceWorker = {
      register: async (url) => { registeredUrl = url; return { scope: "/" }; },
    };
    const registration = await lib.registerServiceWorker();
    assert.equal(registeredUrl, "/sw.js");
    assert.equal(registration.scope, "/");
    globalThis.window.navigator.serviceWorker = {
      register: async () => { throw new Error("not https"); },
    };
    assert.equal(await lib.registerServiceWorker(), null);
  } finally {
    delete globalThis.window;
  }
});
