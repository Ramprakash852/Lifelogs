/* Lifelogs service worker — offline-first app shell.
   Bump VERSION whenever you change any app file so clients pick up the update. */
const VERSION = 'lifelogs-v1.2.3';
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/config.js',
  './js/vendor/supabase.js',
  './js/store.js',
  './js/sync.js',
  './js/charts.js',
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
  const fresh = req.mode === 'navigate'
    ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(req, { cache: 'no-cache' });
  e.respondWith(
    fresh
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(VERSION);
        return (await cache.match(req, { ignoreSearch: true })) ||
          (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
      })
  );
});
