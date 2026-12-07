/* Lifelogs service worker — offline-first app shell.
   Bump VERSION whenever you change any app file so clients pick up the update. */
const VERSION = 'lifelogs-v1.4.0';
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/prepaint.js',
  './js/config.js',
  './js/vendor/supabase.js',
  './js/store.js',
  './js/sync.js',
  './js/charts.js',
  './js/insights.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for same-origin GETs: always fresh when online, cached copy when offline.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Always revalidate with the server (cheap 304 when unchanged) so updates are never hidden
  // behind the browser's HTTP cache. Navigations can't take a RequestInit, so refetch by URL.
  const nav = req.mode === 'navigate';
  const url = new URL(req.url);
  const fresh = nav
    ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(req, { cache: 'no-cache' });
  // Pages are cached by path only, so one-time sign-in codes (?code=…) never land in the cache.
  const key = nav ? url.origin + url.pathname : req;
  e.respondWith(
    fresh
      .then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(key, copy)); }
        // A navigation may not be answered with a redirected response; re-wrap it.
        return nav && res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
      })
      .catch(async () => {
        const cache = await caches.open(VERSION);
        return (await cache.match(req, { ignoreSearch: true })) ||
          (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
      })
  );
});
