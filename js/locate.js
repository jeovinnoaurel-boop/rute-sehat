// Posisi perangkat, koreksi yang dibuat orangnya, dan daftar kecamatan (tools/fetch-areas.py).
import { distance } from './route.js';

const meters = (a, b) => distance([a.lon, a.lat], [b.lon, b.lat]);
// GPS di HP biasanya di bawah 50 meter. Di atas itu posisinya ditebak dari Wi-Fi atau jaringan.
export const GUESS = 60;

// Bacaan pertama sering kasar, jadi ditunggu beberapa detik dan yang terbaik dipakai.
// Pencarian yang sedang berjalan dipakai bersama: browser menahan pencarian kedua sampai posisinya berubah.
let running = null;
export function locate(onFix, { settle = 7000, limit = 16000 } = {}) {
  if (running) {
    if (onFix) { running.tell.push(onFix); if (running.best) onFix(running.best); }
    return running.promise;
  }
  const job = running = { best: null, tell: onFix ? [onFix] : [] };
  job.promise = new Promise((done, fail) => {
    const { geolocation } = navigator;
    let [last, id, over] = [{ code: 3 }, null, false];
    const end = () => {
      if (over) return;
      over = true;
      running = null;
      clearTimeout(soon);
      clearTimeout(late);
      if (id !== null) geolocation.clearWatch(id);
      if (job.best) done(job.best); else fail(last);
    };
    const soon = setTimeout(() => { if (job.best) end(); }, settle);
    const late = setTimeout(end, limit);
    id = geolocation.watchPosition(({ coords }) => {
      if (over || (job.best && coords.accuracy >= job.best.accuracy)) return;
      job.best = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
      for (const tell of job.tell) tell(job.best);
      if (job.best.accuracy <= 25) end();
    }, (e) => { last = e; if (e.code === 1) end(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: limit });
    if (over) geolocation.clearWatch(id);
  });
  return job.promise;
}

// Tebakan yang sama akan salah lagi di tempat yang sama, jadi diganti titik yang pernah dibetulkan.
export function correct(fix, fixes = []) {
  if (fix.accuracy <= GUESS) return fix;
  const known = fixes.find((f) => meters(f.seen, fix) < 1000);
  return known ? { lat: known.real.lat, lon: known.real.lon, accuracy: 0, seen: known.seen } : fix;
}
export const remember = (fixes = [], seen, real) => [{ seen, real }, ...fixes.filter((f) => meters(f.seen, seen) >= 1000)].slice(0, 8);
export const forget = (fixes = [], seen) => fixes.filter((f) => meters(f.seen, seen) >= 1000);

// Lingkaran perkiraan di peta, jari-jarinya dalam meter.
export function circle({ lat, lon }, radius) {
  const [dy, dx] = [radius / 111320, radius / (111320 * Math.cos((lat * Math.PI) / 180))];
  return Array.from({ length: 65 }, (_, i) => [lon + dx * Math.cos((i * Math.PI) / 32), lat + dy * Math.sin((i * Math.PI) / 32)]);
}

export const unpackAreas = ({ cities, rows }) => rows.map(([name, city, lat, lon]) => ({ name, city: cities[city], lat, lon }));
let all = null;
export function loadAreas() {
  all ??= fetch('data/areas.json').then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }).then(unpackAreas).catch((e) => { all = null; throw e; });
  return all;
}
export const areasNear = (list, point, limit = 8, most = 60000) => list.map((a) => ({ ...a, meters: meters(a, point) }))
  .filter((a) => a.meters <= most).sort((a, b) => a.meters - b.meters).slice(0, limit);

const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function searchAreas(list, query, point, limit = 6) {
  const words = plain(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  return list.filter((a) => { const text = ` ${plain(`${a.name} ${a.city}`)}`; return words.every((w) => text.includes(` ${w}`)); })
    .map((a) => ({ ...a, meters: meters(a, point), rank: plain(a.name) === words.join(' ') ? 0 : plain(a.name).startsWith(words[0]) ? 1 : 2 }))
    .sort((a, b) => a.rank - b.rank || a.meters - b.meters).slice(0, limit);
}

export const CITIES = [
  ['Jakarta', -6.175, 106.827], ['Tangerang', -6.178, 106.632], ['Tangerang Selatan', -6.301, 106.7], ['Bekasi', -6.238, 106.992],
  ['Depok', -6.4025, 106.794], ['Bogor', -6.595, 106.797], ['Bandung', -6.915, 107.61], ['Semarang', -6.99, 110.423],
  ['Yogyakarta', -7.797, 110.37], ['Solo', -7.567, 110.824], ['Surabaya', -7.258, 112.752], ['Malang', -7.98, 112.63],
].map(([name, lat, lon]) => ({ name, lat, lon }));
