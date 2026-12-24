// Tempat olahraga se-Indonesia. Disusun tools/build-spots.py dari OpenStreetMap,
// tempat populernya dari artikel lokal di tools/populer.txt.
import { distance } from './route.js';
import { photosFor } from './spot-photos.js';

const FLAG = { track: 1, lit: 2, toilet: 4, water: 8, parking: 16, popular: 32 };

export function unpack({ kinds, cities, articles, rows }) {
  return rows.map(([name, kind, lat, lon, city, loop, path, flag, score, id, x = {}]) => ({
    key: id || `${lat},${lon}`, id, name, kind: kinds[kind], lat, lon, city: cities[city], loop, path, score,
    lap: x.l ?? 0, hours: x.h ?? '', fee: x.f, surface: x.s ?? '', wikidata: x.w ?? '', note: x.n ?? '', street: x.r ?? '',
    articles: articles[x.a] ?? [],
    ...photosFor(id || `${lat},${lon}`),
    ...Object.fromEntries(Object.entries(FLAG).map(([k, bit]) => [k, Boolean(flag & bit)])),
  }));
}

let all = null;
export function loadSpotData() {
  all ??= fetch('data/spots.json').then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }).then(unpack).catch((e) => { all = null; throw e; });
  return all;
}

export function nearest(list, place, maxMeters, limit = 6) {
  return list.map((s) => ({ ...s, meters: distance([place.lon, place.lat], [s.lon, s.lat]) }))
    .filter((s) => s.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit);
}

// Lingkaran pencarian melebar sampai ada cukup pilihan.
export function around(list, place, enough = 8) {
  for (const reach of [8000, 20000, 50000]) {
    const near = nearest(list, place, reach, Infinity);
    if (near.length >= enough || reach === 50000) return { near, reach };
  }
  return { near: [], reach: 0 };
}

export const TYPES = {
  semua: { label: 'Semua jenis', test: () => true },
  lintasan: { label: 'Ada lintasan lari', test: (s) => s.track },
  taman: { label: 'Taman dan hutan kota', test: (s) => /taman|hutan|kebun|alam/.test(s.kind) },
  lapangan: { label: 'Lapangan dan alun-alun', test: (s) => /lapangan|alun/.test(s.kind) },
  stadion: { label: 'Stadion dan GOR', test: (s) => /stadion|gelanggang|olahraga/.test(s.kind) },
  air: { label: 'Pantai dan danau', test: (s) => /pantai|danau|sungai/.test(s.kind) },
  cfd: { label: 'Car free day', test: (s) => s.kind === 'car free day' },
};

// Paling cocok: nilai tempatnya, dikurangi jaraknya. Tempat dekat yang biasa kalah dari
// tempat bagus yang sedikit lebih jauh, tapi tidak dari yang sangat jauh.
export const fit = (s) => s.score + (s.popular ? 45 : 0) - 14 * Math.log2(1 + s.meters / 1500);
const plain = (t) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]+/g, ' ').replace(/ +/g, ' ').trim();

export function pickSpots(list, { type = 'semua', sort = 'cocok' } = {}) {
  const out = list.filter(TYPES[type].test);
  return out.sort(sort === 'dekat' ? (a, b) => a.meters - b.meters : (a, b) => fit(b) - fit(a));
}

export function searchSpots(list, query, place, limit = 60) {
  const words = plain(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const hit = list.filter((s) => {
    const text = plain(`${s.name} ${s.city} ${s.kind}`);
    // Singkatan ikut dikenali: GBK, JIS, UGM, GBLA.
    const initials = plain(s.name).split(' ').map((w) => w[0]).join('');
    return words.every((w) => text.includes(w) || (w.length > 1 && initials.endsWith(w)));
  });
  return nearest(hit, place, Infinity, Infinity).sort((a, b) => fit(b) - fit(a)).slice(0, limit);
}

// Berapa putaran untuk jarak yang dipilih.
export function lapsFor(s, km) {
  const lap = s.lap || s.loop;
  if (lap < 200) return null;
  return { lap, laps: Math.max(1, Math.round((km * 1000) / lap)) };
}

export const verdict = (s) => (s.score >= 55 ? 'Sangat cocok' : s.score >= 28 ? 'Cocok' : 'Data terbatas');

const DAYS = { Mo: 'Senin', Tu: 'Selasa', We: 'Rabu', Th: 'Kamis', Fr: 'Jumat', Sa: 'Sabtu', Su: 'Minggu', PH: 'hari libur' };
export function hoursText(raw) {
  if (!raw) return '';
  if (/^24\/7/.test(raw)) return '24 jam';
  return raw.split(/;\s*/).filter(Boolean).map((part) => part
    .replace(/^Mo-Su\s*/, 'Setiap hari ')
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => DAYS[d])
    .replace(/(\d{2}):(\d{2})/g, '$1.$2').replace(/00\.00-24\.00/, '24 jam').replace(/\boff\b/, 'tutup').replace(/-/g, ' sampai ').replace(/,\s*/g, ', ').trim()).join('; ');
}

const KIND = { park: 'taman', stadium: 'stadion', track: 'lintasan lari' };

// Cadangan untuk luar Indonesia. Server ini bisa lambat.
export async function parksNear({ lat, lon }, signal) {
  const at = `around:5000,${lat.toFixed(3)},${lon.toFixed(3)}`;
  const query = `[out:json][timeout:25];way(${at})[leisure~"^(park|stadium|track)$"][name];out tags center 40;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }), signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { elements } = await res.json();
  const seen = new Set();
  return elements.filter((e) => e.center && !seen.has(e.tags.name) && seen.add(e.tags.name))
    .map((e) => ({ name: e.tags.name, kind: KIND[e.tags.leisure], lat: e.center.lat, lon: e.center.lon, key: `${e.center.lat},${e.center.lon}`, id: '', city: '', score: 10, loop: 0, path: 0, lap: 0, hours: '', surface: '', wikidata: '', note: '', articles: [], photos: [], photo: null, track: e.tags.leisure === 'track', popular: false }));
}
