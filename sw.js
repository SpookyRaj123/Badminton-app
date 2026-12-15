// Service worker: precache the app shell so Shuttle Stats works fully offline.
// Bump VERSION whenever any file below changes so installed apps pick up the update.
const VERSION = 'v9';
const CACHE = `shuttle-stats-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/charts.js',
  './js/constants.js',
  './js/court.js',
  './js/db.js',
  './js/demo.js',
  './js/drills.js',
  './js/filters.js',
  './js/io.js',
  './js/scoring.js',
  './js/stats.js',
  './js/ui.js',
  './js/video.js',
  './js/weakness.js',
  './js/widgets.js',
  './js/views/dashboard.js',
  './js/views/data.js',
  './js/views/home.js',
  './js/views/logger.js',
  './js/views/newMatch.js',
  './js/views/progress.js',
  './js/views/summary.js',
  './js/views/work.js',
  // 3D replay page (the 30 MB pose and person models in lab/vendor/mediapipe are cached the first time it's used)
  './lab/replay.html',
  './lab/replay.css',
  './lab/main.js',
  './lab/replay.js',
  './lab/calib.js',
  './lab/tracker.js',
  './lab/track-core.js',
  './lab/shuttle-core.js',
  './lab/vendor/three.js',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never stores stale copies
  // (GitHub Pages lets browsers reuse files for 10 minutes).
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shuttle-stats-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first for the app shell (instant + offline); refresh the cache in the background.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          if (res.ok && res.type === 'basic') cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return cache.match('./index.html');
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    })
  );
});
