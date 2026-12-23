// Jaringan dulu, cache sebagai cadangan. Prakiraan disimpan app.js di localStorage.
const CACHE = 'rute-sehat-v10';
const SHELL = ['./', 'style.css', 'js/app.js', 'js/score.js', 'js/route.js', 'js/planner.js', 'js/planner-worker.js', 'js/tiles.js', 'js/sky.js', 'js/advice.js', 'js/figure.js', 'js/spots.js', 'js/spot-photos.js', 'js/spot-shapes.js', 'js/photos.js', 'js/air.js', 'js/place.js', 'js/person.js', 'js/scene.js', 'js/sun.js', 'data/spots.json', 'manifest.webmanifest', 'icons/icon-192.png'];
const LIBS = ['cdn.jsdelivr.net'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rute-sehat-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !LIBS.includes(url.hostname))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: url.origin === location.origin });
      if (hit) return hit;
      throw err;
    }
  })());
});
