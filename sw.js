// Availo service worker: exists so Chrome offers home-screen install.
// Network-first for everything: never serve stale prices or pages from cache.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', function (event) {
  event.respondWith(fetch(event.request));
});
