// Global install-prompt capture for the IFund web app.
//
// `beforeinstallprompt` fires at most once per page load, shortly after app
// boot, and only while a listener is attached. DownloadApp is lazy-loaded
// behind the router, so a listener registered in its useEffect usually misses
// the event entirely — and Chrome only fires it once the install criteria
// (valid manifest + a service worker with a fetch handler) are met. This
// module is imported by main.jsx, so the listener is attached before any
// page loads; DownloadApp reads the captured event from here instead of
// racing the browser for it.
//
// No install is ever claimed: without a deferred prompt the download page
// still shows honest per-device guidance (Safari never fires this event).

let deferredPrompt = null;
const subscribers = new Set();
let capturing = false;

export function isAppInstalled() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)")?.matches === true
    || window.navigator?.standalone === true;
}

export function getDeferredInstallPrompt() {
  return deferredPrompt;
}

// Take the stored prompt and clear it. A deferred prompt is single-use:
// after prompt() resolves, re-prompting with the spent event does nothing,
// so the shared copy must be cleared alongside the page's local state.
export function consumeDeferredInstallPrompt() {
  const prompt = deferredPrompt;
  deferredPrompt = null;
  return prompt;
}

// Subscribe for a prompt that arrives after this call. If one was already
// captured at boot, the callback runs immediately with it. Returns an
// unsubscribe function.
export function onInstallPromptAvailable(callback) {
  subscribers.add(callback);
  if (deferredPrompt) callback(deferredPrompt);
  return () => {
    subscribers.delete(callback);
  };
}

function handleBeforeInstallPrompt(event) {
  event.preventDefault();
  deferredPrompt = event;
  for (const callback of [...subscribers]) callback(event);
}

function handleAppInstalled() {
  deferredPrompt = null;
}

// Attach the global listeners exactly once. Safe to call in non-browser
// environments (tests, SSR): it no-ops when there is no window.
export function captureInstallPrompt() {
  if (typeof window === "undefined" || capturing) return;
  capturing = true;
  window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleAppInstalled);
}

// Register the minimal service worker at /sw.js. Chrome requires a service
// worker with a fetch handler before it fires beforeinstallprompt at all;
// the worker itself caches nothing (see public/sw.js), so it can never
// serve stale content. Registration failure (non-HTTPS origin, browser
// without support) is not fatal: the download page keeps its guided
// fallback, and boot never throws because of it.
export async function registerServiceWorker() {
  if (typeof window === "undefined") return null;
  if (!("serviceWorker" in window.navigator)) return null;
  try {
    return await window.navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}
