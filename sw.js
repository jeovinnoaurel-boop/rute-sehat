// Isi app disajikan dari cache supaya langsung terbuka, termasuk saat offline. Prakiraan disimpan app.js di localStorage.
// Cap versi dihitung dari isi berkas oleh `node tools/stamp.mjs`, dan tes gagal kalau lupa dijalankan.
const CACHE = 'rute-sehat-d8d5f03a';
const SHELL = ['./', 'style.css', 'js/app.js', 'js/score.js', 'js/route.js', 'js/planner.js', 'js/planner-worker.js', 'js/tiles.js', 'js/sky.js', 'js/advice.js', 'js/svg.js', 'js/art.js', 'js/spots.js', 'js/spot-photos.js', 'js/spot-shapes.js', 'js/photos.js', 'js/air.js', 'js/place.js', 'js/locate.js', 'js/person.js', 'js/runner.js', 'js/scene.js', 'js/sun.js', 'data/spots.json', 'data/areas.json', 'data/runner.bin.gz', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-48.png'];
const LIBS = ['cdn.jsdelivr.net'];
// Saat mengembangkan di localhost, berkas terbaru selalu didahulukan.
const DEV = location.hostname === 'localhost';

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))));
self.addEventListener('message', (e) => { if (e.data === 'pakai') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rute-sehat-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const own = url.origin === location.origin;
  if (e.request.method !== 'GET' || (!own && !LIBS.includes(url.hostname))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: own });
    if (hit && !DEV) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      if (hit) return hit;
      throw err;
    }
  })());
});
