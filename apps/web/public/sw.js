// IFund service worker — intentionally minimal and cache-safe (v1).
//
// Chrome only fires `beforeinstallprompt` when the site has a valid manifest
// AND a registered service worker with a fetch handler. This worker exists
// to satisfy that installability criterion and to give the installed app a
// network-backed shell. It caches NOTHING: every request goes to the
// network, so an installed app can never be served stale HTML, JavaScript,
// or data from this worker. (The /sw.js response itself is served `no-cache`
// via public/_headers, so worker updates are picked up promptly.)
//
// skipWaiting + clients.claim let a newly deployed worker take over without
// waiting for every tab to close; because nothing is cached, takeover cannot
// change what any tab sees.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  event.respondWith(fetch(event.request));
});
