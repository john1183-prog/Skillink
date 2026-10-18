// Service worker. scripts/stamp.js fills in the two placeholders below when it builds dist/.
// Unstamped (local dev) it does nothing, so development never serves stale files.
const BUILD = '__BUILD__';
const SHELL = "__SHELL__";
const DEV = !Array.isArray(SHELL);
const PREFIX = 'skillink-shell-';
const CACHE = PREFIX + BUILD;

self.addEventListener('install', (event) => {
  if (DEV) return;
  // No skipWaiting here: the page decides when to switch (see core/pwa.js).
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  if (DEV) return;
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (DEV || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // App shell: every page navigation gets the cached index.html, so routes work offline.
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('/index.html').then((hit) => hit || fetch(req)));
    return;
  }
  // Everything else: cache first, then network (and remember it).
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return res;
    })),
  );
});
