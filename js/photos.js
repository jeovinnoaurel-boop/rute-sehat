// Foto berlisensi bebas dari Wikimedia Commons, selalu ditampilkan dengan nama pemotretnya.
import { distance } from './route.js';

const API = 'https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&origin=*&action=query';
const LANDMARK = /\b(taman|jalan|jl|gedung|stadion|lapangan|monumen|tugu|museum|masjid|gereja|vihara|pura|alun|jembatan|stasiun|pasar|hutan|kebun|danau|situ|pantai|balai ?kota|istana|gor|street|park|square|stadium|monument|mosque|church|cathedral|bridge|building|station|market|lake|beach|temple)\b/i;
const OFF_TOPIC = /\b(map|peta|logo|interior|inside|konser|concert|juara|portrait|potret|makam|prasasti|plaque|menu|food|bus|kereta|train|locomotive|museum collection|koleksi)\b/i;

const plain = (html = '') => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim().replace(/\s+/g, ' ');
export const captionOf = (title) => title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/[_]+/g, ' ').replace(/\s*\(?\d{6,}\)?/g, '').replace(/\s*-?\s*panoramio.*$/i, '').trim();
const core = (name) => name.toLowerCase().replace(/^(jalan|jl\.?|gang|gg\.?)\s+/, '');

// Pilih foto yang dekat garis rute, judulnya relevan, dan tersebar sepanjang rute.
export function pickAlong(items, coords, streets, limit = 4) {
  const every = Math.max(1, Math.floor(coords.length / 150));
  const line = coords.filter((_, i) => i % every === 0);
  const names = streets.map(core).filter((n) => n.length > 4);
  const seen = new Set();
  const near = [];
  for (const it of items) {
    const title = captionOf(it.title);
    const low = title.toLowerCase();
    if (!/\.jpe?g$/i.test(it.title) || OFF_TOPIC.test(low)) continue;
    const street = names.some((n) => low.includes(n));
    if (!street && !LANDMARK.test(low)) continue;
    let [best, at] = [Infinity, 0];
    line.forEach((c, i) => { const d = distance(c, [it.lon, it.lat]); if (d < best) { best = d; at = i / line.length; } });
    if (best <= 120) near.push({ title: it.title, caption: title, meters: best, at, rank: best - (street ? 100 : 0) });
  }
  const out = [];
  for (const it of near.sort((a, b) => a.rank - b.rank)) {
    const key = it.caption.toLowerCase().replace(/[^a-z ]/g, '').slice(0, 14);
    if (seen.has(key) || out.some((o) => Math.abs(o.at - it.at) < 0.04)) continue;
    seen.add(key);
    out.push(it);
    if (out.length === limit) break;
  }
  return out.sort((a, b) => a.at - b.at);
}

export async function photosAlong(coords, streets, signal) {
  const [lons, lats] = [coords.map((c) => c[0]), coords.map((c) => c[1])];
  const pad = 0.001;
  const box = [Math.max(...lats) + pad, Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad].map((v) => v.toFixed(4)).join('|');
  const get = async (q) => {
    const res = await fetch(`${API}&${q}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).query;
  };
  const found = await get(`list=geosearch&gsnamespace=6&gslimit=300&gsbbox=${encodeURIComponent(box)}`);
  const picked = pickAlong(found?.geosearch ?? [], coords, streets);
  if (!picked.length) return [];
  const pages = await infoOf(picked.map((p) => p.title), signal);
  return picked.flatMap((p) => { const photo = pages[p.title]; return photo ? [{ ...photo, caption: p.caption }] : []; });
}

async function infoOf(titles, signal) {
  const res = await fetch(`${API}&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=500&iiextmetadatafilter=Artist%7CLicenseShortName&titles=${encodeURIComponent(titles.join('|'))}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { query } = await res.json();
  return Object.fromEntries(query.pages.flatMap((x) => {
    const ii = x.imageinfo?.[0];
    if (!ii?.thumburl) return [];
    const { Artist, LicenseShortName } = ii.extmetadata ?? {};
    return [[x.title, { src: ii.thumburl, page: ii.descriptionurl, by: plain(Artist?.value) || 'tidak disebut', license: LicenseShortName?.value ?? '' }]];
  }));
}

// Foto utama sebuah tempat menurut Wikidata.
export async function photoOf(entity, signal) {
  if (!/^Q\d+$/.test(entity)) return null;
  const res = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&property=P18&format=json&origin=*&entity=${entity}`, { signal });
  if (!res.ok) return null;
  const file = (await res.json()).claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  if (!file || !/\.(jpe?g|png|webp)$/i.test(file)) return null;
  const title = `File:${file}`;
  return (await infoOf([title], signal))[title] ?? null;
}
