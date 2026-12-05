/* Vorstid service worker: makes the app load offline after the first visit.
 * - Page navigations: network first, fall back to the cached app shell.
 * - Same-origin assets (hashed JS/CSS, icons, fonts): cache first, refreshed in the background.
 * Cross-origin requests (e.g. the realtime server) are never touched. */
const CACHE = 'vorstid-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './logo.svg', './icons/icon-192.png', './icons/apple-touch-icon.png'];

/** The built JS/CSS (hashed names) listed in precache.json: stored up front so the app
 * also opens offline after the very first visit. Missing files are fetched; a failure is harmless. */
let precached = null;
function precacheAssets() {
  if (precached) return precached;
  precached = fetch('./precache.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : []))
    .then(async (files) => {
      const c = await caches.open(CACHE);
      for (const f of Array.isArray(files) ? files : []) {
        if (typeof f !== 'string' || !/^[\w./-]+$/.test(f)) continue;
        const url = new URL('./' + f, self.registration.scope).href;
        if (!(await c.match(url, { ignoreVary: true }))) await c.add(url).catch(() => undefined);
      }
    })
    .catch(() => undefined)
    .finally(() => {
      // allow a later check (a new version may have new files)
      setTimeout(() => (precached = null), 60_000);
    });
  return precached;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(precacheAssets)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // audio is streamed with range requests (iPhone needs real 206 answers): never from the cache
  if (req.headers.has('range') || url.pathname.endsWith('.mp3')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) {
            caches.open(CACHE).then((c) => c.put('./index.html', copy));
            // a new version may have new files: store them too
            event.waitUntil(precacheAssets());
          }
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(
    // ignoreVary: files stored up front (no Origin header) must also serve module requests
    caches.match(req, { ignoreVary: true }).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    }),
  );
});
